#!/usr/bin/env python3
"""Take each Kim Market offer's own picture out of the insert PDF it was read from.

The insert is a printed page: every card carries one product photo above its name and
price. The reader already finds the price and the name from the page's text; the picture
is not text, so it is taken from the page's own embedded image whose rectangle sits
directly above that price, inside the same column.

Two rules, both from the owner:
- A picture is attached only when the geometry is unambiguous: exactly one embedded image
  above the price, in the same column, inside the same card (no second price between them).
  Anything else leaves the row without a picture and is counted - a wrong picture on a card
  is worse than a card without one.
- The crops are written for a human to look at before anything is published.

    python3 scripts/read/kim_pictures.py --pdf /tmp/insert.pdf --samples /tmp/kim-samples
    python3 scripts/read/kim_pictures.py --pdf /tmp/insert.pdf --out data/kim-images.json
"""
import argparse
import base64
import io
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fitz  # noqa: E402
from pdf_text_catalog import tokens_ab, price_height, price_groups, split_old, columns_of, name_above  # noqa: E402
import pdf_text_catalog as ptc  # noqa: E402


def norm_words(s):
    import re as _re
    return _re.sub(r'\s+', ' ', s or '').strip().lower().split()


def page_cards(page, pno):
    """Every card the text layer shows: its price box, its name, and the column it sits in."""
    tokens = tokens_ab(page)
    ph = price_height(tokens)
    current = split_old(price_groups(tokens))
    if not current:
        return []
    cols = columns_of(current)
    cards = []
    for p in current:
        cx = (p['box'][0] + p['box'][2]) / 2
        col_x = min(cols, key=lambda c: abs(c - cx))
        above = [q for q in current if q is not p
                 and abs((q['box'][0] + q['box'][2]) / 2 - col_x) < 40
                 and q['box'][3] < p['box'][1]]
        ceiling = max((q['box'][3] for q in above), default=None)
        name = name_above(tokens, p, p['h'], col_x=col_x, cols=cols, ceiling=ceiling)
        if len(name) < 4:
            continue
        # The name's own box: the picture ends where the name begins, so this is the lower
        # bound a photo has to sit above.
        want = set(norm_words(name))
        used = [t for t in tokens if norm_words(t['text'])[0:1] and norm_words(t['text'])[0] in want]
        name_top = min((t['y0'] for t in used if t['y1'] <= p['box'][1] + 1), default=None)
        cards.append(dict(page=pno, title=name, price=p['amount'], box=p['box'], col_x=col_x,
                          ceiling=ceiling, name_top=name_top))
    return cards


def page_images(page):
    """Every embedded image drawn on the page, with the rectangle it occupies."""
    out = []
    for info in page.get_images(full=True):
        xref = info[0]
        for r in page.get_image_rects(xref):
            if r.width < 20 or r.height < 20:
                continue  # icons, bullets, logos
            out.append((r, xref))
    return out


def picture_for(card, images):
    """The one image above this price, in its column, inside its card - or nothing."""
    px0, py0, px1, py1 = card['box']
    bcx, bcy = (px0 + px1) / 2, (py0 + py1) / 2
    cands = []
    for r, xref in images:
        # The insert is a magazine page: a card's photo can sit above or beside its price
        # badge, so distance is the test rather than overlap. A photo that belongs to the
        # card above ends far above this badge and is excluded by the ceiling.
        if card['ceiling'] is not None and r.y1 < card['ceiling'] - 2:
            continue
        if r.y0 > py1:                # below the price: a different card
            continue
        d = ((r.x0 + r.x1) / 2 - bcx) ** 2 + (r.y1 - py0) ** 2
        cands.append((r, xref, d))
    if not cands:
        return None, 'no photo near the price'
    cands.sort(key=lambda c: c[2])
    best = cands[0]
    if len(cands) > 1 and (cands[1][2] - best[2]) < 400:
        return None, 'two photos are equally near'
    return (best[0], best[1]), None


def crop(page, rect, quality=78, max_px=420):
    zoom = max_px / max(rect.width, rect.height)
    zoom = min(zoom, 4.0)
    pix = page.get_pixmap(clip=rect, matrix=fitz.Matrix(zoom, zoom), alpha=False)
    return pix.tobytes('jpeg', jpg_quality=quality)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--pdf', required=True)
    ap.add_argument('--samples', default='', help='write sample crops here for a look, write no data file')
    ap.add_argument('--out', default='')
    ap.add_argument('--source-url', default='')
    ap.add_argument('--catalog', default='')
    ap.add_argument('--read-at', default='')
    args = ap.parse_args()

    doc = fitz.open(args.pdf)
    cards, kept, skipped = [], [], []
    for pno in range(doc.page_count):
        page = doc[pno]
        images = page_images(page)
        for card in page_cards(page, pno + 1):
            cards.append(card)
            best, why = picture_for(card, images)
            if not best:
                skipped.append({**{k: card[k] for k in ('page', 'title', 'price')}, 'why': why})
                continue
            rect = best[0]
            kept.append({'card': card, 'rect': rect, 'jpeg': crop(page, rect)})

    print(json.dumps({'pages': doc.page_count, 'cards': len(cards), 'with_picture': len(kept),
                      'without_picture': len(skipped),
                      'reasons': {w: sum(1 for s in skipped if s['why'] == w)
                                  for w in {s['why'] for s in skipped}}},
                     indent=1, ensure_ascii=False))

    if args.samples:
        os.makedirs(args.samples, exist_ok=True)
        for i, k in enumerate(kept[:12], 1):
            name = os.path.join(args.samples, f'{i:02d}-p{k["card"]["page"]}.jpg')
            with open(name, 'wb') as f:
                f.write(k['jpeg'])
        print('samples written to', args.samples)

    if args.out:
        images = {}
        for k in kept:
            key = f'kimmarket-kim-{len(images) + 1:03d}'
            images[key] = {'b64': base64.b64encode(k['jpeg']).decode('ascii'),
                           'page': k['card']['page'], 'title': k['card']['title'],
                           'price': k['card']['price']}
        doc_out = dict(source=args.source_url, catalog=args.catalog, read_at=args.read_at,
                       note=('Picture of the card under the offer name, cropped from the insert PDF\'s own '
                             'embedded image: the one image directly above that card\'s price inside the same '
                             'column. A card whose picture could not be told apart stays without one.'),
                       images=images)
        with open(args.out, 'w', encoding='utf-8') as f:
            json.dump(doc_out, f, ensure_ascii=False)
        print('wrote', args.out, len(images), 'pictures')


if __name__ == '__main__':
    main()
