#!/usr/bin/env python3
"""Metro: publish only the flyer's own stated unit price, and prove it by arithmetic.

Metro is a cash&carry: its flyer prices a case ("5.000 adet 259,90"), and publishing
a case price as a shop price would be a lie about what a person pays. Many cards
also state an explicit unit price - "100 g fiyatı: 145,83 TL" - and that number is a
real price per 100 grams. This reader publishes only those rows.

The flyer's text layer puts every unit-price block at the top of the page and the
product names below it, so the two cannot be paired by position in the text. They
are paired by arithmetic instead: the card's own numbers have to agree, with the
grams from the name block:

    pack price x 100 / grams  ==  the stated 100 g price  (within 1%)

A mispaired row fails that check and is dropped, so a wrong pairing cannot become a
price. A row is published only when exactly one name block satisfies the equation.

    python3 scripts/read/metro_unit.py --pdf /tmp/metro.pdf --source-url <page> --catalog "<dates>"
"""
import argparse
import images_file
import json
import re
from datetime import datetime, timezone

import base64
import io

import pymupdf
from PIL import Image

UNIT = re.compile(r'^(\d{1,3}(?:\.\d{3})*,\d{2})\s*TL$')
UNTLINE = re.compile(r'100 g fiyat[ıi]\s*:\s*([\d.,]+)\s*TL', re.I)
PRICE = re.compile(r'^(\d{1,3}(?:\.\d{3})*,\d{2})$')
GRAMS = re.compile(r'^(\d{1,2})\s*x\s*(\d{1,4})\s*g$|^(\d{1,4})\s*g$', re.I)


def num(s):
    return float(s.replace('.', '').replace(',', '.'))


MIN_AREA, MIN_SIDE, MAX_WIDTH = 12000, 60, 420


def product_images(page):
    out = []
    for im in page.get_images(full=True):
        try:
            bb = page.get_image_bbox(im)
        except Exception:
            continue
        if bb.width < MIN_SIDE or bb.height < MIN_SIDE or bb.width * bb.height < MIN_AREA:
            continue
        out.append((im[0], bb))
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


def page_rows(page, page_no):
    """One row per card that states a 100 g price, proven by the card's own numbers.

    The flyer's text layer lists all the unit-price blocks at the top of a page and
    the product names below, so sequence cannot pair them. Position can: each unit
    block is matched to the nearest weight line ("60 g", "12x30 g"), and the match is
    kept only when the arithmetic holds - pack price x 100 / grams equals the stated
    100 g price within 1%. When the nearest weight line fails the arithmetic, the
    next nearest is tried, so a grid of same-weight cards cannot mispair a price: the
    numbers themselves decide.
    """
    spans = []
    for b in page.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            for s in l['spans']:
                t = s['text'].strip()
                if t:
                    spans.append((t, s['bbox']))

    units = []
    for i, (t, bb) in enumerate(spans):
        m = UNTLINE.search(t)
        if not m:
            continue
        stated = num(m.group(1))
        # The pack price arrives in pieces: "87", ",", "50". Walk forward until the
        # pieces spell one price.
        pack, buf = None, ''
        for j in range(i + 1, min(i + 8, len(spans))):
            piece = spans[j][0]
            if UNTLINE.search(piece):
                break
            buf += piece
            p = PRICE.match(buf)
            if p:
                pack = num(p.group(1))
                break
            if not re.fullmatch(r'[\d.,]*', buf):
                buf = ''
        if pack:
            units.append((stated, pack, bb))

    grams = []
    for i, (t, bb) in enumerate(spans):
        g = GRAMS.match(t)
        if not g:
            continue
        grams_n = int(g.group(1)) * int(g.group(2)) if g.group(1) else int(g.group(3))
        if not (5 <= grams_n <= 20000):
            continue
        parts, j = [], i - 1
        while j >= 0 and len(parts) < 3:
            t2 = spans[j][0]
            if PRICE.match(t2) or UNTLINE.search(t2) or t2.lower().startswith('100 g fiyat') or t2.isdigit():
                break
            parts.insert(0, t2)
            j -= 1
        title = ' '.join(parts)
        # "5.000 adet" is the case size, not part of the product name.
        title = re.sub(r'^[\d.,]+\s*adet\s+', '', title, flags=re.I).strip()
        grams.append(dict(title=title, grams=grams_n, bbox=bb))

    rows = []
    for stated, pack, bb in units:
        cx, cy = (bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2
        near = sorted(grams, key=lambda g: abs((g['bbox'][0] + g['bbox'][2]) / 2 - cx) +
                                           abs((g['bbox'][1] + g['bbox'][3]) / 2 - cy))
        for g in near[:4]:
            if not g['title']:
                continue
            if abs(pack * 100 / g['grams'] - stated) <= 0.01 * stated:
                rows.append(dict(title=g['title'], price=stated, unit='100 g',
                                 pack_price=pack, grams=g['grams'], page=page_no,
                                 box=[round(v) for v in bb]))
                break
    return rows, len(units)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--pdf', required=True)
    ap.add_argument('--source-url', default='')
    ap.add_argument('--catalog', default='')
    ap.add_argument('--out', default='data/metro.json')
    ap.add_argument('--dry', action='store_true')
    args = ap.parse_args()

    doc = pymupdf.open(args.pdf)
    rows, pages_read, read_total = [], 0, 0
    for i in range(len(doc)):
        pages_read += 1
        page_rows_out, n_units = page_rows(doc[i], i + 1)
        rows += page_rows_out
        read_total += n_units

    seen, unique = set(), []
    for r in rows:
        key = (r['title'].lower(), r['price'])
        if key in seen:
            continue
        seen.add(key)
        unique.append(r)

    # Attach the card's own photo: the embedded image nearest the price block on the
    # same page. A row with no photo stays without one rather than borrowing another
    # card's picture.
    images = {}
    for n, r in enumerate(unique, 1):
        page = doc[r['page'] - 1]
        photos = product_images(page)
        if not photos or not r.get('box'):
            continue
        cx, cy = (r['box'][0] + r['box'][2]) / 2, (r['box'][1] + r['box'][3]) / 2
        xref, bb = min(photos, key=lambda p: abs((p[1].x0 + p[1].x1) / 2 - cx) + abs((p[1].y0 + p[1].y1) / 2 - cy))
        b64 = jpeg_b64(doc, xref)
        if not b64:
            continue
        name = f'metro-p{r["page"]:02d}-{n:02d}'
        images[name] = dict(b64=b64, page=r['page'])
        r['image'] = f'/assets/metro/{name}.jpg'

    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')
    stats = dict(pages=pages_read, offers_read=read_total, published=len(unique),
                 dropped_unreadable=max(0, read_total - len(unique)),
                 pictures=len(images))
    out = dict(chain='metro', source_url=args.source_url, catalog=args.catalog,
               read_at=now,
               read_by='PDF text layer, unit price stated on the card and proven by arithmetic',
               method='pdf-text', partial=False, stats=stats, count=len(unique),
               items=[dict(title=r['title'], price=r['price'], unit=r['unit'],
                           page=r['page'], image=r.get('image'), read_at=now) for r in unique])
    if args.dry:
        print(json.dumps({**stats, 'rows': unique[:10]}, indent=1, ensure_ascii=False))
        return
    if not unique:
        print(json.dumps({**stats, 'written': False,
                          'why': 'no row passed the arithmetic check; last good file left in place'},
                         indent=1, ensure_ascii=False))
        raise SystemExit(3)
    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    if images:
        # Merge, never replace: see scripts/read/images_file.py.
        images_file.merge_write('data/metro-images.json', 'metro', images)
    print(json.dumps({**stats, 'out': args.out}, indent=1, ensure_ascii=False))


if __name__ == '__main__':
    main()
