#!/usr/bin/env python3
"""Give a catalogue read its pictures: one cropped photo per offer, stored locally.

A flyer PDF carries each product photo as its own embedded image, with the box it
was placed in. That is the picture of the card - no guessing at a crop rectangle,
no screenshot of half the page. This script pulls those images out, one per card,
and writes them where the site serves them from:

    data/<chain>-images.json   { "images": { "<file>": { "b64": "<jpeg>" } } }
    data/<chain>.json          each item gets  image: /assets/<chain>/<file>.jpg

The two are written together so a picture can never point at an offer that is not
there, and an offer never claims a picture that was not stored.

A page is only cropped when the number of product photos on it equals the number
of offers read on that page; anything else is left uncropped and counted, because
pairing by position is only safe when the two lists are the same length.

    python3 scripts/read/crop_from_pdf.py --chain hakmarexpress --pdf /tmp/x.pdf
"""
import argparse
import base64
import io
import json
import os

import pymupdf
from PIL import Image

MIN_AREA = 12000      # a product photo, not a logo or a rule
MIN_SIDE = 60
MAX_WIDTH = 420       # what the card shows is never wider than this


def product_images(page):
    """The photos placed on a page, in reading order."""
    out = []
    for im in page.get_images(full=True):
        xref = im[0]
        try:
            bb = page.get_image_bbox(im)
        except Exception:
            continue
        w, h = bb.width, bb.height
        if w < MIN_SIDE or h < MIN_SIDE or w * h < MIN_AREA:
            continue
        out.append((xref, bb))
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--chain', required=True)
    ap.add_argument('--pdf', required=True)
    ap.add_argument('--data', default=None, help='the chain file to attach pictures to')
    ap.add_argument('--dry', action='store_true')
    args = ap.parse_args()

    data_path = args.data or f'data/{args.chain}.json'
    data = json.load(open(data_path, encoding='utf-8'))
    items = data.get('items', [])

    by_page = {}
    for it in items:
        by_page.setdefault(int(it.get('page') or 0), []).append(it)

    doc = pymupdf.open(args.pdf)
    images, pages_cropped, pages_skipped = {}, 0, 0
    for pno in range(len(doc)):
        page_no = pno + 1
        rows = by_page.get(page_no) or []
        if not rows:
            continue
        photos = product_images(doc[pno])
        if len(photos) != len(rows):
            pages_skipped += 1
            continue
        pages_cropped += 1
        for n, (it, (xref, bb)) in enumerate(zip(rows, photos), 1):
            b64 = jpeg_b64(doc, xref)
            if not b64:
                continue
            name = f'{args.chain}-p{page_no:02d}-{n:02d}'
            images[name] = dict(b64=b64, page=page_no, box=[round(v) for v in bb])
            it['image'] = f'/assets/{args.chain}/{name}.jpg'

    stats = dict(pages_cropped=pages_cropped, pages_skipped=pages_skipped,
                 pictures=len(images), offers=len(items))
    if args.dry:
        print(json.dumps(stats, indent=1))
        return
    with open(f'data/{args.chain}-images.json', 'w', encoding='utf-8') as f:
        json.dump(dict(chain=args.chain, source=os.path.basename(args.pdf), images=images), f)
    with open(data_path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print(json.dumps({**stats, 'images_file': f'data/{args.chain}-images.json'}, indent=1))


if __name__ == '__main__':
    main()
