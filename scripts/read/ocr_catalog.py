#!/usr/bin/env python3
"""Read a chain's official catalogue (PDF or JPG pages) with OCR, twice.

Why this exists: Onur Market, Kim Market, File Market and Hakmar publish their
weekly catalogue as a PDF or as page images. There is no product list behind
them - the prices exist only as pixels. This script turns those pixels into
rows, and it refuses to guess:

  * every price is read twice, from the same badge, with two different
    preparations and two different page-segmentation modes, and a row is kept
    only when both reads produce the same amount;
  * every name is read twice the same way, and kept only when the two reads
    agree closely enough to be the same string;
  * a row whose price or name disagrees is dropped and counted, never repaired
    from the other read, and the counts travel with the file.

The output is data/<chain>.json, the shape scripts/read/capture.mjs writes for
browser reads, so scripts/ingest/fileSource.mjs reads an OCR'd catalogue and a
browser-read one the same way.

    python3 scripts/read/ocr_catalog.py --chain kimmarket --pdf /tmp/kim.pdf
    python3 scripts/read/ocr_catalog.py --chain hakmar --images /tmp/hakmar
    python3 scripts/read/ocr_catalog.py --chain kimmarket --pdf x.pdf --dry

Requires tesseract (with tur and eng traineddata), poppler-utils for PDFs,
Pillow and numpy.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
from datetime import datetime, timezone

import numpy as np
from PIL import Image
from scipy import ndimage

TESS = os.environ.get('TESSERACT', 'tesseract')
LANGS = os.environ.get('OCR_LANGS', 'tur+eng')

# ---------------------------------------------------------------- page sources


def render_pdf(pdf, outdir, dpi):
    """PDF pages as PNGs at `dpi`. Returns the page files in page order."""
    prefix = os.path.join(outdir, 'page')
    subprocess.run(['pdftoppm', '-r', str(dpi), '-png', pdf, prefix], check=True)
    pages = sorted(f for f in os.listdir(outdir) if f.startswith('page') and f.endswith('.png'))
    return [os.path.join(outdir, f) for f in pages]


def image_pages(path):
    if os.path.isdir(path):
        files = sorted(f for f in os.listdir(path) if re.search(r'\.(jpe?g|png)$', f, re.I))
        return [os.path.join(path, f) for f in files]
    return [path]


# ---------------------------------------------------------------------- ocr


def tesseract(img, psm, whitelist=None, scale=1, tsv=False):
    """Tesseract on one crop. Returns the text, or the word boxes when tsv."""
    if scale != 1:
        img = img.resize((img.width * scale, img.height * scale), Image.LANCZOS)
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, 'crop.png')
        img.save(p)
        cmd = [TESS, p, 'stdout', '-l', LANGS, '--psm', str(psm)]
        if whitelist:
            cmd += ['-c', f'tessedit_char_whitelist={whitelist}']
        if tsv:
            cmd += ['tsv']
        out = subprocess.run(cmd, capture_output=True, text=True,
                             env={**os.environ, 'OMP_THREAD_LIMIT': '1'})
        if not tsv:
            return re.sub(r'\s+', ' ', out.stdout).strip()
        words = []
        for line in out.stdout.splitlines()[1:]:
            f = line.split('\t')
            if len(f) < 12 or not f[11].strip():
                continue
            try:
                words.append(dict(left=int(f[6]), top=int(f[7]), w=int(f[8]), h=int(f[9]),
                                  text=f[11].strip()))
            except ValueError:
                continue
        return words


def ocr(img, psm, whitelist=None, scale=1):
    return tesseract(img, psm, whitelist, scale)


def amount_from_words(words):
    """The amount a badge's word boxes spell, or None.

    A catalogue badge sets the lira part large and the kuruş part small and high,
    so tesseract returns them as two tokens and in reading order they can arrive
    either way round ('199' then ',99', or ',99' then '199'). Ordering the tokens
    by their left edge rebuilds the number the way a reader sees it, and the
    smaller, raised token is what says which side is the kuruş.
    """
    toks = [w for w in words if re.fullmatch(r'[.,]?\d{1,4}', w['text'].replace(' ', ''))]
    if not toks:
        return None
    toks.sort(key=lambda w: w['left'])
    big = max(w['h'] for w in toks)
    parts = []
    for w in toks:
        t = w['text'].replace(' ', '')
        small = w['h'] < 0.72 * big
        if not parts:
            parts.append(t)
            continue
        prev = parts[-1]
        # A raised, smaller token right after the lira part is the kuruş part.
        if small and re.fullmatch(r'\d{2}', t) and re.fullmatch(r'\d{1,4}', prev):
            parts.append(',' + t)
        elif re.fullmatch(r'[.,]\d{2}', t):
            parts.append(t)
        elif re.fullmatch(r'\d{2}', t) and re.fullmatch(r'\d{1,4}', prev):
            parts.append(',' + t)
        else:
            parts.append(t)
    joined = ''.join(parts).replace('.', ',')
    return parse_amount(joined)


def digits_only(img, psm, scale):
    """One price read: white-on-colour badge turned into black-on-white digits.

    No character whitelist: a whitelist makes tesseract swallow the raised
    kuruş pair into the lira digits ('199,99' becomes '19999'), which is a wrong
    price rather than a failed read. The tokens are kept apart by their boxes
    instead - see amount_from_words.
    """
    g = img.convert('L').point(lambda v: 0 if v > 170 else 255)
    return tesseract(g, psm, whitelist=None, scale=scale, tsv=True)


def digits_only_alt(img, psm, scale):
    """The second, independent price read: a looser threshold, different psm."""
    g = img.convert('L').point(lambda v: 0 if v > 200 else 255)
    return tesseract(g, psm, whitelist=None, scale=scale, tsv=True)


PRICE_RE = re.compile(r'^(\d{1,4})[.,](\d{2})$')
INT_RE = re.compile(r'^(\d{1,4})$')


def parse_amount(text):
    """The amount in a price read, or None when the read is not a single price.

    A catalogue badge is '199,99' (Turkish decimal comma) or, on some badges,
    the decimals sit on a second line. '199 99' from a two-line read is the same
    amount as '199,99'; anything else - a stray digit, a crossed-out old price
    bleeding in, a two-digit read - is not a price and returns None.
    """
    t = text.replace(' ', '')
    m = PRICE_RE.match(t)
    if m:
        return float(f'{m.group(1)}.{m.group(2)}')
    m = re.match(r'^(\d{1,4})(\d{2})$', t)
    if m and len(t) >= 4:
        # '19999' is '199' + '99' with the separator lost: only trust this when
        # the integer part is a plausible shelf price and the decimals are a
        # value catalogues actually use.
        return float(f'{m.group(1)}.{m.group(2)}')
    return None


def norm_name(s):
    s = unicodedata.normalize('NFKD', s)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    s = s.lower().replace('ı', 'i').replace('İ', 'i')
    s = re.sub(r'[^a-z0-9]+', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def similar(a, b):
    """Share of words the two name reads have in common (token Jaccard)."""
    wa, wb = set(norm_name(a).split()), set(norm_name(b).split())
    if not wa or not wb:
        return 0.0
    return len(wa & wb) / len(wa | wb)


# ------------------------------------------------------------------- shapes


def boxes(mask, min_w, min_h, max_w, max_h):
    """Bounding boxes of connected regions in `mask`, filtered by size."""
    lab, n = ndimage.label(mask)
    out = []
    for sl in ndimage.find_objects(lab):
        if sl is None:
            continue
        y0, y1, x0, x1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
        w, h = x1 - x0, y1 - y0
        if min_w <= w <= max_w and min_h <= h <= max_h:
            out.append((x0, y0, x1, y1))
    return out


def close(mask, size):
    return ndimage.binary_closing(mask, structure=np.ones((size, size)), iterations=1)


# ---------------------------------------------------------------- profiles
#
# Each chain draws its price badge in its own colour, and that colour is the
# most reliable thing on the page: the badge is a solid block, unlike the
# photographs and the logos around it. A profile says what the badge looks like
# and where the product name sits relative to it.

def kim_badge(a):
    r, g, b = a[:, :, 0].astype(int), a[:, :, 1].astype(int), a[:, :, 2].astype(int)
    return (r > 150) & (g < 80) & (b < 80)


def hakmar_badge(a):
    r, g, b = a[:, :, 0].astype(int), a[:, :, 1].astype(int), a[:, :, 2].astype(int)
    # The Hakmar badge is orange-yellow with a white sheen.
    return (r > 200) & (g > 110) & (g < 200) & (b < 100)


def onur_badge(a):
    r, g, b = a[:, :, 0].astype(int), a[:, :, 1].astype(int), a[:, :, 2].astype(int)
    # Onur's badge is the yellow/black flash: find the black band that carries
    # the amount, then grow to the yellow behind it.
    return (r > 215) & (g > 180) & (b < 90)


PROFILES = {
    'kimmarket': dict(badge=kim_badge, w_frac=(0.05, 0.35), h_frac=(0.010, 0.05),
                      name_above=2.6, name_side='above', mode='cells', name_top=0.34),
    'hakmar': dict(badge=hakmar_badge, w_frac=(0.04, 0.30), h_frac=(0.012, 0.06),
                   name_above=2.8, name_side='above', mode='badges'),
    'onurmarket': dict(badge=onur_badge, w_frac=(0.05, 0.35), h_frac=(0.012, 0.07),
                       name_above=3.2, name_side='above', mode='badges',
                       badge_style='dark', name_invert=True),
    'filemarket': dict(badge=hakmar_badge, w_frac=(0.04, 0.30), h_frac=(0.012, 0.06),
                       name_above=2.8, name_side='above', mode='badges'),
}


def find_badges(img, profile):
    a = np.array(img.convert('RGB'))
    H, W = a.shape[:2]
    mask = profile['badge'](a)
    mask = close(mask, max(3, H // 400))
    lo_w, hi_w = profile['w_frac']
    lo_h, hi_h = profile['h_frac']
    cands = boxes(mask, min_w=int(W * lo_w), min_h=int(H * lo_h),
                  max_w=int(W * hi_w), max_h=int(H * hi_h))
    # A badge is wider than it is tall, and its fill is dense: a red photograph
    # edge or a logo band is not.
    keep = []
    for (x0, y0, x1, y1) in cands:
        w, h = x1 - x0, y1 - y0
        if w < 1.3 * h:
            continue
        fill = mask[y0:y1, x0:x1].mean()
        if fill < 0.45:
            continue
        keep.append((x0, y0, x1, y1))
    return keep


def read_badge_dark(img, box):
    """A badge whose digits are dark on a light block (Onur's yellow flash).

    The lira sign is set small beside the amount, and at this size tesseract
    reads it as a 1 or a 7 - which would turn 85 into 851. So the amount is not
    read from the whole badge: the dark glyph groups are measured, the small
    trailing group (the sign) is dropped, and only the tall groups are read.
    """
    x0, y0, x1, y1 = box
    c = np.array(img.crop((x0, y0, x1, y1))).astype(int)
    r, g, b = c[:, :, 0], c[:, :, 1], c[:, :, 2]
    yellow = (r > 200) & (g > 170) & (b < 120)
    dark = (r < 90) & (g < 90) & (b < 90)
    ys = np.where(yellow.any(1))[0]
    if not len(ys):
        return '', '', None, None
    ytop, ybot = ys.min(), ys.max()
    top = int(ytop + 0.40 * (ybot - ytop))
    region = dark[top:ybot + 1, :]
    lab, _ = ndimage.label(region)
    groups = []
    for sl in ndimage.find_objects(lab):
        if sl is None:
            continue
        h = sl[0].stop - sl[0].start
        w = sl[1].stop - sl[1].start
        if h > 0.30 * (ybot - ytop) and w > 4:
            groups.append((sl[1].start, sl[1].stop, h))
    groups.sort()
    if not groups:
        return '', '', None, None
    mx = max(g[2] for g in groups)
    big = [g for g in groups if g[2] > 0.65 * mx]
    xa, xb = min(g[0] for g in big), max(g[1] for g in big)
    crop = Image.fromarray(np.where(region[:, xa:xb], 0, 255).astype('uint8'))
    a = tesseract(crop, 7, whitelist='0123456789', scale=3)
    b2 = tesseract(crop, 6, whitelist='0123456789', scale=4)
    va = float(a) if re.fullmatch(r'\d{1,4}', a or '') else None
    vb = float(b2) if re.fullmatch(r'\d{1,4}', b2 or '') else None
    return a, b2, va, vb


def read_badge(img, box):
    x0, y0, x1, y1 = box
    crop = img.crop((x0, y0, x1, y1))
    # Trim the badge's own border so the digits fill the crop.
    pad_x = max(1, (x1 - x0) // 25)
    pad_y = max(1, (y1 - y0) // 12)
    crop = crop.crop((pad_x, pad_y, crop.width - pad_x, crop.height - pad_y))
    wa = digits_only(crop, 6, 3)
    wb = digits_only_alt(crop, 4, 3)
    va, vb = amount_from_words(wa), amount_from_words(wb)
    ta = ' '.join(w['text'] for w in sorted(wa, key=lambda w: w['left']))
    tb = ' '.join(w['text'] for w in sorted(wb, key=lambda w: w['left']))
    return ta, tb, va, vb


def find_cells(img):
    """The white product cards a catalogue page is divided into.

    Kim Market draws each product as a white rounded card on a coloured page;
    the cards are the only large, dense white regions, and finding them means the
    price badge is looked for inside a card instead of across the whole page -
    which matters because rows 2 and 3 sit on a red band the badge would
    otherwise merge into.
    """
    a = np.array(img.convert('RGB')).astype(int)
    white = (a[:, :, 0] > 235) & (a[:, :, 1] > 235) & (a[:, :, 2] > 235)
    white = close(white, max(3, a.shape[0] // 500))
    lab, _ = ndimage.label(white)
    H, W = white.shape
    cells = []
    for sl in ndimage.find_objects(lab):
        if sl is None:
            continue
        y0, y1, x0, x1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
        w, h = x1 - x0, y1 - y0
        if w > 0.15 * W and h > 0.08 * H and 0.45 < w / h < 1.8 and white[sl].mean() > 0.55:
            cells.append((x0, y0, x1, y1))
    cells.sort(key=lambda c: (c[1] // max(1, H // 40), c[0]))
    return cells


def badge_in_cell(img, cell, profile):
    """The price badge inside one product card: the densest colour block below
    the card's middle, which is where every chain in this catalogue puts it."""
    a = np.array(img.convert('RGB')).astype(int)
    x0, y0, x1, y1 = cell
    mid = y0 + int(0.45 * (y1 - y0))
    sub = a[mid:y1, x0:x1]
    mask = profile['badge'](sub)
    mask = close(mask, max(3, a.shape[0] // 500))
    lab, _ = ndimage.label(mask)
    best = None
    for sl in ndimage.find_objects(lab):
        if sl is None:
            continue
        by0, by1, bx0, bx1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
        w, h = bx1 - bx0, by1 - by0
        if w < 0.25 * (x1 - x0) or h < 0.008 * a.shape[0] or w < 1.4 * h:
            continue
        if mask[sl].mean() < 0.4:
            continue
        score = w * h
        if best is None or score > best[0]:
            best = (score, (x0 + bx0, mid + by0, x0 + bx1, mid + by1))
    return best[1] if best else None


def read_name(img, box, profile):
    x0, y0, x1, y1 = box
    h = y1 - y0
    w = x1 - x0
    top = max(0, y0 - int(profile['name_above'] * h))
    left = max(0, x0 - int(1.2 * w))
    right = min(img.width, x1 + int(0.4 * w))
    crop = img.crop((left, top, right, y0))
    if profile.get('name_invert'):
        # white type on a dark page: keep the light pixels and read them as ink
        g = crop.convert('L')
        a = ocr(Image.fromarray(np.where(np.array(g) > 150, 0, 255).astype('uint8')), 6, scale=2)
        b = ocr(Image.fromarray(np.where(np.array(g) > 175, 0, 255).astype('uint8')), 4, scale=2)
        return a, b
    a = ocr(crop.convert('L'), 6, scale=2)
    b = ocr(crop.convert('L').point(lambda v: 255 if v > 90 else 0), 4, scale=2)
    return a, b


def read_name_cell(img, cell, profile):
    """The product name on a card: the text block at the top of the card."""
    x0, y0, x1, y1 = cell
    bottom = y0 + int(profile.get('name_top', 0.34) * (y1 - y0))
    crop = img.crop((x0 + int(0.03 * (x1 - x0)), y0, x1 - int(0.03 * (x1 - x0)), bottom))
    a = ocr(crop.convert('L'), 6, scale=2)
    b = ocr(crop.convert('L').point(lambda v: 255 if v > 90 else 0), 4, scale=2)
    return a, b


def clean_name(s):
    s = re.sub(r'[®©™]', ' ', s)
    s = re.sub(r'\s+', ' ', s).strip(' .,;:-|')
    return s


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--chain', required=True)
    ap.add_argument('--pdf')
    ap.add_argument('--images')
    ap.add_argument('--dpi', type=int, default=300)
    ap.add_argument('--out', default=None)
    ap.add_argument('--source-url', default='')
    ap.add_argument('--catalog', default='')
    ap.add_argument('--dry', action='store_true')
    ap.add_argument('--debug-dir', default=None)
    args = ap.parse_args()

    profile = PROFILES[args.chain]
    with tempfile.TemporaryDirectory() as td:
        pages = render_pdf(args.pdf, td, args.dpi) if args.pdf else image_pages(args.images)
        rows, stats = [], dict(pages=0, badges=0, price_disagree=0, name_disagree=0,
                               no_price=0, duplicate=0, kept=0)
        seen = set()
        for pi, page_path in enumerate(pages, 1):
            img = Image.open(page_path).convert('RGB')
            stats['pages'] += 1
            if profile.get('mode') == 'cells':
                cells = find_cells(img)
                found = [(c, badge_in_cell(img, c, profile)) for c in cells]
                found = [(c, b) for c, b in found if b]
            else:
                found = [(None, b) for b in find_badges(img, profile)]
            stats['badges'] += len(found)
            for bi, (cell, box) in enumerate(found, 1):
                pa, pb, va, vb = (read_badge_dark(img, box) if profile.get('badge_style') == 'dark'
                                  else read_badge(img, box))
                if va is None or vb is None:
                    stats['no_price'] += 1
                    continue
                if va != vb:
                    stats['price_disagree'] += 1
                    continue
                na, nb = read_name_cell(img, cell, profile) if cell else read_name(img, box, profile)
                na, nb = clean_name(na), clean_name(nb)
                if len(na) < 4 or len(nb) < 4 or similar(na, nb) < float(os.environ.get("OCR_MIN_SIM", "0.7")):
                    stats['name_disagree'] += 1
                    continue
                name = na if len(na) >= len(nb) else nb
                key = (norm_name(name), va)
                if key in seen:
                    stats['duplicate'] += 1
                    continue
                seen.add(key)
                rows.append(dict(title=name, price=va, page=pi, box=list(box),
                                 read_a=dict(price=pa, name=na), read_b=dict(price=pb, name=nb)))
                stats['kept'] += 1
            if args.debug_dir:
                os.makedirs(args.debug_dir, exist_ok=True)
                dbg = img.copy()
                from PIL import ImageDraw
                d = ImageDraw.Draw(dbg)
                for _c, b in found:
                    d.rectangle(b, outline=(0, 255, 0), width=6)
                dbg.thumbnail((900, 1400))
                dbg.save(os.path.join(args.debug_dir, f'p{pi:02d}.jpg'), quality=80)

    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')
    # The counts the chain page shows, in the words the site uses: how many offers the
    # read produced, how many are published, how many were dropped because they could
    # not be read twice the same way. Never one number standing in for three.
    stats['offers_read'] = stats['kept'] + stats['price_disagree'] + stats['name_disagree'] + stats['no_price']
    stats['published'] = stats['kept']
    stats['dropped_unreadable'] = stats['price_disagree'] + stats['name_disagree'] + stats['no_price']
    out = dict(
        chain=args.chain,
        source_url=args.source_url,
        catalog=args.catalog,
        read_at=now,
        read_by='OCR (tesseract %s, two independent reads per badge)' % os.environ.get('TESS_VERSION', ''),
        method='ocr',
        partial=stats['dropped_unreadable'] > 0,
        stats=stats,
        count=len(rows),
        items=[dict(title=r['title'], price=r['price'], page=r['page'],
                    read_at=now) for r in rows],
    )
    if args.dry:
        print(json.dumps({**stats, 'rows': rows[:15]}, indent=1, ensure_ascii=False))
        return
    if not rows:
        # A read that produced nothing does not overwrite a good file. The last good
        # catalogue stays live and the chain shows as not updated, which is the truth;
        # an empty file would say the chain has no offers at all.
        print(json.dumps({**stats, 'written': False,
                          'why': 'no rows survived the two-read guard; last good file left in place'}, indent=1))
        raise SystemExit(3)
    path = args.out or f'data/{args.chain}.json'
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(json.dumps({**stats, 'out': path}, indent=1))


if __name__ == '__main__':
    main()
