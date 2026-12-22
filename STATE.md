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
