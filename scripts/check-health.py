#!/usr/bin/env python3
"""Compare the health surface with what actually happened, and report only disagreements.

The status endpoint and /admin are what the owner, the agents and the person paying for
the site read to decide whether it is healthy. Nothing verified them. On 30 Dec 2026 the
surface said "avon: stale, missed 3" while the freshness gate measured the same chain
fresh, and said "cagri: missed 1, stale false" while its prices were 49 hours old.

Each disagreement leads with what the visitor experiences, because that is the only part
a reader can act on, and then says what the surface claims instead:

    the visitor gets 0 offers for metro; the status says 10

Three comparisons:
  count          the live payload is what a visitor sees
  last read date the committed state is what the deploy was built from
  stale / missed the gate's own arithmetic over the read date is the age a visitor is
                 being served

It never fixes the surface, never fails the job, and prints nothing when everything agrees.
A checker that patches what it checks cannot be trusted to find anything.
"""
import json, os, sys, time
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SURFACE = 'https://aktuel-vitrin-api.ahmedinistanbul.workers.dev/api/ingest-status.json'
PAYLOAD = 'https://oferta.com.tr/data/page.json'
REPORT = os.path.join(ROOT, 'health-check', 'report.md')


def read_json(path, default=None):
    try:
        with open(path) as f:
            return json.load(f)
    except Exception:
        return default


def hours_since(iso, now):
    try:
        return (now - time.mktime(time.strptime(iso[:19], '%Y-%m-%dT%H:%M:%S'))) / 3600
    except Exception:
        return None


def main():
    now = time.time()
    surface = requests.get(SURFACE, timeout=30).json()
    payload = requests.get('%s?cb=%d' % (PAYLOAD, int(now)), timeout=120).json()
    live = {}
    for row in payload:
        live[row.get('store')] = live.get(row.get('store'), 0) + 1
    chains = read_json(os.path.join(ROOT, 'data', 'chains.json'), {}) or {}
    if isinstance(chains, list):
        chains = dict(chains)
    rows = surface.get('freshness') or []
    problems = []
    expected = []
    for f in rows:
        chain = f['chain']
        cfg = chains.get(chain) or {}
        days = cfg.get('days') or []
        cadence = 24 * (7 / len(days)) if days else 168
        limit = 1.5 * cadence
        state = read_json(os.path.join(ROOT, 'data', 'state', '%s.json' % chain), {}) or {}
        paused = cfg.get('paused')
        surface_count = f.get('count')
        live_count = live.get(chain, 0)
        if paused:
            # A paused chain is off the site by decision, so a count that disagrees with
            # the payload is expected: the status still counts the last read, the site
            # publishes nothing. Recorded with its reason instead of reported nightly,
            # because a check that repeats a known-benign line gets muted, and then it is
            # not a check. The reason comes from chains.json, so it stays with the chain.
            expected.append(f'{chain} is paused ({cfg.get("paused_reason") or "no reason given"}); '
                            f'the status still counts {surface_count}, the site publishes {live_count}')
        elif isinstance(surface_count, int) and surface_count != live_count:
            problems.append(f'the visitor gets {live_count} offers for {chain}; the status says {surface_count}')
        surface_read = (f.get('last_read_at') or '')[:19]
        state_read = (state.get('last_read_at') or state.get('last_ok_at') or '')[:19]
        if surface_read and state_read and surface_read != state_read:
            s_age = hours_since(state_read, now)
            f_age = hours_since(surface_read, now)
            served = s_age if (s_age or 0) >= (f_age or 0) else f_age
            problems.append(
                f'the visitor is served a {served:.1f}h-old price list for {chain}; the status dates that read '
                f'{surface_read} ({f_age:.1f}h) while the committed state dates it {state_read} ({s_age:.1f}h)')
        age = hours_since(state_read or surface_read, now)
        if age is not None and cfg.get('paused') is None and cfg.get('enabled') is not False:
            overdue = age > limit
            surface_stale = bool(f.get('stale'))
            if overdue and not surface_stale:
                problems.append(
                    f'the visitor is served a {age:.1f}h-old price list for {chain}; the status says not stale '
                    f'(limit {limit:.0f}h on a {cadence:.0f}h schedule)')
            if surface_stale and not overdue:
                problems.append(
                    f'the visitor is served current prices for {chain} ({age:.1f}h, inside its {limit:.0f}h limit); '
                    f'the status calls it stale')
    os.makedirs(os.path.dirname(REPORT), exist_ok=True)
    stamp = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    history = []
    try:
        with open(REPORT) as f:
            text = f.read()
        if '## History' in text:
            history = [l for l in text.split('## History', 1)[1].strip().splitlines() if l.strip()]
    except FileNotFoundError:
        pass
    line = '- %s: %s' % (stamp, ('%d disagreement(s)' % len(problems)) if problems else 'agrees')
    history = ([line] + history)[:20]
    with open(REPORT, 'w') as f:
        f.write('# Health surface check\n\n')
        f.write('Compares the status endpoint with the live payload, the committed state and the gate. '
                'Prints only disagreements, and each one leads with what a visitor experiences.\n\n')
        f.write('## Last run\n\n%s - %d chains checked\n\n' % (stamp, len(rows)))
        if problems:
            f.write('\n'.join('- ' + p for p in problems) + '\n\n')
        else:
            f.write('Everything agrees.\n\n')
        if expected:
            f.write('## Expected, not reported as a disagreement\n\n')
            f.write('\n'.join('- ' + e for e in expected) + '\n\n')
        f.write('## History\n\n' + '\n'.join(history) + '\n')
    if not problems:
        print('%d chains checked, surface and reality agree' % len(rows))
        return 0
    print('%d chains checked, %d disagreement(s):' % (len(rows), len(problems)))
    for p in problems:
        print(' -', p)
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as e:
        print('health check could not complete: %s' % e)
        sys.exit(0)
