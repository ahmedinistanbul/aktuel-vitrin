"""Write a chain's pictures file without orphaning the ones already referenced.

The build writes /assets/<chain>/ from data/<chain>-images.json: one file per key. A
reader that replaces that file with its own read drops every name the previous read
wrote, and data/offers.json keeps pointing at them until the next build. On 30 Dec that
is exactly what happened: hakmar's read fell from 208 rows to 104 because two flyers
ended, the pictures file went from 167 names to 81, and 86 references in the committed
catalogue pointed at pictures that no longer existed. Both gates caught it - "Picture
references" in the pipeline and "Every named picture exists" in ci - and two pipeline runs
died before they could publish the read that was right.

So a reader adds to the file. The name stays resolvable until the build that drops the
row; pruning belongs to the pipeline, which can see the catalogue it is publishing into.
"""
import json
import os


def merge_write(path, chain, images):
    """Write {chain, images} at `path`, keeping any name already there."""
    prev = {}
    try:
        with open(path, encoding='utf-8') as f:
            prev = (json.load(f) or {}).get('images') or {}
    except Exception:
        prev = {}
    merged = dict(prev)
    merged.update(images or {})
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(dict(chain=chain, images=merged), f)
    return len(prev), len(merged)


def read_images(path):
    """The pictures file as a dict of name -> entry, or {} when there is none."""
    try:
        with open(path, encoding='utf-8') as f:
            return (json.load(f) or {}).get('images') or {}
    except Exception:
        return {}
