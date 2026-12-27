#!/usr/bin/env python3
"""Every /assets/<chain>/<name>.jpg a data file names must be a file the build writes.

The build writes a chain's pictures from data/<chain>-images.json: one file per key in
that pack. A data row that points at any other name is a dead link on a built page, and
the visitor gate fails the whole run for it - 27 Dec 2026: 69 onurmarket rows from the
23 Dec read carried pictures named onurmarket-c1-01-001.jpg while the pack held
onurmarket-p01-001.jpg onward, and the run died on 31 dead /assets paths.

    python3 scripts/check-image-refs.py            # every data file and the week's history
    python3 scripts/check-image-refs.py --fix      # drop the image from a row whose file is gone
"""
import argparse
import glob
import json
import os
import re
import sys

ASSET = re.compile(r'^/assets/([^/]+)/([^/]+)\.(?:jpg|jpeg|png|webp)$', re.I)


def packs():
    out = {}
    for path in glob.glob('data/*-images.json'):
        chain = os.path.basename(path)[:-len('-images.json')]
        try:
            data = json.load(open(path, encoding='utf-8'))
        except (ValueError, OSError):
            continue
        images = data.get('images') if isinstance(data, dict) else None
        if isinstance(images, dict):
            out[chain] = set(images.keys())
    return out


def load(path):
    """The parsed file and the list of offer rows inside it."""
    try:
        data = json.load(open(path, encoding='utf-8'))
    except (ValueError, OSError):
        return None, []
    if isinstance(data, list):
        return data, data
    for key in ('items', 'rows', 'offers'):
        if isinstance(data.get(key), list):
            return data, data[key]
    return data, []


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--fix', action='store_true',
                    help='drop the image field from a row whose picture file does not exist')
    ap.add_argument('--data', default='data')
    args = ap.parse_args()

    known = packs()
    files = sorted(glob.glob(os.path.join(args.data, '*.json')))
    files += sorted(glob.glob(os.path.join(args.data, 'history', '*.json')))
    dead, fixed_files = {}, []
    for path in files:
        if path.endswith('-images.json'):
            continue
        data, rows = load(path)
        touched = False
        for row in rows:
            if not isinstance(row, dict):
                continue
            image = row.get('image')
            if not isinstance(image, str):
                continue
            m = ASSET.match(image)
            if not m:
                continue
            chain, name = m.group(1), m.group(2)
            pack = known.get(chain)
            if pack is None or name in pack:
                continue
            dead.setdefault(chain, {}).setdefault(name, []).append(path)
            if args.fix:
                row['image'] = None
                row['image_missing'] = f'{name} is not in data/{chain}-images.json'
                touched = True
        if touched:
            with open(path, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False, indent=1)
            fixed_files.append(path)

    total = sum(len(v) for v in dead.values())
    if not total:
        print(json.dumps({'dead': 0, 'chains': {}}, indent=1))
        return
    report = {chain: {'names': len(names),
                      'sample': sorted(names)[:3],
                      'files': sorted({p for v in names.values() for p in v})}
              for chain, names in dead.items()}
    print(json.dumps({'dead': total, 'chains': report,
                      'fixed_files': fixed_files if args.fix else []},
                     indent=1, ensure_ascii=False))
    if not args.fix:
        raise SystemExit(1)
    # every dead row was just dropped its image; the next run proves the files clean
    print(json.dumps({'fixed': total}, indent=1))


if __name__ == '__main__':
    main()
