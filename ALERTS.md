# Price alerts

A visitor names a price for a product and gets an email when it falls to that price or
below. Built 23 Dec 2026, against the gap the competitor sweep named: Akakçe and Cimri
both have it, this site did not.

## What a visitor sees

- A button on every product page, "Tell me if it drops" (nine languages, each section
  carries its own label). It is added by `functions/assets/alert-button.js`, whose script
  tag `functions/_middleware.js` writes into every offer page.
- `/alerts/` in Arabic and `/<lang>/alerts/` for English, Turkish and Russian
  (`functions/alerts.js`, `functions/[lang]/alerts.js`, rendered by
  `functions/_alerts-page.js`). It takes the product from the query string the button
  builds, or from its own search box (`/api/offers.json?q=`).
- One confirmation email, then one email per real drop, then a stop link that works
  without JavaScript.

## How it works

```
offer page ──▶ /alerts/?offer=… ──▶ POST /api/alerts ──▶ KV  pa:sub:<id>  (pending)
                                          │
                                          └──▶ confirm mail ──▶ GET /api/alerts/confirm?t=…
                                                                  status: active

pipeline (Node, whole catalogue)   worker cron (every 5 min)
scripts/alerts.mjs  ──▶ KV pa:outbox ──▶ sendOutbox() ──▶ Resend ──▶ visitor
```

- **Storing, confirming, stopping, sending** are the worker's (`worker/alerts.js`).
- **Deciding that an alert has fired** is `scripts/alerts.mjs`, run by
  `.github/workflows/alerts.yml` at 08:20 Istanbul after the morning publish. The worker
  cannot do this: it needs one product's current price out of a 5.5 MB snapshot, and
  parsing that on the edge costs more than the free plan's 10 ms of CPU per request. In
  Node the catalogue is already parsed.
- **Sending** is the worker's five-minute cron, because the worker holds the mail key and
  runs whether or not GitHub did.

## The rules it follows

- Nothing is sent to an address that has not clicked its own confirmation link.
- One email per drop, and no second email while the price stays where it was.
- A product that has left the catalogue is not a drop. The alert stays active, because
  the chains rotate their catalogues weekly and the same product comes back.
- Matching is by product, not by offer id (an id belongs to one catalogue): store +
  normalised title + pack, the same rule `scripts/pricehistory.mjs` uses for price
  history, with a store + title fallback for an alert created from the search box.
- Every message carries `List-Unsubscribe` and `List-Unsubscribe-Post`, and the stop
  endpoint accepts the POST a mail client sends when its reader presses unsubscribe.
- Stopping deletes the record, the address included. Nothing is flagged and kept: the
  privacy page says the stop link removes it, so it removes it.
- An address that cannot receive is not kept either. A send Resend refuses (4xx) deletes
  the alert at that moment, and a hard bounce or a spam complaint deletes it through the
  webhook below. Resend's own suppression list is the backstop for anything that slips
  past both.

## Keys, and why they start with `pa:`

| key | what |
| --- | --- |
| `pa:sub:<id>` | one alert: address, product key, threshold, status, tokens |
| `pa:tok:<token>` | token → alert id, for confirm, manage and stop |
| `pa:outbox` | alerts that fired, waiting for the next worker tick |
| `pa:rl:<ip>` | per-address counter, expires in two hours |

`alert:` was not available: the site watchdog owns `alert:slot:`, `alert:stale:`,
`alert:never:` and `alert:mute`, and a shared prefix would have the watchdog reading an
alert record as a "slot already mailed" marker.

## What it costs, on the plans the site is on

- **KV free plan:** 1,000 writes a day for the whole account, and the worker's own
  heartbeat already spends 288 of them. A new alert is three writes, a confirmation one,
  a stop one, a send two. The per-address counter (8 an hour) caps abuse long before the
  write budget is the limit.
- **Resend free plan:** 100 emails a day, 3,000 a month, 3 verified domains (checked
  23 Dec 2026). Two messages per alert, so the daily cap binds near 50 alerts a day.
- **Workers free plan:** the send runs inside the existing five-minute cron, so it adds
  no requests and no CPU worth counting.

## The bounce webhook

`POST /api/alerts/hook` takes Resend's webhook events. Each message is tagged with its
alert id (`tags: [{name:'alert', value:<id>}]`), so a bounce comes back to the record
without an index by address.

- Verified with Resend's Svix signature (`svix-id`, `svix-timestamp`, `svix-signature`,
  HMAC-SHA256 over `id.timestamp.body`) using `RESEND_WEBHOOK_SECRET`, and a timestamp
  older than five minutes is refused.
- Without the secret set, the route needs `?key=RUN_KEY`, which is how a manual replay
  would call it.
- `email.bounced` (anything but a transient bounce), `email.complained`,
  `email.suppressed` and `email.failed` delete the alert. Everything else is ignored.

**To turn it on:** add the webhook in the Resend dashboard pointing at
`https://aktuel-vitrin-api.ahmedinistanbul.workers.dev/api/alerts/hook`, subscribe to
those four events, and put its signing secret on the worker as `RESEND_WEBHOOK_SECRET`.
As of 23 December 2026 there are no webhooks configured on the account, so until this is
done a bounce is only caught when Resend refuses the send outright.

## Switches and admin

- `ALERTS_SEND=0` on the worker turns sending off without a deploy: alerts are still
  stored and confirmed, nothing is mailed.
- `/admin/alerts` (behind the admin session) shows the counters, the queue and the last
  100 alerts.

## What is not done

- **Not deployed.** The code is written and tested; it has never run against the live
  worker or Pages project.
- **The bounce webhook is not configured in Resend.** The route exists and is tested;
  without the dashboard step, a hard bounce is only caught by Resend's suppression list
  and by the 4xx path, not by the webhook.
- **No nav link.** The alert page is reachable from every product page and by URL, but the
  site's own navigation is written by `build.mjs`, which was off-limits tonight.
- **No "my alerts" list.** A visitor manages an alert through the token in its own
  message. There is no page that gathers every alert for one address, because that needs
  an identity the site does not have yet.
- **Five languages missing.** The page and the mail are written in Arabic, English,
  Turkish and Russian; the offer pages carry nine. Farsi, German, French, Spanish and Urdu
  fall back to the English page.
- **No cross-store alert.** An alert watches the chain the visitor was looking at. "Tell
  me when this is cheapest anywhere" is a different feature and needs the same-product
  match to be trustworthy first.
- **The privacy page does not mention it.** Alerts store an email address and a price.
  That belongs on the privacy page and in the KVKK text.
