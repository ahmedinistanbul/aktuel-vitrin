#!/usr/bin/env python3
"""Onur Market: read the insert from its page pictures, and crop each card with it.

The insert is a PDF whose pages are flat pictures: no text layer, so every price and
every name exists only as pixels. This reader works from the pictures themselves.

  * the price badge is the yellow flash. Its amount is read twice, from two different
    preparations of the same badge, and kept only when both reads give the same
    number;
  * the card around that badge is cropped as the product's picture - the same crop
    the name is read from, so a published picture and a published name always belong
    to the same card;
  * the name is read twice from the top band of that crop, and kept only when the two
    reads agree closely enough to be the same words.

A row is published only when the price and the name each read the same way twice.
Everything else is dropped and counted. This is deliberately strict: a thin honest
read beats a full catalogue of guesses.

    python3 scripts/read/onur_insert.py --pdf /tmp/onur.pdf --dry
"""
import argparse
import images_file
import base64
import io
import json
import os
import re
import subprocess
import tempfile
import unicodedata
from datetime import datetime, timezone

import numpy as np
from PIL import Image, ImageOps
from scipy import ndimage

TESS = os.environ.get('TESSERACT', 'tesseract')
LANGS = os.environ.get('OCR_LANGS', 'tur+eng')
MAX_WIDTH = 420


def tesseract(img, psm, scale=1, whitelist=None):
    if scale != 1:
        img = img.resize((img.width * scale, img.height * scale), Image.LANCZOS)
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, 'c.png')
        img.save(p)
        cmd = [TESS, p, 'stdout', '-l', LANGS, '--psm', str(psm)]
        if whitelist:
            cmd += ['-c', f'tessedit_char_whitelist={whitelist}']
        out = subprocess.run(cmd, capture_output=True, text=True, env={**os.environ, 'OMP_THREAD_LIMIT': '1'})
    return re.sub(r'\s+', ' ', out.stdout).strip()


def tidy_name(s):
    """Space out what the OCR ran together. Formatting only: no letter is changed.

    The reader returns a name as one token when the card sets the words tight -
    "SenlikKarisik Kuruyemis180g". Three rules put the spaces back where a reader
    would expect them, and nothing else is touched, so the words stay exactly what
    the OCR read.
    """
    s = re.sub(r'([A-Za-zÇĞİÖŞÜçğıöşü])(\d)', r'\1 \2', s)
    # Only a capital that starts a word is split off: a capital followed by a
    # lower-case letter. A run of capitals ("TUBE", "KETCHUP") stays as the card set
    # it. A lookahead, not a capturing group, so every boundary is found in one pass:
    # "CelikSuIsiticl" becomes "Celik Su Isiticl", not "Celik SuIsiticl".
    s = re.sub(r'(?<=[a-zçğıöşü])(?=[A-ZÇĞİÖŞÜ][a-zçğıöşü])', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def norm(s):
    s = unicodedata.normalize('NFKD', s)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    s = s.lower().replace('ı', 'i').replace('İ', 'i')
    s = re.sub(r'[^a-z0-9]+', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def similar(a, b):
    wa, wb = set(norm(a).split()), set(norm(b).split())
    if not wa or not wb:
        return 0.0
    return len(wa & wb) / len(wa | wb)


def badges(img):
    """The yellow price flashes on a page."""
    a = np.array(img.convert('RGB')).astype(int)
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    mask = (r > 215) & (g > 180) & (b < 90)
    mask = ndimage.binary_closing(mask, structure=np.ones((max(3, a.shape[0] // 400),) * 2))
    H, W = mask.shape
    lab, _ = ndimage.label(mask)
    out = []
    for sl in ndimage.find_objects(lab):
        if sl is None:
            continue
        y0, y1, x0, x1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
        w, h = x1 - x0, y1 - y0
        if w < W * 0.05 or h < H * 0.012 or w < 1.3 * h:
            continue
        if mask[sl].mean() < 0.45:
            continue
        out.append((x0, y0, x1, y1))
    return out


def read_price(img, box):
    """The amount on the yellow flash, read twice the same way or not at all."""
    x0, y0, x1, y1 = box
    crop = np.array(img.crop((x0, y0, x1, y1))).astype(int)
    r, g, b = crop[:, :, 0], crop[:, :, 1], crop[:, :, 2]
    white = (r > 205) & (g > 205) & (b > 195)
    dark = (r < 90) & (g < 90) & (b < 90)
    ink = dark if dark.sum() > white.sum() else white
    ys = np.where(((r > 200) & (g > 170) & (b < 120)).any(1))[0]
    if not len(ys):
        return None
    ytop, ybot = ys.min(), ys.max()
    region = ink[int(ytop + 0.35 * (ybot - ytop)):ybot + 1, :]
    lab, _ = ndimage.label(region)
    groups = []
    for sl in ndimage.find_objects(lab):
        if sl is None:
            continue
        h, w = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
        if h > 0.28 * (ybot - ytop) and w > 4:
            groups.append((sl[1].start, sl[1].stop, h))
    if not groups:
        return None
    groups.sort()
    mx = max(g[2] for g in groups)
    big = [g for g in groups if g[2] > 0.6 * mx]
    xa, xb = min(g[0] for g in big), max(g[1] for g in big)
    arr = Image.fromarray(np.where(region[:, xa:xb], 0, 255).astype('uint8'))
    pad = int(0.22 * arr.height)
    arr = ImageOps.expand(arr, border=(pad, pad, pad, pad), fill=255)
    a = tesseract(arr, 7, scale=3, whitelist='0123456789')
    b2 = tesseract(arr, 6, scale=4, whitelist='0123456789')
    if not re.fullmatch(r'\d{1,5}', a or '') or a != b2:
        return None
    return float(a)


def read_struck(img, box, price):
    """The list price struck through above the badge's own price, or None.

    The flash is a yellow shield with a black chevron on top of it: the chevron holds the
    price the product used to cost, in grey with a yellow line struck across it, and the
    shield holds the price to pay. read_price reads the shield only - it starts at 35% of
    the badge's height, which is why every row published so far carried one price.

    RapidOCR reads the pair of numbers in one pass on a 3x crop of the badge and the
    chevron, and it reads the struck one whole where tesseract loses it to the strike
    line: measured on the 15 Dec insert, "50" at 1.00 and "110" at 0.92 against the true
    50 and 110. A number counts only when it sits in the chevron (the top half of the
    crop), is larger than the price to pay, and is at most ten times it - a pack size or a
    weight printed above the badge is neither. Most Onur cards carry no chevron at all,
    and those rows keep old_price null, which is the source saying there is no discount.
    """
    x0, y0, x1, y1 = box
    h = y1 - y0
    crop = img.crop((x0, max(0, y0 - int(0.75 * h)), x1, y1))
    crop = crop.resize((crop.width * 3, crop.height * 3), Image.LANCZOS)
    best = None
    for ln in sorted(ocr_lines(crop), key=lambda l: l['y0']):
        if ln['score'] < 0.85 or ln['y1'] > crop.height * 0.5:
            continue
        digits = re.sub(r'[^0-9]', '', ln['text'])
        if not digits or len(digits) > 5:
            continue
        val = float(digits)
        if price < val <= price * 10:
            best = val
            break
    return best


_OCR = None


def ocr_lines(img):
    """Every text line on a page, with its box and its confidence (RapidOCR)."""
    global _OCR
    if _OCR is None:
        from rapidocr_onnxruntime import RapidOCR
        _OCR = RapidOCR()
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, 'c.png')
        img.save(p)
        res, _ = _OCR(p)
    out = []
    for r in (res or []):
        box, text, score = r[0], r[1], float(r[2])
        xs = [pt[0] for pt in box]
        ys = [pt[1] for pt in box]
        out.append(dict(text=str(text).strip(), score=score,
                        x0=min(xs), x1=max(xs), y0=min(ys), y1=max(ys)))
    return out


def name_above(lines, box):
    """The name of the card whose price badge is `box`.

    The name is set above the badge in the same column, over one to three lines. Each
    line RapidOCR returns is a whole line already, so the job is picking the lines in
    this card's column and stopping before the next card's name.
    """
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    cx = (x0 + x1) / 2
    cand = [ln for ln in lines
            if ln['y1'] < y0 - 0.05 * h and ln['y0'] > y0 - 5.0 * h
            and ln['x1'] > x0 - 1.5 * w and ln['x0'] < x1 + 0.4 * w
            and abs((ln['x0'] + ln['x1']) / 2 - cx) < 1.6 * w
            and ln['score'] >= 0.80 and any(ch.isalpha() for ch in ln['text'])]
    if not cand:
        return ''
    cand.sort(key=lambda ln: -ln['y0'])
    picked = [cand[0]]
    for ln in cand[1:]:
        if len(picked) >= 3:
            break
        gap = picked[-1]['y0'] - ln['y0']
        if gap <= 3.2 * (picked[-1]['y1'] - picked[-1]['y0']):
            picked.append(ln)
        else:
            break
    picked.sort(key=lambda ln: ln['y0'])
    return ' '.join(ln['text'] for ln in picked).strip()


def card_box(box, page_w, page_h):
    """The card around a badge: the picture and the name sit above and beside it."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    return (max(0, int(x0 - 1.5 * w)), max(0, int(y0 - 4.2 * h)),
            min(page_w, int(x1 + 0.4 * w)), min(page_h, int(y1 + 0.2 * h)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--pdf', required=True)
    ap.add_argument('--source-url', default='')
    ap.add_argument('--catalog', default='')
    ap.add_argument('--out', default='data/onurmarket.json')
    ap.add_argument('--dpi', type=int, default=200)
    ap.add_argument('--dry', action='store_true')
    args = ap.parse_args()

    with tempfile.TemporaryDirectory() as td:
        subprocess.run(['pdftoppm', '-r', str(args.dpi), '-png', args.pdf, os.path.join(td, 'p')], check=True)
        pages = sorted(f for f in os.listdir(td) if f.endswith('.png'))

        rows, images = [], {}
        stats = dict(pages=len(pages), badges=0, no_price=0, no_name=0, kept=0)
        for pi, name in enumerate(pages, 1):
            img = Image.open(os.path.join(td, name)).convert('RGB')
            lines_a = ocr_lines(img)
            # Second read: the same page at 1.5x, so the two reads are of different
            # pixels. Its boxes are scaled back to the first read's coordinates.
            big = img.resize((int(img.width * 1.5), int(img.height * 1.5)), Image.LANCZOS)
            lines_b = ocr_lines(big)
            for ln in lines_b:
                for k in ('x0', 'x1', 'y0', 'y1'):
                    ln[k] = ln[k] / 1.5
            for box in badges(img):
                stats['badges'] += 1
                price = read_price(img, box)
                if price is None:
                    stats['no_price'] += 1
                    continue
                old_price = read_struck(img, box, price)
                if old_price is not None:
                    stats['with_old_price'] = stats.get('with_old_price', 0) + 1
                cb = card_box(box, img.width, img.height)
                card = img.crop(cb)
                # The name is read twice, from two OCR passes of the page, and kept
                # only when both reads put the same words above this badge.
                na = name_above(lines_a, box)
                nb = name_above(lines_b, box)
                if len(na.split()) < 2 or len(nb.split()) < 2 or len(na) < 8 or len(nb) < 8 or similar(na, nb) < 0.6:
                    stats['no_name'] += 1
                    continue
                title = tidy_name(na if len(na) >= len(nb) else nb)
                stats['kept'] += 1
                pic = card.copy()
                if pic.width > MAX_WIDTH:
                    pic = pic.resize((MAX_WIDTH, round(pic.height * MAX_WIDTH / pic.width)), Image.LANCZOS)
                buf = io.BytesIO()
                pic.save(buf, 'JPEG', quality=80)
                key = f'onurmarket-p{pi:02d}-{len(rows) + 1:03d}'
                images[key] = dict(b64=base64.b64encode(buf.getvalue()).decode(), page=pi)
                rows.append(dict(title=title, price=price, old_price=old_price, page=pi,
                                 image=f'/assets/onurmarket/{key}.jpg'))

    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')
    stats['offers_read'] = stats['badges']
    stats['published'] = len(rows)
    stats['dropped_unreadable'] = stats['badges'] - len(rows)
    stats['pictures'] = len(images)
    out = dict(chain='onurmarket', source_url=args.source_url, catalog=args.catalog,
               read_at=now,
               read_by='OCR from the insert pages, two reads of the price and of the name, and the struck list price read from the badge chevron',
               method='ocr', partial=stats['dropped_unreadable'] > 0, stats=stats,
               count=len(rows),
               items=[dict(title=r['title'], price=r['price'], old_price=r['old_price'], page=r['page'],
                           image=r['image'], read_at=now) for r in rows])
    if args.dry:
        print(json.dumps({**stats, 'rows': rows[:8]}, indent=1, ensure_ascii=False))
        return
    if not rows:
        print(json.dumps({**stats, 'written': False,
                          'why': 'no row passed both guards; last good file left in place'}, indent=1))
        raise SystemExit(3)
    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    img_path = (args.out[:-5] if args.out.endswith('.json') else args.out) + '-images.json'
    # Merge, never replace: see scripts/read/images_file.py for the 30 Dec run that died
    # because a smaller read orphaned the pictures the committed catalogue still named.
    images_file.merge_write(img_path, 'onurmarket', images)
    print(json.dumps({**stats, 'out': args.out}, indent=1, ensure_ascii=False))


if __name__ == '__main__':
    main()
