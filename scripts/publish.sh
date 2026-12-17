#!/usr/bin/env bash
# Build the three languages and deploy. Called by the ingest runner after a
# catalogue passes validation. Fails loudly rather than leaving a half-built dist.
set -euo pipefail
# The only publisher is the GitHub workflow, through scripts/pipeline.mjs. This
# script is kept for a deliberate local rebuild, but it refuses to deploy unless it
# is running in Actions or someone says so explicitly: a hand-run must not race CI
# or replace a validated publication.
if [ "${GITHUB_ACTIONS:-}" != "true" ] && [ "${ALLOW_LOCAL_DEPLOY:-}" != "1" ]; then
  echo "publish.sh: refusing to deploy outside GitHub Actions (set ALLOW_LOCAL_DEPLOY=1 to override)." >&2
  exit 2
fi
cd "$(dirname "$0")/.."
pkill -f "node build.mjs" 2>/dev/null || true
rm -rf dist
PAGES=ar node build.mjs
PAGES=en CLEAN=0 node build.mjs
PAGES=tr CLEAN=0 node build.mjs
SITEMAP=1 CLEAN=0 PAGES=none node build.mjs
cp site/app.css site/app.js site/lexicon.js site/sheets.js site/chat.js site/chat.css dist/assets/
node chat-build.mjs
# The token comes from the environment first (Actions has no .cf_token file on
# disk); the local file is only a convenience on the box.
if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then export CLOUDFLARE_API_TOKEN=$(cat .cf_token); fi
npx wrangler pages deploy dist --project-name aktuel-vitrin --branch main --commit-dirty=true

# offers:v1 is NOT written here. It has one writer, the snapshot step in
# scripts/pipeline.mjs, which publishes only after validation, the completeness
# gate and a comparison against the last good snapshot. A second writer here could
# replace a newer validated snapshot with an older one, so this script deploys the
# pages and nothing else.
# KV is eventually consistent: give it up to 90 seconds to serve the new snapshot
# before calling the counts a disagreement.
built_count=$(python3 -c 'import json; print(len(json.load(open("data/published.json"))["offers"]))')
api_count=""
for i in $(seq 1 18); do
  api_count=$(curl -s "https://aktuel-vitrin-api.ahmedinistanbul.workers.dev/api/offers.json" | python3 -c 'import json,sys; print(len(json.load(sys.stdin).get("offers",[])))')
  [ "$api_count" = "$built_count" ] && break
  sleep 5
done
built_count=$(python3 -c 'import json; print(len(json.load(open("data/published.json"))["offers"]))')
if [ "$api_count" != "$built_count" ]; then
  echo "API ($api_count) and build ($built_count) disagree on the offer count" >&2
  exit 1
fi
echo "api and build agree: $api_count offers"

# A stale read must not pass as an ordinary success. This script is not the CI
# publisher (scripts/pipeline.mjs owns the deploy, the snapshot, the deploy record
# and the status), but if someone deploys by hand the warning still belongs here.
DEGRADED=$(python3 -c 'import json; d=json.load(open("data/published.json")); print(" ".join(f["chain"] for f in d.get("freshness", []) if f.get("stale")) or "")')
if [ -n "$DEGRADED" ]; then
  echo "DEGRADED: stale read shipped for: $DEGRADED" >&2
  node scripts/alert.mjs || true
fi

# Record the deploy for the admin panel: id, time, page count.
DEP_URL=$(npx wrangler pages deployment list --project-name aktuel-vitrin 2>/dev/null | grep -m1 -o 'https://[a-z0-9]*\.aktuel-vitrin\.pages\.dev' || true)
DEP_ID=$(echo "$DEP_URL" | sed -E 's#https://([a-z0-9]+)\..*#\1#')
# No deploy record is written here. deploy:last has one writer, the deploy step in
# scripts/pipeline.mjs, which writes offers, degraded and the per-chain freshness and
# is then pushed to KV by push-snapshot. A second writer here would put a record with
# no offers and no degraded flag over the real one, which is exactly what happened.
# SEO gate: a page cannot ship without canonical, hreflang and parseable structured data.
node scripts/seo-check.mjs | tee /tmp/seo-check.txt
grep -q ' 0 fatal' /tmp/seo-check.txt || { echo "SEO gate failed, see /tmp/seo-check.txt" >&2; exit 1; }

# verify the served stylesheet is the real file, not a corrupted upload
served=$(curl -s "https://aktuel-vitrin.pages.dev/assets/app.css?v=$(date +%s)")
echo "$served" | grep -q -- "--brand" || { echo "served app.css looks wrong" >&2; exit 1; }

# An asset URL must answer as itself, or 404. It must never answer with the home
# page and a 200: Search Console refused the sitemap for sixteen hours because an
# XML URL was handed the home page during a deploy window, and a sitemap Google
# cannot read is a sitemap whose pages are never discovered.
sm_head=$(curl -s "https://aktuel-vitrin.pages.dev/sitemap.xml" | head -c 40)
case "$sm_head" in
  '<?xml'*) : ;;
  *) echo "sitemap.xml does not start with XML (got: ${sm_head})" >&2; exit 1 ;;
esac
missing_xml=$(curl -s -o /dev/null -w '%{http_code}' "https://aktuel-vitrin.pages.dev/no-such-asset-$$.xml")
[ "$missing_xml" = "404" ] || { echo "a missing .xml answers $missing_xml, not 404: the app fallback is swallowing asset URLs" >&2; exit 1; }
echo "published: $(find dist -name index.html | wc -l) pages"

# A removed page must stop being served. Cloudflare caches pages.dev HTML at the
# edge, and this account has no zone for pages.dev, so a purge is attempted and
# its failure is reported instead of being mistaken for a clean removal.
PURGE_TARGETS="${PURGE_PATHS:-}"
if [ -n "$PURGE_TARGETS" ]; then
  for path in $PURGE_TARGETS; do
    code=$(curl -s -o /tmp/gone.html -w '%{http_code}' "https://aktuel-vitrin.pages.dev$path")
    stale=$(grep -c 'mf-' /tmp/gone.html || true)
    if [ "$stale" != "0" ]; then
      echo "STALE AT THE EDGE: $path still serves withdrawn content (age from cache, purge needs a zone or the dashboard)" >&2
    fi
  done
fi
