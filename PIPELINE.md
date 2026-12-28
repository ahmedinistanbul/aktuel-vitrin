# Pipeline definition of done

One command: `npm run pipeline`. One schedule drives it. A failing step stops the
run before the next step, so a broken parse never reaches the live site and the
last good deploy stays up.

Each line: what the step does, what it checks before the run moves on, what
happens when the check fails. The status column is the honest state of the code
today, not the intention.

| # | Step | What it does | Check before moving on | On failure | Status |
|---|------|--------------|------------------------|------------|--------|
| 1 | Due-day detection | Reads `data/chains.json` for each chain's publication days and its last successful catalogue | Chain is due today, or its last published catalogue is older than its cadence (catch-up) | Chain is skipped, not failed; a missed day stays overdue in the panel | Partial: day math uses UTC, not Europe/Istanbul |
| 2 | Fetch | Calls the chain module's `fetchCatalogue()` | Two attempts, then give up | Chain marked failed, no data written, other chains continue | Partial: retries yes, per-fetch timeout no |
| 3 | Parse | Per-chain module turns HTML/PDF into offers | At least one product with a title and a price | Chain failed, previous snapshot untouched | Done |
| 4 | Completeness | Should confirm every expected tab and listing page was reached (BİM waves, Şok pages) | Expected count reached, no page silently empty | Should fail the chain | Missing |
| 5 | Field and price sanity | `validate()` in `scripts/ingest/lib.mjs` | ≥20 products, no duplicate/missing ids, names ≥3 chars, price in range, old price never below new | Chain failed | Done |
| 6 | Count comparison | Compares the new count with the last good count | Drop over 40% blocks the run | Chain failed | Partial: count only, no per-product diff |
| 7 | Fingerprint | Hashes id+price of the catalogue | Same fingerprint as last publish means skip | Run ends as "unchanged", no deploy, freshness not refreshed | Done |
| 8 | Write site data | Replaces only that chain's offers in `data/offers.json` | Every other chain's offers are preserved | — | Partial: no backup-and-restore around the build step |
| 9 | Build | Three languages, sitemap, chat pages, `_headers` | Build exits 0 for all three | Run stops; live site untouched because nothing is deployed | Done |
| 10 | Titles and descriptions | Generated per language from product, store, price, category, end date | Present and non-empty on every page | SEO gate fails the run | Partial: generation exists, "human edit wins" needs the editing layer |
| 11 | Sitemap | One sitemap with every published page | Every URL resolves to a file in the build | SEO gate fails the run | Done |
| 12 | robots.txt | Allow all, point at the sitemap | File present in the build | Gate would fail | Done |
| 13 | SEO gate | `scripts/seo-check.mjs` over every page | Title, description, canonical, complete hreflang, parseable JSON-LD | Run stops before deploy | Done (validThrough is a warning by design) |
| 14 | Deploy | `wrangler pages deploy` | Deploy returns a deployment id | Run stops; previous deploy still live | Done |
| 15 | Served-asset check | Fetches the served CSS from the live host | Real stylesheet, not a corrupted upload | Run marked failed after deploy; alert | Done |
| 16 | Snapshot push | Puts `data/published.json` into KV `offers:v1` | Write returns ok | Run marked failed | Done |
| 17 | API/build agreement | Compares `/api/offers.json` count with the built count | Equal | Run marked failed | Done |
| 18 | 404 check | Fetches an unknown path | HTTP 404 | Run marked failed | Done |
| 19 | Withdrawn-path cache purge | Purges paths removed since the last deploy | Each withdrawn path no longer serves content | Report as stale | Missing: no purge route for a pages.dev host from this account |
| 20 | Run log | Appends one line per step to `data/pipeline-runs.jsonl` | — | — | Done |
| 21 | Status endpoint | Pushes the log and per-chain state to KV, served at `/api/ingest-status.json` | Push returns ok | Should alert | Done (push), Partial (alert on push failure) |
| 22 | Heartbeat | Worker cron writes a timestamp every tick | Fresh within the expected interval | Should alert | Partial: written by the Worker, not by the pipeline, and nothing alerts yet |
| 23 | Alerting | Tells the owner about a failed run, a count drop, a late catalogue, a stale snapshot | — | — | Missing: the panel shows it, nothing pushes it |
| 24 | Rollback | Restores the previous site data and leaves the last good deploy live | Every step that can half-update restores what it changed | — | Partial: deploy/gate failures leave the live site alone, but `data/offers.json` is written before the build and is not restored if the build fails |
| 25 | Schedule | One schedule runs the pipeline | Fires on the cadence | — | Missing: no schedule is wired yet; the command is manual |
| 26 | Chain onboarding | A new chain is a module in `scripts/ingest/chains/` plus a `data/chains.json` entry | Module id matches config key | Chain not picked up | Done (module discovery), Partial (no admin form yet) |

## What this means in one line

The pipeline can fetch, validate, build, gate, deploy and verify in one command
today; what it cannot yet do is run itself on a schedule, purge a withdrawn page
from the edge cache, push an alert, or guarantee a rollback of the site data if
the build fails. Those four are the difference between "one command" and
"runs alone".

## Rollback

Every publish keeps a versioned copy of the snapshot it pushed, under the KV key
`snapshot:<deploy id>`. To put a bad catalogue back:

    # 1. find the last good deploy id
    npx wrangler pages deployment list --project-name aktuel-vitrin | head
    # 2. restore that snapshot as the live one
    npx wrangler kv key get snapshot:<deploy id> --namespace-id $KV_NAMESPACE_ID --remote --text > data/published.json
    npx wrangler kv key put offers:v1 --namespace-id $KV_NAMESPACE_ID --path data/published.json --remote
    # 3. re-run the pipeline from that data (Actions), or deploy the same commit

The offers themselves are also restored automatically: a step that fails after the
site data was rewritten copies `data/offers.prev.json` back over `data/offers.json`.

## Reading the run history

Health and run history are read from the deployed status endpoint, never from a
local `data/pipeline-runs.jsonl`. That file in a working tree is a snapshot of
whenever the tree was packed, so it goes stale the moment CI runs, and judging
the pipeline from it reports it as stopped while it is publishing.

    node scripts/status-check.mjs

It prints the newest runs, any failures, each chain's state and the API's offer
counts. The status object's `runs` array is the pipeline's own history
(`data/pipeline-runs.jsonl`); `ingest_runs` is the retired ingest runner's
chain-level log, kept for reference only and never a health signal.

## A new store needs a full pipeline run, not site-only

`site-only` builds the pages from the `data/offers.json` already in the tree and
never scrapes. So a store that has just been added - its module in
`scripts/ingest/chains/`, its row in `data/chains.json`, its entry in `STORES` in
`build.mjs` - will have **zero offers** in that file until a run has actually read
its catalogue, and `/store/<id>/` will 404.

Adding a store therefore goes: land the code, then run the **full pipeline** (which
fetches first). A `site-only` run in between is fine for other fixes, but it will
not make the new store appear. Metro (Dec 2026) was the first case: 12 offers sat
in `data/metro.json` while `data/offers.json` had none.

The other way round is fine: a full pipeline run also builds the site, so it
publishes code changes too.

## Reading a build id after a deploy

The site registers a service worker (`site/sw.js`), and on the first load after a deploy
it can serve the previous document while it fetches the new one. Measured on 24 Dec 2026,
right after deploy 7210b471: the first read of `<html data-build>` in a fresh browser
session returned `5cbff9aa`, the build from two deploys earlier, and a second read seconds
later returned `a8592d22`, the build that had just shipped.

So a `data-build` read from a fresh session in the first seconds after a deploy can be one
deploy behind, and a measurement taken then is measuring the old build. Two ways to be sure:
fetch the page with `cache: 'no-store'` and read the attribute from that response, or wait a
few seconds and read it again. `curl` is not affected - it has no service worker - which is
why the two disagreed on 24 Dec and cost twenty minutes of believing a deploy had not
happened.

## A rebase must re-run the tests of the code it touched

On 28 Dec a rebase resolved `build.mjs` from an older copy and silently put back nine
store descriptions without the no-discount flag that `504d9d5` had added. `storedesc`
failed all eleven of its checks in the scheduled run `52226906077`, the build stopped
before it deployed, and the site kept the previous deploy while the run's reads were
never published. Nothing in the run said which change had gone missing - only the test
did, one line at a time.

The rule: after any rebase, or any conflict resolution, run the tests that name the
files that were touched, before pushing.

| Touched | Run |
|---|---|
| `build.mjs` | `node scripts/tests/storedesc.test.mjs` and `sitemapone.test.mjs` and `nosharp.test.mjs` |
| `pipeline/taxonomy.mjs` | `taxonomyidem.test.mjs` and `watershelf.test.mjs` and `category.test.mjs` |
| `functions/_middleware.js` | `pagesredirect.test.mjs` |
| `scripts/visitorgate.mjs` | `visitorgate.test.mjs` and `brandlangs.test.mjs` |

And never resolve a conflict by taking one side of a whole file: a rebase keeps both
changes or it drops one of them without saying so. That is not one change lost, it is
every commit that touched the file from the other side - the same rebase that took the
no-discount sentence also took the whole brand index out of `build.mjs` and `protoBrand`
out of `functions/_proto.js`, and nothing failed, because the commit that added them was
still an ancestor of main and only the code was gone.

So before a push, after a rebase, diff the files that were resolved:

```bash
git diff <sha-before-rebase>..HEAD -- build.mjs functions/_proto.js scripts/visitorgate.mjs
```

If a hunk you did not touch shows up as removed, the rebase ate it. The tests catch some
of it; the diff catches all of it.

## Two writers to main: wait, do not share a concurrency group

A site-only build and a pipeline run both write main (the record commit at the end of each).
Run at the same time, one of them loses its commit step - measured 28 Dec 2026, site-only
52323127223 and pipeline 52326322980 overlapped and both pushed.

The obvious fix is one concurrency group for both. Do not do it: GitHub keeps only ONE
pending run per group and **cancels the older pending one**, so a queued dispatch would
disappear silently, which is worse than the collision it prevents.

What is in place instead:
- site-only waits for an in-flight pipeline run before it builds, capped at 45 minutes, and
  fails with the run ids it waited on. It never starts a second writer.
- the pipeline never waits. A pipeline run is what commits the reads; delaying it only moves
  the collision later.
- the pipeline runs at 05:00 and 19:00Z, so do not dispatch a site-only build in the hour
  after either unless something is broken and needs it.
