# Oferta

Turkish supermarket offers in Arabic, English and Turkish. Static site on
Cloudflare Pages, data refreshed by a pipeline, plus a small Worker that serves
the API, Rubi (the shopping assistant) and the admin panel.

## What is in here

```
build.mjs                 builds the static site for one language per run
chat-build.mjs            builds the Rubi chat pages
pipeline/                 catalogue fetchers and parsers (no dependencies)
  fetch.mjs               BİM / Şok / Bizim Toptan fetching
  parse.mjs               HTML parsers, price and date parsing
  taxonomy.mjs            category rules
scripts/
  pipeline.mjs            THE ENTRY POINT: due chains -> validate -> build -> gate -> deploy -> verify
  seo-check.mjs           build-time SEO gate (title, description, canonical, hreflang, JSON-LD, sitemap)
  ingest/run.mjs          one chain at a time, with --dry / --publish
  ingest/lib.mjs          validation rules, per-chain state, run log
  ingest/chains/*.mjs     one module per chain; adding a chain is a file plus a config entry
  tests/parse.test.mjs    parser tests (prices, dates)
site/                     CSS and browser JS served as /assets
worker/                   Cloudflare Worker: API, Rubi, admin panel, visit statistics, cron
data/
  offers.json             the site data the build reads
  published.json          exactly what the last build published (pushed to KV)
  chains.json             per-chain config: publication days, source, enabled
  state/<chain>.json      last published catalogue per chain
  ingest-log.jsonl        one line per ingest run
  pipeline-runs.jsonl     one line per pipeline run, with every step
```

## Running it

```bash
npm run pipeline            # due chains, full publish
npm run pipeline -- --dry   # parse and validate, publish nothing
npm run pipeline -- --chain bim
npm run test                # parser tests
npm run seo                 # SEO gate over dist/
```

The pipeline stops at the first failing step, so a broken parse never reaches the
site. `PIPELINE.md` is the step-by-step definition of done and the honest state of
each line.

## Configuration

Secrets are never in this repository. The pipeline expects:

- `CLOUDFLARE_API_TOKEN` — Pages deploy and KV writes (read from `.cf_token` locally)
- `RUN_KEY` — a Worker secret guarding the manual endpoints, set with `wrangler secret put RUN_KEY`
- `CF_RUM_TOKEN` — a read-only Cloudflare token for the Web Analytics query behind `/istatistik`, set with `wrangler secret put CF_RUM_TOKEN`
- the `/istatistik` password is not in the repo: only its PBKDF2 hash is, in KV under `stats:hash`

`worker/wrangler.toml` holds only the Worker name, entry point, cron and the KV
namespace id.

## Adding a chain

1. Drop a module in `scripts/ingest/chains/<id>.mjs` exporting `{ id, name, source, days, fetchCatalogue() }`.
2. Add `<id>` to `data/chains.json` with its publication days.
3. `npm run pipeline -- --chain <id> --dry` and check the parsed count.

Nothing else changes: the runner and the pipeline discover modules from the
directory.

## Deployment limits

Cloudflare Pages refuses a deployment past 20,000 files. The pipeline stops at
18,500 (`FILE_CAP` in `scripts/pipeline.mjs`) and the build stops adding pictures
at 18,000 (`IMAGE_CAP`); `data/file-budget.json` records the count and the picture
count after every run (15,580 files at run #132 on 20 Dec 2026, about 1,700 of them
pictures). New pictures are added only for the offers the site shows first (the
home page and the first page of each store) until visit data exists to rank the
top 500 offers by weekly visits; nothing else may add pictures past the 18,000 line.

## Deploying

لا نشر الا بعد نجاح dist-gate وinvariant.

Nothing is published unless `dist-gate` and `invariant` pass. `npm run pipeline`
builds all three languages, runs the SEO gate, the completeness gate, the publish
guard, `dist-gate` (the built sitemap, robots, 404 and stylesheet), the state
reconcile and the invariant, and only then deploys to Cloudflare Pages. The KV
writes (catalogue, chat index, versioned snapshot) follow the deploy, and the live
verify comes last. A red run therefore means the site was not touched; a KV
failure after a good deploy still turns the run red, because the API is then
behind the pages and that has to be visible.

Run #141 on 20 Dec 2026 deployed and then failed a sitemap check that counted
`<loc>` on the index instead of its children: the site published from a red run.
That is what this order exists to prevent.
