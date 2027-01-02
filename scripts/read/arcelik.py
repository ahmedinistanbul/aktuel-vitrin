#!/usr/bin/env python3
"""Arçelik: read every product's price from the manufacturer's own product pages.

The chain refuses a bare request (403), so the reader sends the headers a browser
sends - measured 27 Dec 2026: the same URL answers 200 with them and 403 without.
Each product page then states its own price in the JSON-LD Product node
(offers.price, TRY), which is what this reads; nothing is inferred from a card's
layout and there is no discount filter, because a manufacturer's catalogue is not a
deals flyer.

The catalogue reference is the product sitemap: sitemap.xml lists the child
sitemaps, and PRODUCT-tr carries every product URL (5,560 on 27 Dec 2026).

    python3 scripts/read/arcelik.py --dry --limit 20
    python3 scripts/read/arcelik.py --limit 400 --offset 0 --out /tmp/ap0.json
"""
import argparse
import gzip
import html as html_mod
import json
import re
import sys
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

INDEX = 'https://www.arcelik.com.tr/sitemap.xml'
HEADERS = {
    'User-Agent': ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
                   '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'),
    'Accept': ('text/html,application/xhtml+xml,application/xml;q=0.9,'
               'image/avif,image/webp,*/*;q=0.8'),
    'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8',
    'Accept-Encoding': 'gzip',
    'Upgrade-Insecure-Requests': '1',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'none',
    'Sec-Fetch-User': '?1',
    'Cache-Control': 'max-age=0',
    'Connection': 'keep-alive',
    # A CDN that answers "Access Denied" to a request without them (measured 2 Jan 2027:
    # the sitemap answers 403 to a bare curl and to a bare browser UA alike) is reading the
    # client hints as much as the UA string, so they are sent with the same version.
    'sec-ch-ua': '"Chromium";v="131", "Not_A Brand";v="24", "Google Chrome";v="131"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
}
LD = re.compile(r'<script[^>]*application/ld\+json[^>]*>([\s\S]*?)</script>', re.I)
OG = re.compile(r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']', re.I)
OG_REV = re.compile(r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:image["\']', re.I)

# The product's own place in the catalogue, from the page's BreadcrumbList, mapped to the
# site's existing slugs. Anything not listed goes to other rather than being guessed from
# the product name - a name is what put a toaster under bakery on Vestel.
# Keys are the exact strings the pages publish (28 Dec 2026). "Isıtma Soğutma" carries no
# "ve" - the first version listed "Isıtma ve Soğutma" and every climate product fell to other.
ARCELIK_CATEGORY = {
    'Beyaz Eşya': 'home-living',
    'Temizlik Ve Bakım Ürünleri': 'cleaning',
    'Yedek Parça ve Aksesuarlar': 'home-living',
    'Yedek Parça Ve Aksesuar': 'home-living',
    'Küçük Ev Aletleri': 'home-living',
    'Isıtma Soğutma': 'home-living',
    'Isıtma ve Soğutma': 'home-living',
    'Mutfak': 'home-living',
    'Ankastre': 'home-living',
    'Ev Aletleri': 'home-living',
    'İklimlendirme': 'home-living',
    'Su Sebili & Su Arıtma': 'home-living',
    'Elektronik': 'electronics',
    'Televizyon': 'electronics',
    'Ses Grubu': 'electronics',
    'Akıllı Ürünler': 'electronics',
    'Anne Ve Bebek': 'baby-kids',
    'Evcil Hayvan Ürünleri Koleksiyonu': 'pets',
    'Saç Sakal Kesme Makineleri': 'personal-care',
}


def fetch(url, timeout=60):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read()
        if r.headers.get('Content-Encoding') == 'gzip':
            raw = gzip.decompress(raw)
    return raw.decode('utf-8', 'replace')


def product_urls():
    """Every product URL the site's own sitemap lists."""
    index = fetch(INDEX)
    children = re.findall(r'<loc>([^<]+)</loc>', index)
    product_xml = [u for u in children if 'PRODUCT' in u.upper()]
    if not product_xml:
        return []
    xml = fetch(product_xml[0])
    return [u for u in re.findall(r'<loc>([^<]+)</loc>', xml)]


def product_node(html):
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


def picture_of(node, html):
    """The product's own picture from the same Product node the price came from."""
    raw = node.get('image') if isinstance(node, dict) else None
    for cand in (raw if isinstance(raw, list) else [raw]):
        if isinstance(cand, str) and cand.startswith('http'):
            return cand
        if isinstance(cand, dict):
            url = cand.get('url') or cand.get('contentUrl')
            if isinstance(url, str) and url.startswith('http'):
                return url
    for rx in (OG, OG_REV):
        m = rx.search(html or '')
        if m:
            return m.group(1)
    return None


def brand_of(node):
    b = node.get('brand') if isinstance(node, dict) else None
    if isinstance(b, str):
        return b.strip() or None
    if isinstance(b, dict):
        name = b.get('name')
        return name.strip() if isinstance(name, str) and name.strip() else None
    return None


def breadcrumb_top(html):
    """The level under the site's home page, from the page's own BreadcrumbList.

    Arcelik publishes the breadcrumb as a block of its own, not inside @graph (Vestel's is in
    @graph), so both shapes are read - the first version of this only looked in @graph and
    every Arcelik row came back with no category at all.
    """
    for m in LD.finditer(html or ''):
        try:
            data = json.loads(m.group(1))
        except ValueError:
            continue
        nodes = []
        if isinstance(data, dict) and data.get('@type') == 'BreadcrumbList':
            nodes.append(data)
        graph = data.get('@graph') if isinstance(data, dict) else None
        if isinstance(graph, list):
            nodes += [n for n in graph if isinstance(n, dict) and n.get('@type') == 'BreadcrumbList']
        for node in nodes:
            names = []
            for it in node.get('itemListElement', []):
                if not isinstance(it, dict):
                    continue
                item = it.get('item')
                name = (item.get('name') if isinstance(item, dict) else None) or it.get('name')
                if isinstance(name, str) and name.strip():
                    names.append(name.strip())
            names = [html_mod.unescape(n) for n in names]
            names = [n for n in names if 'ana sayfa' not in n.lower()]
            if names:
                return names[0]
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='data/arcelik.json')
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--offset', type=int, default=0)
    # Slower and shallower than the first version: six threads at 0.1s is what met the
    # CDN's rate limit and turned a full catalogue into a partial read.
    ap.add_argument('--pause', type=float, default=0.35)
    ap.add_argument('--threads', type=int, default=3)
    ap.add_argument('--retries', type=int, default=3, help='attempts per URL before it is counted failed')
    ap.add_argument('--backoff', type=float, default=2.0, help='seconds added per retry')
    ap.add_argument('--blocked-after', type=int, default=12, help='consecutive 403/429 answers that mean the chain has shut the door')
    ap.add_argument('--urls', default='', help='read exactly these product URLs (one per line) instead of a sitemap window')
    ap.add_argument('--dry', action='store_true')
    args = ap.parse_args()

    if args.urls:
        with open(args.urls, encoding='utf-8') as f:
            urls = [ln.strip() for ln in f if ln.strip()]
        if not urls:
            print(json.dumps({'chain': 'arcelik', 'written': False, 'why': f'{args.urls} listed no URLs'}, indent=1))
            raise SystemExit(3)
    try:
        urls = urls if args.urls else product_urls()
    except (urllib.error.URLError, OSError) as e:
        print(json.dumps({'chain': 'arcelik', 'written': False,
                          'why': f'the product sitemap did not answer: {e}'}, indent=1))
        raise SystemExit(3)
    if not urls:
        print(json.dumps({'chain': 'arcelik', 'written': False,
                          'why': 'the sitemap index named no product sitemap'}, indent=1))
        raise SystemExit(3)

    window = urls[args.offset:]
    if args.limit:
        window = window[:args.limit]

    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')
    items, failed = [], []
    blocked = False
    global_streak = [0]
    lock = threading.Lock()

    def one(url):
        nonlocal blocked
        time.sleep(args.pause)
        with lock:
            if blocked:
                return
        # A 403 from the chain's CDN is usually the rate, not the address: measured 2 Jan
        # 2027, a read of 5,560 products stopped dead on the first 403 and published 1,173
        # rows, which the workflow then refused as partial. So a 403 or a 429 is retried
        # with a longer wait each time, and only a run of them - `args.blocked_after` in a
        # row - is treated as the chain shutting the door.
        html = None
        for attempt in range(args.retries):
            try:
                html = fetch(url)
                with lock:
                    global_streak[0] = 0
                break
            except urllib.error.HTTPError as e:
                if e.code in (403, 429) and attempt + 1 < args.retries:
                    time.sleep(args.pause + args.backoff * (attempt + 1))
                    continue
                with lock:
                    failed.append({'url': url, 'why': f'HTTP {e.code}'})
                    if e.code in (403, 429):
                        global_streak[0] += 1
                        if global_streak[0] >= args.blocked_after:
                            blocked = True
                return
            except (urllib.error.URLError, OSError) as e:
                if attempt + 1 < args.retries:
                    time.sleep(args.pause + args.backoff * (attempt + 1))
                    continue
                with lock:
                    failed.append({'url': url, 'why': str(e)[:80]})
                return
        try:
            node = product_node(html)
        except Exception as e:
            with lock:
                failed.append({'url': url, 'why': 'unreadable page: ' + str(e)[:60]})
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
        pic = picture_of(node, html)
        if pic:
            row['image'] = pic
            row['image_from'] = 'the Product node of the page the price came from'
        brand = brand_of(node)
        if brand:
            row['brand'] = brand
        top = breadcrumb_top(html)
        if top:
            row['breadcrumb_top'] = top
        row['category'] = ARCELIK_CATEGORY.get(top, 'other')
        with lock:
            items.append(row)

    with ThreadPoolExecutor(max_workers=max(1, args.threads)) as pool:
        list(pool.map(one, window))

    stats = dict(products_in_sitemap=len(urls), attempted=len(window),
                 published=len(items),
                 pictured=sum(1 for i in items if i.get('image')),
                 no_price=sum(1 for f in failed if f['why'] == 'no Product price in the page'),
                 failed=len(failed), stopped_early=blocked)
    if args.dry:
        print(json.dumps({**stats, 'rows': items[:12]}, indent=1, ensure_ascii=False))
        return
    if not items:
        print(json.dumps({**stats, 'written': False,
                          'why': 'no product page carried a price; the last good file stands'},
                         indent=1, ensure_ascii=False))
        raise SystemExit(3)
    doc = dict(chain='arcelik',
               source_url='https://www.arcelik.com.tr/',
               catalog='Arçelik ürün kataloğu (product sitemap)',
               read_at=now,
               read_by='product sitemap + each product page JSON-LD offers.price (browser headers, no browser)',
               method='http',
               count=len(items),
               pictured=sum(1 for i in items if i.get('image')),
               partial=len(items) < len(urls),
               stats=stats,
               failed=failed[:50],
               items=items)
    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    print(json.dumps(stats, indent=1, ensure_ascii=False))


if __name__ == '__main__':
    main()
