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

MAX_WIDTH = 420
# A card photo on this chain's flyers is a small placed image: the page itself is
# one full-page background, and the ribbons, wordmarks and hairlines are wide and
# short. Anything that clears those shapes and sits within reach of the card's own
# text is the card's photo; nothing further away is borrowed.
MAX_MATCH_DISTANCE = 60


def last_valid_day(ended):
    """The last day a catalogue is on sale, as YYYY-MM-DD.

    `ended` is the moment the window closes, so the last day it is valid is the day
    before: a flyer that ends 2027-01-12T00:00 is on sale through 11 January. No end
    date at all means no row-level window - the row stays without one rather than
    borrowing a date that would silently hide it.
    """
    if not ended:
        return None
    try:
        d = datetime.fromisoformat(str(ended))
    except Exception:
        return None
    return (d.date() - timedelta(days=1)).isoformat()

def product_images(page):
    """Every placed image on a page that could be a card photo."""
    pw, ph = page.rect.width, page.rect.height
    out = []
    for im in page.get_images(full=True):
        try:
            bb = page.get_image_bbox(im)
        except Exception:
            continue
        w, h = bb.width, bb.height
        if w < 22 or h < 22 or w * h < 500:
            continue
        if w > 0.85 * pw and h > 0.85 * ph:
            continue  # the page's own background
        if w * h > 0.30 * pw * ph:
            continue  # a photo this large is the page's decoration, not a card's
        if w / h > 2.2 or h / w > 3.0:
            continue  # wordmarks, ribbons, hairlines
        out.append((im[0], bb))
    return out


def _probes(title, price):
    """The strings a flyer may print for a card's name, strongest first.

    A flyer sets a name in its own spacing and may split it across lines, so the
    first three words are tried first; two words and then the longest single word
    catch a card whose text layer shortened it.
    """
    words = [w for w in re.split(r'\s+', (title or '').strip()) if len(w) > 1]
    out = []
    if len(words) >= 3:
        out.append((' '.join(words[:3]), 'three_words'))
    if len(words) >= 2:
        out.append((' '.join(words[:2]), 'two_words'))
    longest = max(words, key=len, default='')
    if len(longest) >= 4:
        out.append((longest, 'longest_word'))
    return out


def _price_probes(price):
    """The ways this flyer prints one price, Turkish separators first."""
    try:
        value = float(price)
    except (TypeError, ValueError):
        return []
    plain = f'{value:,.2f}'
    tr = plain.replace(',', '\x00').replace('.', ',').replace('\x00', '.')
    out = [tr]
    if tr.endswith(',00'):
        out.append(tr[:-3])
    if tr.endswith('0'):
        out.append(tr[:-1])
    seen, uniq = set(), []
    for s in out:
        if s and s not in seen:
            seen.add(s)
            uniq.append(s)
    return uniq


def assign_images(doc, page, page_no, prows, images, match_stats, catalog):
    """Give each row the photo that sits on its own card, or leave it empty.

    A photo is never reused and never borrowed from a neighbouring card: the
    name's own position picks the nearest unused photo, the price is an anchor
    only when the page prints that price exactly once, and the last resort (a page
    whose photos and rows are the same count) pairs what is left in reading order.
    Every row left without a photo carries the reason it was left empty.
    """
    photos = product_images(page)
    if not photos:
        for r in prows:
            r['no_image_reason'] = 'page carries no product photo'
        match_stats['no_photo_on_page'] = match_stats.get('no_photo_on_page', 0) + len(prows)
        return
    used = set()

    def nearest(hx, hy, max_distance=None):
        """The closest unused photo, measured as the gap between the text point and
        the photo's own box: a tall card photo reaches its name even when its centre
        is far away, and a photo across the page never wins on centre distance."""
        free = [p for p in photos if p[0] not in used]
        if not free:
            return None
        def gap(p):
            bb = p[1]
            return max(bb.x0 - hx, 0, hx - bb.x1) + max(bb.y0 - hy, 0, hy - bb.y1)
        best = min(free, key=lambda p: (gap(p), p[0]))
        if max_distance is not None and gap(best) > max_distance:
            return None
        return best

    unmatched = []
    for r in prows:
        hit = None
        for probe, how in _probes(r.get('title'), r.get('price')):
            hits = page.search_for(probe)
            if not hits:
                continue
            hx = (hits[0].x0 + hits[0].x1) / 2
            hy = (hits[0].y0 + hits[0].y1) / 2
            found = nearest(hx, hy, MAX_MATCH_DISTANCE)
            if found is None:
                break
            hit = (found, how)
            break
        if hit is None:
            for txt in _price_probes(r.get('price')):
                hits = page.search_for(txt)
                if len(hits) != 1:
                    continue
                found = nearest((hits[0].x0 + hits[0].x1) / 2, (hits[0].y0 + hits[0].y1) / 2, MAX_MATCH_DISTANCE)
                if found is not None:
                    hit = (found, 'price')
                    break
        if hit is None:
            unmatched.append(r)
            continue
        (xref, _bb), how = hit
        b64 = jpeg_b64(doc, xref)
        if not b64:
            unmatched.append(r)
            continue
        used.add(xref)
        name = f"hakmarexpress-{len(images) + 1:03d}"
        images[name] = dict(b64=b64, page=page_no, catalog=catalog)
        r['image'] = f'/assets/hakmarexpress/{name}.jpg'
        match_stats[how] = match_stats.get(how, 0) + 1

    if unmatched and len(photos) == len(prows):
        free = sorted([p for p in photos if p[0] not in used], key=lambda p: (round(p[1].y0 / 40), p[1].x0))
        if len(free) == len(unmatched):
            for r, (xref, _bb) in zip(unmatched, free):
                b64 = jpeg_b64(doc, xref)
                if not b64:
                    continue
                used.add(xref)
                name = f"hakmarexpress-{len(images) + 1:03d}"
                images[name] = dict(b64=b64, page=page_no, catalog=catalog)
                r['image'] = f'/assets/hakmarexpress/{name}.jpg'
                match_stats['leftover_pairing'] = match_stats.get('leftover_pairing', 0) + 1
            unmatched = [r for r in unmatched if not r.get('image')]
    for r in unmatched:
        r['no_image_reason'] = 'no photo on the page matched its name or price'
    match_stats['no_match'] = match_stats.get('no_match', 0) + len(unmatched)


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
    match_stats = {}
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
                    for r in prows:
                        r['no_image_reason'] = 'row names a page the file does not have'
                    continue
                assign_images(doc, doc[page_no - 1], page_no, prows, images, match_stats, e['header'])
            doc.close()
            # A catalogue's window ends for every row in it, and the file used to carry
            # one valid_until for the whole read - the latest catalogue's. On 30 Dec that
            # kept 125 offers on the site from flyers that had ended on the 29th and 30th,
            # because nothing on the row said when it stopped. The row carries it now.
            for r in kept:
                r['ended'] = e['ended']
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
                 without_picture=sum(1 for r in unique if not r.get('image')),
                 picture_match=match_stats,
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
                           page=r['page'], image=r.get('image'),
                           image_missing_reason=None if r.get('image') else r.get('no_image_reason'),
                           valid=dict(end=last_valid_day(r.get('ended'))),
                           read_at=now_iso) for r in unique])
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
    # The images file is what the build writes /assets/hakmarexpress/ from, and a read
    # that carries fewer rows writes fewer pictures: on 30 Dec the flyers that ended on
    # the 29th and 30th took the read from 208 rows to 104, so the file dropped from 152
    # pictures to 81 while data/offers.json still carried the old rows and their
    # hakmarexpress-082..167 references. The pipeline's Picture references check runs
    # before the build, saw 86 references to pictures that no longer existed, and failed
    # two runs in a row - correctly, because that state deploys dead /assets paths.
    #
    # So the file keeps what the previous read wrote and adds to it. A name the catalogue
    # still references stays resolvable until the next build drops the row; the pipeline
    # prunes what nothing references any more, not the reader, which cannot see the
    # catalogue it is about to be published into.
    try:
        with open('data/hakmarexpress-images.json', encoding='utf-8') as f:
            prev_images = (json.load(f) or {}).get('images') or {}
    except Exception:
        prev_images = {}
    merged = dict(prev_images)
    merged.update(images)
    with open('data/hakmarexpress-images.json', 'w', encoding='utf-8') as f:
        json.dump(dict(chain='hakmarexpress', images=merged), f)
    print(json.dumps({**stats, 'out': args.out}, indent=1, ensure_ascii=False))


if __name__ == '__main__':
    main()
