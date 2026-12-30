# Open state, kept where the next reader will find it

Short entries only: what is true, what was measured, what is blocked, and on what.

## A decision that nothing enforces is a note (30 Dec 2026)

`data/drop-allow.json` is where a reviewed drop is written down, and a decision in it now wins: any
reviewed decision on a chain, dated on or after the day a hold on that chain was taken, supersedes that
hold (`scripts/hold.mjs`). A hold also expires on its own when the rows it serves are older than the
chain's own freshness limit, so it cannot outlive the evidence that justified it.

This exists because on 27 Dec the owner reviewed macrocenter's missing 394 rows one by one and wrote the
decision to publish the 549 - and a 21 Dec hold went on serving the 19 Dec catalogue, printing
"macrocenter already 943" on every run, for three days. Both mechanisms worked as designed; nothing read
them together, so the human decision lost to a stale file.

## The visit page is private and reads Cloudflare's own numbers (27 Dec 2026)

`/istatistik` is served by the worker, and `functions/_middleware.js` forwards that one
path to it, so it answers on oferta.com.tr and not only on the workers.dev host. The
numbers are Cloudflare Web Analytics (RUM, `rumPageloadEventsAdaptiveGroups`, filtered to
the site tag and `bot: 0`): today, yesterday, the last 24 hours, 7 days, 30 days, the
hour-by-hour shape of today, and the top pages and referrers of the last 7 days. Every
window is cut on the Istanbul day, not the UTC day.

The token is a Worker secret (`CF_RUM_TOKEN`) and never appears in the repo or a page. The
password is a PBKDF2 hash in KV (`stats:hash`), the session is an HMAC over its expiry
keyed by `stats:sess_key`, and eight wrong tries from one address in ten minutes are
refused. A failed read prints the reason and no numbers at all: a page that showed 0
during an outage would read as a day with no traffic. The page is excluded from the
site's own page-view counting and marked noindex.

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

## A price that arrives as text is refused, not guessed (24 Dec 2026)

`scripts/read/capture.mjs` writes the rows a browser read hands it, and on 24 Dec it
wrote what the page shows: Teknosa's `data-price-with-discount` as `"143099.00000000"`
and Vatan's card as `"15.999"`. `fileSource.mjs`'s `num()` strips every dot, so
`"143099.00000000"` became 14309900000000 (over the 500000 ceiling, row refused) and
`"53799.0"` became 537990 (also refused) - but a cheaper row like `"4999.0"` would have
survived at 49990 and been published at ten times its price.

So `--rows` input now has to carry prices as numbers. A row whose `price` is a string
stops the write with exit 3, naming the chain, the row and the text. It refuses rather
than converts because `"15.999"` is genuinely ambiguous - 15999 or 15.999 - and a
silent conversion is a guess. A read that fails loudly is better than a price that
lies.

**How the check was first done wrong, and the right way:** the first pass counted rows
over the ceiling *after* parsing the strings with a correct parser, and reported "0
rows over the ceiling" - which was true and useless. The right check runs the same
`num()` the pipeline will run, so it measures **what would be published**, not only
what would be refused. On that count: 85 of 127 Teknosa rows refused and 42 published
inflated. Always audit a field by what the pipeline will do with it.

## The word index capped every two-word question at 200 (29 Dec 2026)

The search page answers a phrase by intersecting two of the index's per-word lists, and
each list stops at `MORE_CAP` rows. The cap was never only an index-size limit: it was the
recall of every two-word search. On the 29 Dec catalogue (29,496 offers) "çikolata bitter"
answered 31 while 59 offers carry both words, and 31 is exactly the intersection of the two
shipped lists - "çikolata" has 429 offers and the index carried its 200 cheapest. 115 words
carry more than 200 rows, 58,394 rows that no search could reach.

The cap is now 600. The word shards grow from 20.1 MB to 22.6 MB (+12.6%), 22,748 rows
become reachable, and the same query answers 59. 26 words are still over the cap, and they
are the category-shaped ones ("personal", "care", "home"), where nobody searches a phrase.
Against the Pages ceiling the change is free in the only currency that binds: it creates no
files, so the deployment's file count is unchanged, and the largest single shard goes from
1.31 MB (`more/s/s.json`) to about 2.31 MB against the 25 MiB per-file limit.

## A shelf is opened by a product, not by an attribute (29 Dec 2026)

The chat answers "where is the cheapest X" from a shelf: a name, the categories it agrees
on, and the offers on it. Two things were wrong with how a shelf was built.

**Identity.** Any word that appeared in enough titles opened a shelf, so "beyaz" (white)
became an electronics shelf of 174 offers, and "elma" (apple) held apple cider vinegar.
Category concentration was tried first as the test and rejected on measurement: it scored
lemons 0.23 and whites 0.23 alike, so removing the colour would have taken lemons, oranges,
strawberries and salmon off the shelves too. The line that works is the head noun. On the
29,496-offer catalogue: elma heads 20% of the titles carrying it, sut 59%, cikolata 51%,
limon 35%, portakal 34%, somon 38%, and beyaz and siyah head none at all - a colour ends a
title and is never the product. A name opens a shelf only if the catalogue uses it as a
head noun somewhere.

**Membership.** The shelf held every offer carrying the name, so vinegar sat on the apple
shelf. It now holds the offers whose head noun is one of the group's names, or a device for
them. The device list is short and taken from the catalogue: makinesi, ekipmanlari, takimi,
kapsul, cekirdegi, bardagi, sebili, sisesi, torbasi, serisi - which is how a coffee grinder
stays on the coffee shelf while "Elma Sirkesi" leaves the apple shelf. "sirkesi" and
"puresi" are deliberately absent: a form of the product is not the product.

**Size is reported, never acted on.** A floor of ten was drafted and dropped: a shelf of two
offers answers "where is the cheapest X" as well as a shelf of two hundred, and only ten of
these shelves have pages at all, so there is no thin-content argument either. The build
prints the distribution (1-3, 4-9, 10-19, 20+) and names the shelves that rest on one or two
head-noun offers, so a catalogue change cannot take one away quietly.

**The fallback.** A head rule alone would have taken real products off the shelves: "Marul
Göbek", "Brokoli Demet" and "Pogaça 4'lü" all end in another word, so their shelf is empty
and the chat stops answering for lettuce at all. A name whose head offers are none now
falls back to containment - any title carrying the word - and the shelf is marked `via:
"containment"` and counted in the build log, because a loose shelf is a fact to report
rather than hide. A closed list of attribute names (the colours, plus renkli, desenli,
cizgili, buyuk, kucuk, orta, seti) may not open a shelf by either route; seven groups in the
29 Dec catalogue are blocked that way.

**The size that made the fallback dangerous.** Containment is safe for a word nothing else
is called - "marul" - and wrong for a generic one. The first measurement of the fallback
found a shelf called "home" holding 1,338 offers, 46% of them in "other", plus "paket" 172,
"kutu" 134, "tam" 199, "likit" 127 and "kablosuz" 96: each would have answered almost any
question with almost anything. The closed attribute list now carries them, along with the
English category words that arrive through aliases (home, drinks, personal, pets, paper) and
the adjectives and gerunds that describe a product rather than being one. After that list,
28 names still fall back to containment and they hold 780 offers between them; the largest
are lego 267, makyaj 179, nescafe 72, tirnak 67. Sixty names are blocked by the list.

## Teknosa's listing is virtualised: a count taken without the slow pass is not a count (30 Dec 2026)

Measured on 30 Dec. One fast scroll pass - 500px steps, 180ms per step, a single pass over
the height the page reported - gave 20 cards on /telefon-c-100 and 28 on
/bilgisayar-tablet-c-116. Three passes at 400ms per step, with 1.2-1.5s to settle between
them, gave 122 and 170 on the same two pages, with the same extraction. The cards mount as
they scroll into view, so a pass that outruns the mount reports a fraction of the page and
looks like a chain whose catalogue shrank.

The pass that is the read: three full passes over document.body.scrollHeight, 500px per
step, 400ms per step, 1.2-1.5s settle after each pass, scroll back to the top, then extract.
The other four pages of the same read (tv-ses, beyaz-esya, elektrikli-ev-aletleri) came back
at 41, 140 and 144 cards with that pass.

So a Teknosa count that falls is a reason to check the pass before reporting a fall. A fast
pass is not a cheaper read, it is a different and smaller catalogue.
