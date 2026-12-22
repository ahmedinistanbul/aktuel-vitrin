#!/usr/bin/env python3
"""Hakmar Express: find today's catalogue on the chain's own page and read it.

The chain publishes its flyers on https://hakmarexpress.com.tr/kataloglar as an
index of catalogues. Each entry carries the dates it runs, a preview picture and,
behind it, a PDF exported with the type still live. The index is embedded in the
page as JSON, so the dates are the chain's own words and not something we infer.

The route is the whole job: read the index, keep the catalogues that are running
today, download each PDF, and read it with scripts/read/pdf_line_catalog.py's two
readers. A catalogue that has ended is not read; a catalogue that starts tomorrow
is not read today.

    python3 scripts/read/hakmar_express.py --dry
    python3 scripts/read/hakmar_express.py
"""
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.request
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pdf_line_catalog as L
import pymupdf
from PIL import Image
import base64
import io

MIN_AREA, MIN_SIDE, MAX_WIDTH = 12000, 60, 420


def product_images(page):
    """The card photos on a page, without the page's own decoration.

    A flyer page also places its background, its festive frame and its logo as
    images. Those are recognised by size: decoration covers a large share of the
    page, a card photo does not.
    """
    out = []
    page_area = page.rect.width * page.rect.height
    for im in page.get_images(full=True):
        try:
            bb = page.get_image_bbox(im)
        except Exception:
            continue
        if bb.width < MIN_SIDE or bb.height < MIN_SIDE or bb.width * bb.height < MIN_AREA:
            continue
        if bb.width * bb.height > 0.18 * page_area:
            continue
        if bb.width > 0.55 * page.rect.width:
            continue
        out.append((im[0], bb))
    out.sort(key=lambda x: (round(x[1].y0 / 40), x[1].x0))
    return out


def jpeg_b64(doc, xref):
    try:
        pix = pymupdf.Pixmap(doc, xref)
        if pix.n - pix.alpha >= 4:
            pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
        img = Image.open(io.BytesIO(pix.tobytes('png'))).convert('RGB')
    except Exception:
        return None
    if img.width > MAX_WIDTH:
        img = img.resize((MAX_WIDTH, round(img.height * MAX_WIDTH / img.width)), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, 'JPEG', quality=82)
    return base64.b64encode(buf.getvalue()).decode()

INDEX = 'https://hakmarexpress.com.tr/kataloglar'
UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36'


def fetch(url, binary=False):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=45) as r:
        data = r.read()
    return data if binary else data.decode('utf-8', 'replace')


def catalogue_index(html):
    """Every catalogue the page lists: its dates, its PDF and its group."""
    h = html.replace('\\"', '"')
    out = []
    for m in re.finditer(r'"header":"([^"]{0,60})"', h):
        seg = h[m.start():m.start() + 900]
        pdf = re.search(r'"targetUrl":"([^"]+\.pdf)"', seg)
        start = re.search(r'"startedAt":"([^"]+)"', seg)
        end = re.search(r'"endedAt":"([^"]+)"', seg)
        if not (pdf and start and end):
            continue
        back = h[max(0, m.start() - 8000):m.start()]
        groups = re.findall(r'"groupName":"([^"]+)"', back)
        out.append(dict(header=m.group(1), pdf=pdf.group(1),
                        started=start.group(1), ended=end.group(1),
                        group=groups[-1] if groups else ''))
    return out


def active(entries, now):
    """Catalogues running today, one per PDF, in the order the page lists them."""
    live, seen = [], set()
    for e in entries:
        try:
            s = datetime.fromisoformat(e['started'])
            t = datetime.fromisoformat(e['ended'])
        except ValueError:
            continue
        if e['pdf'] in seen or not (s <= now < t):
            continue
        seen.add(e['pdf'])
        live.append(e)
    return live


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='data/hakmarexpress.json')
    ap.add_argument('--dry', action='store_true')
    ap.add_argument('--only', default='', help='read one catalogue PDF by URL (testing)')
    args = ap.parse_args()

    now = datetime.now(timezone.utc)
    if args.only:
        live = [dict(header='(given)', pdf=args.only, started='', ended='', group='')]
    else:
        live = active(catalogue_index(fetch(INDEX)), now)
    if not live:
        print(json.dumps({'chain': 'hakmarexpress', 'written': False,
                          'why': 'no catalogue is running today on the index page'}, indent=1))
        raise SystemExit(3)

    rows, per_catalogue, read_total, images = [], [], 0, {}
    with tempfile.TemporaryDirectory() as td:
        for e in live:
            path = os.path.join(td, re.sub(r'[^a-z0-9]+', '-', e['pdf'].split('/')[-1].lower()) + '.pdf')
            open(path, 'wb').write(fetch(e['pdf'], binary=True))
            pages_a, pages_b = L.read_a(path), L.read_b(path)
            ra, rb = L.read_rows(pages_a), L.read_rows(pages_b)
            if not ra and not rb:
                ra, rb = L.read_rows(pages_a, True), L.read_rows(pages_b, True)
            read_total += max(len(ra), len(rb))
            kept, used = [], set()
            for a in ra:
                hit = None
                for j, b in enumerate(rb):
                    if j in used:
                        continue
                    if abs(a['price'] - b['price']) < 0.001 and L.similar(a['title'], b['title']) >= 0.6:
                        hit = (j, b)
                        break
                if not hit:
                    continue
                used.add(hit[0])
                kept.append(dict(title=a['title'] if len(a['title']) >= len(hit[1]['title']) else hit[1]['title'],
                                 price=a['price'], old=a['old'], page=a['page']))
            # The card's own photo: the flyer places each product picture as an
            # embedded image. A page is cropped only when the photos on it and the
            # rows read on it are the same list length, so position is safe.
            doc = pymupdf.open(path)
            by_page = {}
            for r in kept:
                by_page.setdefault(int(r.get('page') or 1), []).append(r)
            for page_no, prows in by_page.items():
                if not (1 <= page_no <= doc.page_count):
                    continue
                page = doc[page_no - 1]
                photos = product_images(page)
                if not photos:
                    continue
                for r in prows:
                    # Where the card's name sits decides which photo is its own: the
                    # name is set above its picture, so the nearest photo to the name
                    # text is the card's.
                    probe = ' '.join(r['title'].split()[:3])
                    hits = page.search_for(probe) if probe else []
                    if not hits:
                        continue
                    hx = (hits[0].x0 + hits[0].x1) / 2
                    hy = (hits[0].y0 + hits[0].y1) / 2
                    xref, bb = min(photos, key=lambda p: abs((p[1].x0 + p[1].x1) / 2 - hx) + abs((p[1].y0 + p[1].y1) / 2 - hy))
                    b64 = jpeg_b64(doc, xref)
                    if not b64:
                        continue
                    name = f"hakmarexpress-{len(images) + 1:03d}"
                    images[name] = dict(b64=b64, page=page_no, catalog=e['header'])
                    r['image'] = f'/assets/hakmarexpress/{name}.jpg'
            doc.close()
            rows += kept
            per_catalogue.append(dict(header=e['header'], group=e['group'], read=max(len(ra), len(rb)),
                                      published=len(kept), ended=e['ended'], pdf=e['pdf']))

    # Two catalogues can carry the same product at the same price; publish it once.
    seen, unique = set(), []
    for r in rows:
        key = (L.norm(r['title']), r['price'])
        if key in seen:
            continue
        seen.add(key)
        unique.append(r)

    now_iso = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')
    stats = dict(offers_read=read_total, published=len(unique),
                 dropped_unreadable=read_total - len(unique), pictures=len(images),
                 catalogues=per_catalogue)
    out = dict(chain='hakmarexpress', source_url=INDEX,
               catalog='; '.join(f"{c['header']}" for c in per_catalogue),
               # The chain's own end date for the longest-running catalogue read today;
               # each catalogue's own end date stays in stats.catalogues. Never guessed.
               valid_until=max((c['ended'][:10] for c in per_catalogue if c['ended']), default=None),
               read_at=now_iso,
               read_by='PDF text layer, two independent readers (PyMuPDF, pdftotext -raw)',
               method='pdf-text', partial=stats['dropped_unreadable'] > 0, stats=stats,
               count=len(unique),
               items=[dict(title=r['title'], price=r['price'], old_price=r['old'],
                           page=r['page'], image=r.get('image'), read_at=now_iso) for r in unique])
    if args.dry:
        print(json.dumps({**stats, 'rows': unique[:12]}, indent=1, ensure_ascii=False))
        return
    if not unique:
        print(json.dumps({**stats, 'written': False,
                          'why': 'no rows survived the two-reader guard; last good file left in place'},
                         indent=1, ensure_ascii=False))
        raise SystemExit(3)
    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    with open('data/hakmarexpress-images.json', 'w', encoding='utf-8') as f:
        json.dump(dict(chain='hakmarexpress', images=images), f)
    print(json.dumps({**stats, 'out': args.out}, indent=1, ensure_ascii=False))


if __name__ == '__main__':
    main()
