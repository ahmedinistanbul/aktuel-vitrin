#!/usr/bin/env python3
"""Read a chain's catalogue PDF that carries a real text layer.

Some chains export their catalogue from InDesign with the type still live, so the
PDF holds the product names and the prices as text - not only as pixels. Kim
Market's insert is one of those: every card's brand, product name, unit, old
price and new price are text objects with positions.

Two independent readers are used, and a row is kept only when both agree:

  * reader A is PyMuPDF's span list (text + font size + box);
  * reader B is poppler's own pdftotext -bbox-layout (words + boxes).

They are different implementations reading the same file, so an artefact in one
does not survive into the other: a name that both readers produce and a price
that both readers produce, for the same card, is a row. Everything else is
dropped and counted.

    python3 scripts/read/pdf_text_catalog.py --chain kimmarket --pdf /tmp/kim.pdf
"""
import argparse
import json
import re
import subprocess
import tempfile
from datetime import datetime, timezone

import pymupdf

PRICE_TAIL = re.compile(r'^,\d{2}$')
INT = re.compile(r'^\d{1,4}$')
CURRENCY = '₺'


def norm(s):
    s = s.lower().replace('ı', 'i').replace('İ', 'i')
    s = re.sub(r'[^a-z0-9,]+', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def tokens_ab(page):
    """Reader A: PyMuPDF spans as (text, x0, y0, x1, y1, size)."""
    out = []
    for b in page.get_text('dict')['blocks']:
        if b.get('type') != 0:
            continue
        for line in b['lines']:
            for s in line['spans']:
                t = s['text'].strip()
                if t:
                    x0, y0, x1, y1 = s['bbox']
                    out.append(dict(text=t, x0=x0, y0=y0, x1=x1, y1=y1,
                                    h=y1 - y0, size=s['size']))
    return out


def tokens_bb(pdf_path, page_no):
    """Reader B: poppler's pdftotext -bbox-layout words for one page."""
    with tempfile.NamedTemporaryFile(suffix='.xml', delete=False) as f:
        xml = f.name
    subprocess.run(['pdftotext', '-f', str(page_no), '-l', str(page_no),
                    '-bbox-layout', pdf_path, xml], check=True)
    raw = open(xml, encoding='utf-8', errors='replace').read()
    pages = raw.split('<page ')
    if len(pages) < 2:
        return []
    body = pages[1]
    out = []
    for m in re.finditer(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>', body):
        x0, y0, x1, y1 = (float(m.group(i)) for i in range(1, 5))
        t = m.group(5).strip()
        if t:
            out.append(dict(text=t, x0=x0, y0=y0, x1=x1, y1=y1, h=y1 - y0, size=y1 - y0))
    return out


def price_height(tokens):
    """The height the page uses for a price, taken from the numbers themselves.

    The tallest number on a page is not the price - it is the page number or a
    headline. The price is the height that repeats: a dozen cards use the same
    type size, and that repetition is the signature.
    """
    from collections import Counter
    hs = [round(t['h'], 1) for t in tokens if INT.match(t['text'].replace(' ', '')) and t['h'] > 6]
    if not hs:
        return None
    counts = Counter(hs)
    # The price is the tallest height that repeats: a page's old prices are set
    # smaller and repeat just as often, so the mode alone would pick the wrong
    # size on a page where most cards are discounted.
    repeated = [h for h, c in counts.items() if c >= 2]
    return max(repeated) if repeated else max(hs)


def tail_of(tokens, t):
    """The kuruş part that follows a lira amount, however it was set.

    Catalogues set a price in one of two ways: ',90' as a single token, or the
    comma and the two digits as separate tokens ('954' + ',' + '90', which is
    how Metro exports its PDF). Both are the same amount, so both are read the
    same way - by walking the tokens to the right of the lira digits in x order.
    """
    near = [u for u in tokens
            if u is not t and -2 < u['x0'] - t['x1'] < 0.9 * t['h']
            and -0.4 * t['h'] < u['y0'] - t['y0'] < 0.7 * t['h']
            and re.fullmatch(r'[.,]?\d{0,2}', u['text'].replace(' ', ''))]
    near.sort(key=lambda u: u['x0'])
    acc = ''
    box = [t['x0'], t['y0'], t['x1'], t['y1']]
    for u in near:
        s = u['text'].replace(' ', '')
        if not s:
            continue
        if acc == '' and s in (',', '.'):
            acc = ','
        elif acc == ',' and re.fullmatch(r'\d{2}', s):
            acc += s
            box[2] = max(box[2], u['x1'])
            box[3] = max(box[3], u['y1'])
            break
        elif acc == '' and re.fullmatch(r'[.,]\d{2}', s):
            acc = s
            box[2] = max(box[2], u['x1'])
            box[3] = max(box[3], u['y1'])
            break
        elif acc == '' and re.fullmatch(r'\d{2}', s):
            acc = ',' + s
            box[2] = max(box[2], u['x1'])
            box[3] = max(box[3], u['y1'])
            break
        else:
            break
    if not acc or len(acc.replace(',', '')) != 2:
        return None
    return acc, tuple(box)


def price_groups(tokens):
    """Every price on the page, as (amount, box, h).

    The catalogue sets a price as three pieces: the lira digits large, the kuruş
    pair smaller and raised, and the lira sign after them. A crossed-out old
    price sits above the new one in the same style but smaller.
    """
    ph = price_height(tokens)
    if not ph:
        return []
    nums = [t for t in tokens if INT.match(t['text'].replace(' ', ''))]
    out = []
    for t in nums:
        if not (0.85 * ph <= t['h'] <= 1.2 * ph):
            continue
        tail = tail_of(tokens, t)
        if not tail:
            continue
        acc, box = tail
        amount = float(f"{t['text'].replace(' ', '')}.{acc.replace(',', '').strip()}")
        out.append(dict(amount=amount, box=box, h=t['h']))
    return out


def split_old(prices):
    """Separate the crossed-out old price from the price being charged.

    Two prices in one card are one offer, not two: the smaller-type one above is
    what the product cost before, and the row is built from the price under it.
    """
    for p in prices:
        p['old_of'] = None
    for p in prices:
        for q in prices:
            if q is p or q['h'] >= p['h']:
                continue
            px0, py0, px1, py1 = p['box']
            qx0, qy0, qx1, qy1 = q['box']
            overlap = min(px1, qx1) - max(px0, qx0)
            if overlap > 0.5 * (px1 - px0) and 0.2 * q['h'] < qy0 - py0 < 2.5 * q['h']:
                p['old_of'] = q
                break
    return [p for p in prices if not p['old_of']]


def old_price_for(tokens, price, ph):
    """The crossed-out price above a price, read from the smaller type there.

    It is the same three-piece setting as the price itself, one size down, which
    is why it is found by its height rather than by its position alone.
    """
    x0, y0, x1, y1 = price['box']
    best = None
    for t in tokens:
        if not INT.match(t['text'].replace(' ', '')):
            continue
        if not (0.45 * ph < t['h'] < 0.85 * ph):
            continue
        overlap = min(x1, t['x1']) - max(x0, t['x0'])
        if overlap < 0.3 * (x1 - x0):
            continue
        dy = y0 - t['y0']
        if not (0.2 * ph < dy < 2.6 * ph):
            continue
        tail = [u for u in tokens if PRICE_TAIL.match(u['text'].replace(' ', ''))
                and -3 < u['y0'] - t['y0'] < 0.7 * t['h']
                and -2 < u['x0'] - t['x1'] < 0.5 * (t['x1'] - t['x0']) + 20]
        if not tail:
            continue
        tail.sort(key=lambda u: abs(u['x0'] - t['x1']))
        amount = float(f"{t['text'].replace(' ', '')}.{tail[0]['text'].replace(',', '').strip()}")
        if amount > price['amount'] and (best is None or dy < best[0]):
            best = (dy, amount)
    return best[1] if best else None


def columns_of(prices, gap=55):
    """The page's price columns, as the x-centres the cards sit in."""
    xs = sorted((p['box'][0] + p['box'][2]) / 2 for p in prices)
    cols, cur = [], [xs[0]] if xs else []
    for x in xs[1:]:
        if x - cur[-1] > gap:
            cols.append(sum(cur) / len(cur))
            cur = [x]
        else:
            cur.append(x)
    if cur:
        cols.append(sum(cur) / len(cur))
    return cols


def name_above(tokens, price, price_h, col_x=None, cols=None, ceiling=None):
    """The card's own text: the block of small type directly above the price.

    A token belongs to the column whose centre is nearest, not to every column
    it is close to: the price badge sits at the bottom left of a card while the
    name is centred, so a radius wide enough to reach the name also reaches the
    next card's name. Nearest-column assignment is what keeps them apart.
    """
    x0, y0, x1, y1 = price['box']
    cx = col_x if col_x is not None else (x0 + x1) / 2

    def own_column(t):
        if not cols:
            return abs((t['x0'] + t['x1']) / 2 - cx) < 2.0 * price_h
        return min(cols, key=lambda c: abs(c - (t['x0'] + t['x1']) / 2)) == col_x

    cands = [t for t in tokens
             if t['y1'] <= y0 + 2 and 0 < y0 - t['y1'] < 5.5 * price_h
             and (ceiling is None or t['y0'] > ceiling)
             and own_column(t)
             and t['h'] < 0.62 * price_h
             and not PRICE_TAIL.match(t['text'].replace(' ', ''))
             and not (INT.match(t['text'].replace(' ', '')) and t['h'] > 0.8 * price_h)
             and CURRENCY not in t['text']]
    if not cands:
        return ''
    cands.sort(key=lambda t: -t['y1'])
    block = [cands[0]]
    for t in cands[1:]:
        gap = min(max(0.0, t['y0'] - b['y1'], b['y0'] - t['y1']) for b in block)
        if gap > 1.2 * max(t['h'], min(b['h'] for b in block)):
            break
        block.append(t)
    block.sort(key=lambda t: (round(t['y0'], 1), t['x0']))
    return ' '.join(t['text'] for t in block)


def rows_from(tokens, page_no):
    rows = []
    ph = price_height(tokens)
    all_prices = price_groups(tokens)
    current = split_old(all_prices)
    cols = columns_of(current)
    for p in current:
        cx = (p['box'][0] + p['box'][2]) / 2
        col_x = min(cols, key=lambda c: abs(c - cx))
        # the card above this one in the same column ends where its price ends
        above = [q for q in current if q is not p and abs((q['box'][0] + q['box'][2]) / 2 - col_x) < 40
                 and q['box'][3] < p['box'][1]]
        ceiling = max((q['box'][3] for q in above), default=None)
        name = name_above(tokens, p, p['h'], col_x=col_x, cols=cols, ceiling=ceiling)
        if len(name) < 4:
            continue
        old = old_price_for(tokens, p, ph) if ph else None
        rows.append(dict(title=name, price=p['amount'], old=old, page=page_no))
    return rows


def similar(a, b):
    wa, wb = set(norm(a).split()), set(norm(b).split())
    if not wa or not wb:
        return 0.0
    return len(wa & wb) / len(wa | wb)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--chain', required=True)
    ap.add_argument('--pdf', required=True)
    ap.add_argument('--source-url', default='')
    ap.add_argument('--catalog', default='')
    ap.add_argument('--out', default=None)
    ap.add_argument('--dry', action='store_true')
    args = ap.parse_args()

    doc = pymupdf.open(args.pdf)
    rows_a, rows_b = [], []
    for i in range(len(doc)):
        ta = tokens_ab(doc[i])
        tb = tokens_bb(args.pdf, i + 1)
        rows_a += rows_from(ta, i + 1)
        rows_b += rows_from(tb, i + 1)

    stats = dict(pages=len(doc), read_a=len(rows_a), read_b=len(rows_b),
                 agreed=0, only_a=0, only_b=0)
    kept = []
    used_b = set()
    for a in rows_a:
        match = None
        for j, b in enumerate(rows_b):
            if j in used_b:
                continue
            if abs(a['price'] - b['price']) < 0.001 and similar(a['title'], b['title']) >= 0.6:
                match = (j, b)
                break
        if not match:
            stats['only_a'] += 1
            continue
        used_b.add(match[0])
        stats['agreed'] += 1
        kept.append(dict(title=a['title'] if len(a['title']) >= len(match[1]['title']) else match[1]['title'],
                         price=a['price'], old=a['old'] or match[1]['old'], page=a['page'],
                         read_a=a['title'], read_b=match[1]['title']))
    stats['only_b'] = len(rows_b) - len(used_b)

    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')
    out = dict(chain=args.chain, source_url=args.source_url, catalog=args.catalog,
               read_at=now, method='pdf-text', read_by='two independent PDF text readers (PyMuPDF spans, poppler -bbox-layout)',
               stats=stats, count=len(kept),
               items=[dict(title=r['title'], price=r['price'], old_price=r['old'], page=r['page'], read_at=now)
                      for r in kept])
    if args.dry:
        print(json.dumps({**stats, 'sample': kept[:12]}, indent=1, ensure_ascii=False))
        return
    path = args.out or f'data/{args.chain}.json'
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(json.dumps({**stats, 'out': path}, indent=1))


if __name__ == '__main__':
    main()
