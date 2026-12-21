#!/usr/bin/env python3
"""Read a catalogue PDF whose text layer is in reading order: name, then price.

Hakmar Express exports its flyer from a design file with the type still live, and
the exported text comes out in the order a reader would read a card: the product
name over one or two lines, then the price, then the crossed-out old price. There
is no grid of price boxes to measure, so the geometry the Kim Market reader uses
(columns, the card above) does not apply - the sequence itself is the layout.

Two independent readers read the same file:

  * reader A is PyMuPDF's own text extraction, line by line;
  * reader B is poppler's pdftotext in its raw reading order, line by line.

They are different implementations, so an artefact in one does not survive into
the other. A row is kept only when both readers produce the same price and a name
that agrees word for word closely enough to be the same product; everything else
is dropped and counted, never repaired from the other read.

    python3 scripts/read/pdf_line_catalog.py --chain hakmarexpress --pdf x.pdf
"""
import argparse
import json
import re
import subprocess
import tempfile
import unicodedata
from datetime import datetime, timezone

import pymupdf

PRICE = re.compile(r'^(\d{1,4})[.,](\d{2})$')
DISCOUNT = re.compile(r'^%?\s?\d{1,2}$')
NOISE = {'ADET', 'TL', '₺', '%'}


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


def clean(line):
    s = line.replace('\u00a0', ' ')
    s = re.sub(r'[₺$]', '', s)
    # A discount mark sometimes lands on the same line as the old price ("279,00 %"),
    # which is layout noise, not part of the amount.
    s = re.sub(r'^[%\s]+|[%\s]+$', '', s)
    return s.strip()


def amount(line):
    t = clean(line).replace(' ', '')
    m = PRICE.match(t)
    return float(f'{m.group(1)}.{m.group(2)}') if m else None


def is_name_line(line):
    s = clean(line)
    if len(s) < 4:
        return False
    if s.upper() in NOISE or DISCOUNT.match(s):
        return False
    # A name carries letters; a stray price, a percentage or a spec bullet does not.
    return sum(ch.isalpha() for ch in s) >= 3


def rows_from_lines(lines, page_no, allow_single=False):
    """Every card on the page, whichever way its two prices are laid out.

    Two layouts live in this chain's flyers, and they are told apart by one thing:
    whether the two prices are adjacent.

      * "name, current price, old price" - the two prices sit on consecutive lines,
        and the name is above them;
      * "old price, %, discount, current price, name" - a discount mark and a small
        number sit between the two prices, and the name is below them.

    A price line followed directly by another price line is the first layout; a
    price line followed by noise and then a price within three lines is the second.
    The amount published is always the smaller of the two - the crossed-out price
    is never the price a customer pays - and the name is taken from the side the
    layout puts it on.
    """
    def name_run(start, step, limit=3):
        parts, j, taken = [], start, 0
        while 0 <= j < len(lines) and taken < limit and is_name_line(lines[j]):
            parts.append(clean(lines[j]))
            j += step
            taken += 1
        if step < 0:
            parts.reverse()
        return ' '.join(parts)

    def noise(line):
        s = clean(line)
        return s == '' or s in NOISE or s.startswith('%') or DISCOUNT.match(s)

    rows = []
    used = set()
    for i, line in enumerate(lines):
        if i in used:
            continue
        first = amount(line)
        if first is None:
            continue
        # Layout one: the next line is the old price.
        second = amount(lines[i + 1]) if i + 1 < len(lines) else None
        if second is not None:
            name = name_run(i - 1, -1)
            if name:
                rows.append(dict(title=name, price=min(first, second),
                                 old=max(first, second), page=page_no))
                used.add(i + 1)
            continue
        # Layout two: noise, then the current price, then the name below it.
        j = i + 1
        while j < len(lines) and j <= i + 3 and noise(lines[j]):
            j += 1
        if j <= i + 3 and j < len(lines):
            second = amount(lines[j])
            if second is not None:
                name = name_run(j + 1, +1)
                if name:
                    rows.append(dict(title=name, price=min(first, second),
                                     old=max(first, second), page=page_no))
                    used.add(j)
                continue
        # Layout three: one price, no crossed-out price, name below it. It is only
        # tried on a page where the other two layouts found nothing, because a stray
        # price on a page that does have pairs would otherwise become a fake row.
        if not allow_single:
            continue
        # The export
        # repeats each name line, so consecutive duplicates are collapsed and the
        # row is kept only when what is left reads like a product name.
        k = i + 1
        while k < len(lines) and noise(lines[k]):
            k += 1
        parts, taken = [], 0
        while k < len(lines) and taken < 3 and is_name_line(lines[k]):
            line = clean(lines[k])
            if not parts or parts[-1] != line:
                parts.append(line)
            k += 1
            taken += 1
        name = ' '.join(parts)
        if sum(ch.isalpha() for ch in name) >= 8:
            rows.append(dict(title=name, price=first, old=None, page=page_no))
    return rows


def read_rows(pages, allow_single=False):
    rows = []
    for i, lines in enumerate(pages, 1):
        rows += rows_from_lines(lines, i, allow_single=allow_single)
    return rows


def read_a(pdf):
    doc = pymupdf.open(pdf)
    out = []
    for i in range(len(doc)):
        out.append(doc[i].get_text('text').splitlines())
    return out


def read_b(pdf):
    with tempfile.TemporaryDirectory() as td:
        txt = td + '/out.txt'
        subprocess.run(['pdftotext', '-raw', pdf, txt], check=True)
        pages = open(txt, encoding='utf-8', errors='replace').read().split('\f')
    return [p.splitlines() for p in pages if p.strip()]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--chain', required=True)
    ap.add_argument('--pdf', required=True)
    ap.add_argument('--source-url', default='')
    ap.add_argument('--catalog', default='')
    ap.add_argument('--out', default=None)
    ap.add_argument('--dry', action='store_true')
    args = ap.parse_args()

    pages_a, pages_b = read_a(args.pdf), read_b(args.pdf)
    rows_a, rows_b = read_rows(pages_a), read_rows(pages_b)
    if not rows_a and not rows_b:
        # No crossed-out price anywhere in this file: read it as single-price cards.
        rows_a, rows_b = read_rows(pages_a, True), read_rows(pages_b, True)

    stats = dict(pages=len(pages_a), read_a=len(rows_a), read_b=len(rows_b),
                 agreed=0, only_a=0, only_b=0)
    kept, used = [], set()
    for a in rows_a:
        hit = None
        for j, b in enumerate(rows_b):
            if j in used:
                continue
            if abs(a['price'] - b['price']) < 0.001 and similar(a['title'], b['title']) >= 0.6:
                hit = (j, b)
                break
        if not hit:
            stats['only_a'] += 1
            continue
        used.add(hit[0])
        stats['agreed'] += 1
        kept.append(dict(title=a['title'] if len(a['title']) >= len(hit[1]['title']) else hit[1]['title'],
                         price=a['price'], old=a['old'], page=a['page'],
                         read_a=a['title'], read_b=hit[1]['title']))
    stats['only_b'] = len(rows_b) - len(used)

    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')
    stats['offers_read'] = max(len(rows_a), len(rows_b))
    stats['published'] = len(kept)
    stats['dropped_unreadable'] = stats['offers_read'] - len(kept)
    out = dict(chain=args.chain, source_url=args.source_url, catalog=args.catalog,
               read_at=now, read_by='PDF text layer, two independent readers (PyMuPDF, pdftotext)',
               method='pdf-text', partial=stats['dropped_unreadable'] > 0, stats=stats,
               count=len(kept),
               items=[dict(title=r['title'], price=r['price'], old_price=r['old'],
                           page=r['page'], read_at=now) for r in kept])
    if args.dry:
        print(json.dumps({**stats, 'rows': kept[:12]}, indent=1, ensure_ascii=False))
        return
    if not kept:
        print(json.dumps({**stats, 'written': False,
                          'why': 'no rows survived the two-reader guard; last good file left in place'},
                         indent=1, ensure_ascii=False))
        raise SystemExit(3)
    path = args.out or f'data/{args.chain}.json'
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(json.dumps({**stats, 'out': path}, indent=1, ensure_ascii=False))


if __name__ == '__main__':
    main()
