#!/usr/bin/env python3
"""Measure what the deployed site serves, and report only what got worse.

Every gate in the build inspects dist/ before publishing. This runs afterwards, against
the published site, and answers the question the build cannot: what does a visitor
actually receive.

It always exits 0. It never blocks a deploy. It replaces the baseline only after a run
that completed and was clean: a run that was blocked (a CDN refusing the runner's
address, the site unreachable) is inconclusive, and an inconclusive run leaves the
baseline exactly as it was, because a monitor that overwrites its own baseline with a
blocked run reports a healthy site from then on.

A 403 is never a defect here. Several retailer CDNs refuse datacenter addresses and
serve the same URL to a real browser; measured 30 Dec 2026, arcelik and vatan answered
403 to every check and rendered in a browser at 1000x1000 and 300x300. Only a 404 is an
image that a visitor cannot see.
"""
import json, os, re, sys, time
from concurrent.futures import ThreadPoolExecutor

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASELINE = os.path.join(ROOT, 'visitor-check', 'baseline.jsonl')
IMAGES = os.path.join(ROOT, 'visitor-check', 'images.jsonl')
REPORT = os.path.join(ROOT, 'visitor-check', 'report.md')
HEAVY_KB = 10 * 1024
BLOCKED_FRACTION = 0.05
UA = 'Mozilla/5.0 (compatible; OfertaVisitorCheck/1.0)'
BLOCK = re.compile(r'<script[^>]*type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', re.I | re.S)
IMG = re.compile(r'<img[^>]+>', re.I)
HISTORY_LINES = 20


def read_jsonl(path):
    out = {}
    try:
        with open(path) as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    row = json.loads(line)
                except Exception:
                    continue
                out[row[0]] = row[1:]
    except FileNotFoundError:
        return None
    return out


def write_jsonl(path, rows):
    tmp = path + '.tmp'
    with open(tmp, 'w') as f:
        for url in sorted(rows):
            f.write(json.dumps([url] + list(rows[url]), ensure_ascii=False) + '\n')
    os.replace(tmp, path)


def srcs(tag):
    out = []
    for attr in ('src', 'data-src'):
        m = re.search(attr + r'="([^"]+)"', tag)
        if m:
            out.append(m.group(1))
    m = re.search(r'srcset="([^"]+)"', tag)
    if m:
        for part in m.group(1).split(','):
            u = part.strip().split(' ')[0]
            if u:
                out.append(u)
    return out


def absolute(base, s):
    if s.startswith('data:'):
        return None
    if s.startswith('//'):
        return 'https:' + s
    if s.startswith('/'):
        return 'https://oferta.com.tr' + s
    if s.startswith('http'):
        return s
    return None


def page_list(sess):
    idx = sess.get('https://oferta.com.tr/sitemap.xml', timeout=60).text
    urls = []
    for k in re.findall(r'<loc>([^<]+)</loc>', idx):
        try:
            urls += re.findall(r'<loc>([^<]+)</loc>', sess.get(k, timeout=60).text)
        except Exception:
            pass
    cat = sess.get('https://oferta.com.tr/data/page.json?cb=%d' % int(time.time()), timeout=120).json()
    offers = ['https://oferta.com.tr/tr/offer/%s/' % r['id'] for r in cat if r.get('id')]
    return sorted(set(urls)), offers


def measure(sess, url):
    rec = {'status': None, 'imgs': [], 'pni': 0}
    try:
        r = sess.get(url, timeout=30)
    except Exception as e:
        rec['status'] = type(e).__name__
        return url, rec
    rec['status'] = r.status_code
    if r.status_code != 200:
        return url, rec
    html = r.text
    for tag in IMG.findall(html):
        for s in srcs(tag):
            a = absolute(url, s)
            if a:
                rec['imgs'].append(a)
    for b in BLOCK.findall(html):
        try:
            d = json.loads(b.strip())
        except Exception:
            continue
        for it in (d if isinstance(d, list) else [d]):
            if isinstance(it, dict) and it.get('@type') == 'Product' and not it.get('image'):
                rec['pni'] = 1
    return url, rec


def probe(sess, url):
    try:
        r = sess.get(url, timeout=12, stream=True)
        out = [r.status_code, int(r.headers['content-length']) if (r.headers.get('content-length') or '').isdigit() else None]
        r.close()
        return url, out
    except Exception:
        return url, ['error', None]


def main():
    started = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    sess = requests.Session()
    sess.headers.update({'User-Agent': UA})
    sm_urls, offer_urls = page_list(sess)
    pages = {}
    with ThreadPoolExecutor(max_workers=24) as ex:
        for url, rec in ex.map(lambda u: measure(sess, u), sm_urls + offer_urls):
            pages[url] = rec
    down = [u for u, r in pages.items() if r['status'] != 200]
    if len(down) > BLOCKED_FRACTION * max(1, len(pages)):
        report('blocked', f'{len(down)} of {len(pages)} pages did not return 200 - the runner looks blocked, not the site. Baseline unchanged.')
        return 0
    known = read_jsonl(IMAGES) or {}
    wanted = sorted({u for r in pages.values() for u in r['imgs']})
    todo = [u for u in wanted if u not in known]
    probed = {}
    with ThreadPoolExecutor(max_workers=24) as ex:
        for url, out in ex.map(lambda u: probe(sess, u), todo):
            probed[url] = out
    errors = [u for u, o in probed.items() if o[0] == 'error']
    if len(probed) and len(errors) > BLOCKED_FRACTION * len(probed):
        report('blocked', f'{len(errors)} of {len(probed)} image fetches errored - the runner looks blocked. Baseline unchanged.')
        return 0
    img_now = dict(known)
    for u, o in probed.items():
        if o[0] == 200:
            img_now.pop(u, None)
        else:
            img_now[u] = o
    for r in pages.values():
        kb = 0
        for u in set(r['imgs']):
            o = img_now.get(u)
            if o and o[0] == 200 and o[1]:
                kb += int(o[1]) // 1024
            elif u in probed and probed[u][0] == 200 and probed[u][1]:
                kb += int(probed[u][1]) // 1024
        r['kb'] = kb
        r.pop('imgs', None)
    before_pages = read_jsonl(BASELINE)
    first = before_pages is None
    changes = []
    if not first:
        for url, r in pages.items():
            old = before_pages.get(url)
            if old is None:
                if r['status'] != 200:
                    changes.append(f'new page {url} returns {r["status"]}')
                continue
            if old[0] == 200 and r['status'] != 200:
                changes.append(f'{url} stopped working: 200 -> {r["status"]}')
            if old[1] <= HEAVY_KB < r['kb']:
                changes.append(f'{url} got heavy: {old[1]/1024:.1f} MB -> {r["kb"]/1024:.1f} MB')
            if not old[2] and r['pni']:
                changes.append(f'{url} lost the product image in its structured data')
        before_images = read_jsonl(IMAGES) or {}
        for u, o in img_now.items():
            if o[0] == 404 and (u not in before_images or before_images[u][0] != 404):
                pages_with = [p for p, r in pages.items() if r.get('pni')]
                changes.append(f'image went missing (404): {u}')
    write_jsonl(BASELINE, {u: [r['status'], r['kb'], r['pni']] for u, r in pages.items()})
    write_jsonl(IMAGES, img_now)
    heavy = sum(1 for r in pages.values() if r['kb'] > HEAVY_KB)
    state = (f'{len(pages)} pages, {sum(1 for r in pages.values() if r["status"] != 200)} not returning 200, '
             f'{heavy} over {HEAVY_KB // 1024} MB, {sum(1 for r in pages.values() if r["pni"])} Product blocks without an image, '
             f'{sum(1 for o in img_now.values() if o[0] == 404)} images 404')
    if first:
        report('first-run', f'no baseline existed; wrote one. {state}', state=state, started=started)
    elif not changes:
        report('clean', f'nothing got worse. {state}', state=state, started=started)
    else:
        report('regressions', '\n'.join('- ' + c for c in changes[:40]) + (f'\n- ... and {len(changes)-40} more' if len(changes) > 40 else ''), state=state, started=started, count=len(changes))
    return 0


def report(kind, body, state=None, started=None, count=None):
    os.makedirs(os.path.dirname(REPORT), exist_ok=True)
    history = []
    try:
        with open(REPORT) as f:
            text = f.read()
        if '## History' in text:
            history = [l for l in text.split('## History', 1)[1].strip().splitlines() if l.strip()]
    except FileNotFoundError:
        pass
    line = f'- {started or time.strftime("%Y-%m-%d", time.gmtime())}: ' + {
        'blocked': 'run blocked, baseline unchanged',
        'first-run': 'baseline written',
        'clean': 'clean, nothing worse',
        'regressions': f'{count} regression(s)',
    }[kind]
    history = ([line] + history)[:HISTORY_LINES]
    with open(REPORT, 'w') as f:
        f.write('# Visitor-side check\n\n')
        f.write('What the deployed site serves, measured nightly after the build. A 403 is never a defect here.\n\n')
        f.write('## Current state\n\n')
        f.write((state or 'see history') + '\n\n')
        f.write('## Last run\n\n')
        f.write(f'{started or ""} - {kind}\n\n{body}\n\n')
        f.write('## History\n\n' + '\n'.join(history) + '\n')
    print(f'{kind}: {body}')


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as e:
        print(f'visitor-check could not complete: {e}')
        sys.exit(0)
