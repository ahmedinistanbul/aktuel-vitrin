# Open state, kept where the next reader will find it

Short entries only: what is true, what was measured, what is blocked, and on what.

## Pages Functions do not load on the preview branch (22 Dec 2026)

`preview-deploy.yml` deploys the prototype to the `proto` branch of the Pages project.
Three deployment layouts all published successfully and all produced a deployment with
**zero functions**:

1. `wrangler pages deploy proto-dist` with `functions/` at the repository root (the same
   shape the production pipeline uses).
2. The same, after `cp -r functions proto-dist/functions`.
3. `cd proto-dist && wrangler pages deploy .` with `functions/` beside the assets.

Evidence: the middleware tags every `/proto/` response with an `x-proto` header
(`rendered` / `fallthrough` / `error`). On the preview no such header appears on any
response, so the function never ran. The same `_middleware.js` runs in production, where
`/<lang>/offer/<id>/` is rewritten from `/offer/<id>/` and works.

**Blocked on:** a look at the deployment in the Cloudflare dashboard (Pages ->
aktuel-vitrin -> latest `proto` deployment -> Functions) or `wrangler pages deployment
tail`. Neither is reachable from this agent: the dashboard does not render in its browser
session and no Cloudflare token is available locally.

**Cheaper route when picked up again:** a separate Pages project (`aktuel-vitrin-proto`)
holding the shards and the function, instead of diagnosing the preview branch.

Production is untouched: the prototype route fails open (`_middleware.js` calls
`handleProto` inside a try/catch and falls through to the static site) and no shards
exist on the live deployment.

## Karaca reads one page of a paginated listing (22 Dec 2026)

`https://www.karaca.com/indirimli-urunler` states its own size in the header
("(4.184 urun)") and paginates on the server: page one carries 40 cards and `?page=2`
returns 40 different ids. The chain publishes page one (25-32 priced offers) and now
reports `advertised: 4184`, so the completeness gate names it a partial read instead of
presenting a fortieth of the catalogue as the whole selection.

**Why it is not read in full yet:** 4,184 products as one page each is 4,184 files
against a 20,000-file Pages limit, and the build is at 18,776 files (824 of headroom).
Reading every page needs offer pages rendered from data, which is the prototype above.

## The file budget is the ceiling on any new chain (22 Dec 2026)

Cloudflare Pages refuses a deployment above 20,000 files, and the build stops itself at
`FILE_CAP = 19,600` (`scripts/pipeline.mjs`). Measured on the 06:04Z build:

- **18,776 files** in `dist` (2,884 pictures), 15,569 pages, 9,598 offers.
- **824 files of headroom** to the stop line, 1,224 to the Pages limit.
- Each offer page costs about **1.3 files**: one HTML document (all four languages in
  one file, served per language by `functions/_middleware.js`) plus roughly 0.3 of a
  picture.

So a chain of about **800 offers is the most that can be added as files**. Anything
larger needs offer pages rendered from data rather than written as files - which is what
the prototype above is for. This is the reason karaca (4,184 products) is blocked, and
it applies to any large chain added before that work lands.

## Karaca is BLOCKED on the file budget (22 Dec 2026)

Its listing is server-paginated (page one = 40 cards, `?page=2` returns 40 different
ids, the header states 4,184 products). Reading all of it would add 4,184 offer pages
to a build that has 824 files of headroom, so the build would fail on `FILE_CAP` rather
than make a judgement call. The reader keeps page one and reports `advertised: 4184`,
and the completeness gate names it a partial read. Full karaca waits on rendered offer
pages.
