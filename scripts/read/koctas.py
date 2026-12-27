#!/usr/bin/env python3
"""Koçtaş: write data/koctas.json from the browser read, pictures included.

The read itself happens in our own browser: the chain's "Fırsat Ürünleri" page renders
every card twice (96 nodes, 48 products) and the cash price is the one to publish -
never the "Sepette ... TL" basket price and never the installment line.

The pictures are part of the read, not a later repair. This script exists because that
repair kept being undone: a daily read wrote the file without `image`, and the picture
commits that followed were wiped by the next read. So a row's picture is taken from the
card's own <img> at the moment the page is read, and the file carries `image` and
`image_from` on every row that has one. A row whose card shows no picture is written
without an image and counted - never borrowed from another card.

    python3 scripts/read/koctas.py --rows /tmp/koctas_rows.json --read-at 2026-12-27T12:00:00Z
    python3 scripts/read/koctas.py --rows /tmp/koctas_rows.json --dry
"""
import argparse
import json
import os
import sys
from datetime import datetime, timezone

SOURCE = 'https://www.koctas.com.tr/firsat-urunleri'


def price_of(text):
    """The cash price on a card, in lira.

    "699,90 TL" is Turkish money: dot thousands, comma decimals. Anything else is not
    a price this reader will guess at, so it returns None and the row is counted.
    """
    s = str(text or '').replace('TL', '').replace('₺', '').strip()
    if not s:
        return None
    s = s.replace('.', '').replace(',', '.')
    try:
        value = float(s)
    except ValueError:
        return None
    return round(value, 2) if value > 0 else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--rows', required=True, help='the rows the browser read produced')
    ap.add_argument('--out', default='data/koctas.json')
    ap.add_argument('--read-at', default='')
    ap.add_argument('--dry', action='store_true')
    args = ap.parse_args()

    raw = json.load(open(args.rows, encoding='utf-8'))
    rows = raw if isinstance(raw, list) else raw.get('items', [])
    now = args.read_at or datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')

    items, seen, unpriced, no_picture = [], set(), 0, 0
    for r in rows:
        pid = str(r.get('id') or '').strip()
        if not pid or pid in seen:
            continue
        seen.add(pid)
        price = price_of(r.get('price'))
        if not price:
            unpriced += 1
            continue
        old = price_of(r.get('old'))
        image = (r.get('image') or '').strip()
        row = dict(id=pid, title=(r.get('title') or '').strip(), price=price,
                   old_price=old if old and old > price else None,
                   url=(r.get('url') or '').strip(), read_at=now)
        if image:
            row['image'] = image
            row['image_from'] = 'the card\'s own <img> in the listing, read with the price'
        else:
            no_picture += 1
        items.append(row)

    doc = dict(chain='koctas', source_url=SOURCE, catalog='Fırsat Ürünleri',
               read_at=now,
               read_by='cloud browser, first page, cards deduped by data-productid, pictures from each card',
               method='browser', count=len(items),
               pictured=sum(1 for i in items if i.get('image')),
               stats=dict(cards=len(rows), products=len(items), unpriced=unpriced,
                          without_picture=no_picture),
               items=items)

    if args.dry:
        print(json.dumps({k: doc[k] for k in ('count', 'pictured', 'stats')}, indent=1))
        return
    if not items:
        print(json.dumps({'chain': 'koctas', 'written': False,
                          'why': 'no row carried a price; the last good file stands'}, indent=1))
        raise SystemExit(3)
    os.makedirs(os.path.dirname(args.out) or '.', exist_ok=True)
    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    print(json.dumps({'chain': 'koctas', 'count': doc['count'], 'pictured': doc['pictured'],
                      **doc['stats'], 'out': args.out}, indent=1))


if __name__ == '__main__':
    main()
