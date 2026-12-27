#!/usr/bin/env python3
"""Vestel: read every product's price from the manufacturer's own product pages.

Vestel's listing pages are navigation hubs: the category pages that carry a grid
carry the prices too, but the catalogue is smaller and steadier than the category
tree, so the product sitemap is the reference for what exists - 819 products on
27 Dec 2026 - and each product page states its own price in the JSON-LD @graph
node of type Product (offers.price, priceCurrency TRY). That node is the price the
page itself publishes, so nothing here is inferred from a card's layout.

The pages answer a plain HTTP request, so no browser is involved.

    python3 scripts/read/vestel.py --dry --limit 20
    python3 scripts/read/vestel.py                 # every product, writes data/vestel.json
"""
import argparse
import json
import re
import sys
import threading
import time
import gzip
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

SITEMAP = 'https://statics.vestel.com.tr/vstlsitemap/product.xml'
UA = ('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) '
      'Chrome/120 Safari/537.36')
LD = re.compile(r'<script[^>]*application/ld\+json[^>]*>([\s\S]*?)</script>', re.I)


def fetch(url, timeout=45):
    # The pages are ~700 KB uncompressed and ~90 KB gzipped, and the reader only needs
    # the JSON-LD block, so asking for gzip is what makes 819 pages affordable.
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept-Language': 'tr-TR,tr',
                                               'Accept-Encoding': 'gzip'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read()
        if r.headers.get('Content-Encoding') == 'gzip':
            raw = gzip.decompress(raw)
    return raw.decode('utf-8', 'replace')


def product_urls():
    xml = fetch(SITEMAP)
    return [u for u in re.findall(r'<loc>([^<]+)</loc>', xml) if re.search(r'-p-\d+', u)]


def product_node(html):
    """The Product node the page publishes, with the offer that carries its price."""
    for m in LD.finditer(html):
        try:
            data = json.loads(m.group(1))
        except ValueError:
            continue
        graph = data.get('@graph') if isinstance(data, dict) else None
        nodes = graph if isinstance(graph, list) else (data if isinstance(data, list) else [data])
        for node in nodes:
            if isinstance(node, dict) and node.get('@type') == 'Product':
                return node
    return None


def offer_of(node):
    offers = node.get('offers') if isinstance(node, dict) else None
    if isinstance(offers, list):
        offers = offers[0] if offers else None
    return offers if isinstance(offers, dict) else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='data/vestel.json')
    ap.add_argument('--limit', type=int, default=0, help='read only the first N products')
    ap.add_argument('--offset', type=int, default=0)
    ap.add_argument('--pause', type=float, default=0.2, help='seconds between requests in a worker')
    ap.add_argument('--threads', type=int, default=4,
                    help='parallel requests; the site answers slowly and 819 pages is otherwise 30 minutes')
    ap.add_argument('--dry', action='store_true')
    args = ap.parse_args()

    try:
        urls = product_urls()
    except (urllib.error.URLError, OSError) as e:
        print(json.dumps({'chain': 'vestel', 'written': False,
                          'why': f'the product sitemap did not answer: {e}'}, indent=1))
        raise SystemExit(3)
    if not urls:
        print(json.dumps({'chain': 'vestel', 'written': False,
                          'why': 'the product sitemap listed no product URLs'}, indent=1))
        raise SystemExit(3)

    window = urls[args.offset:]
    if args.limit:
        window = window[:args.limit]

    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')
    items, failed = [], []
    blocked = False
    lock = threading.Lock()

    def one(url):
        nonlocal blocked
        time.sleep(args.pause)
        with lock:
            if blocked:
                return
        try:
            node = product_node(fetch(url))
        except urllib.error.HTTPError as e:
            with lock:
                failed.append({'url': url, 'why': f'HTTP {e.code}'})
                if e.code in (403, 429):
                    blocked = True
            return
        except (urllib.error.URLError, OSError) as e:
            with lock:
                failed.append({'url': url, 'why': str(e)[:80]})
            return
        offer = offer_of(node) if node else None
        price = offer.get('price') if offer else None
        try:
            price = float(price) if price is not None else None
        except (TypeError, ValueError):
            price = None
        if not node or not price:
            with lock:
                failed.append({'url': url, 'why': 'no Product price in the page'})
            return
        row = {'title': node.get('name') or '', 'price': round(price, 2),
               'currency': offer.get('priceCurrency') or 'TRY', 'url': url, 'read_at': now}
        with lock:
            items.append(row)

    with ThreadPoolExecutor(max_workers=max(1, args.threads)) as pool:
        list(pool.map(one, window))
    no_price = sum(1 for f in failed if f['why'] == 'no Product price in the page')

    stats = dict(products_in_sitemap=len(urls), attempted=len(window),
                 published=len(items), no_price=no_price,
                 failed=len(failed), stopped_early=blocked)
    if args.dry:
        print(json.dumps({**stats, 'rows': items[:12]}, indent=1, ensure_ascii=False))
        return
    if not items:
        print(json.dumps({**stats, 'written': False,
                          'why': 'no product page carried a price; the last good file stands'},
                         indent=1, ensure_ascii=False))
        raise SystemExit(3)
    doc = dict(chain='vestel',
               source_url='https://www.vestel.com.tr/',
               catalog='Vestel ürün kataloğu (product sitemap)',
               read_at=now,
               read_by='product sitemap + each product page JSON-LD offers.price (plain HTTP, no browser)',
               method='http',
               count=len(items),
               partial=len(items) < len(urls),
               stats=stats,
               failed=failed[:50],
               items=items)
    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    print(json.dumps(stats, indent=1, ensure_ascii=False))


if __name__ == '__main__':
    main()
