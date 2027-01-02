# Health surface check

Compares the status endpoint with the live payload, the committed state and the gate. Prints only disagreements, and each one leads with what a visitor experiences.

## Last run

2027-01-02T01:58:22Z - 34 chains checked

- the visitor gets 0 offers for bim; the status says 126
- the visitor is served a 124.1h-old price list for macrocenter; the status dates that read 2026-12-30T05:33:56 (68.4h) while the committed state dates it 2026-12-27T21:52:28 (124.1h)
- the visitor is served a 141.3h-old price list for carrefoursa; the status dates that read 2026-12-30T05:33:56 (68.4h) while the committed state dates it 2026-12-27T04:41:13 (141.3h)
- the visitor is served a 68.4h-old price list for gurmar; the status dates that read 2026-12-30T05:33:56 (68.4h) while the committed state dates it 2027-01-01T21:51:27 (4.1h)
- the visitor is served current prices for gurmar (4.1h, inside its 36h limit); the status calls it stale
- the visitor is served a 68.4h-old price list for ikea; the status dates that read 2026-12-30T05:33:56 (68.4h) while the committed state dates it 2027-01-01T06:15:00 (19.7h)
- the visitor gets 0 offers for tarimkredi; the status says 331
- the visitor is served a 6.0h-old price list for mediamarkt; the status dates that read 2027-01-01T19:56:30 (6.0h) while the committed state dates it 2027-01-01T21:53:05 (4.1h)
- the visitor is served a 6.1h-old price list for avon; the status dates that read 2027-01-01T19:53:25 (6.1h) while the committed state dates it 2027-01-01T21:49:24 (4.1h)
- the visitor is served a 252.8h-old price list for yvesrocher; the status says not stale (limit 252h on a 168h schedule)

## Expected, not reported as a disagreement

- metro is paused (paused 24 Dec 2026, re-checked 27 Dec 2026: what Metro has in circulation is one wholesale New Year basket (Yılbaşı Sepeti, 22-31 Aralık 2026, 1.349,90 TL KDV dahil, 85.000 adet, 27 ürün), not a retail flyer with shelf prices. Metro comes back the day a retail flyer with shelf prices is published.); the status still counts 0, the site publishes 0
- kimmarket is paused (1 Jan 2027: the 109 rows it publishes come from the 26-31 Aralık insert, which ended on 31 December - the site was serving prices from an insert that had expired the day before. Two inserts are in circulation and still valid (23 Aralık-3 Ocak Marmara, PDF dosyalar/site_resim/insert/9999523.pdf, and 30 Aralık-8 Ocak Esenler TOKİ, 2993925.pdf), so this is a pause until one of them is read, not a retirement.); the status still counts 0, the site publishes 109
- arcelik is paused (2 Jan 2027: the chain's CDN answers 403 Access Denied to most requests, so the reader could only reach 1,173 of the 1,429 offers still on sale and the workflow refused the partial read. Held rather than published as if it were current: the site keeps the last complete read of 31 Dec 2026 (1,429 offers) and the reader is retried with browser client hints and a slower rate before this is lifted.); the status still counts 1401, the site publishes 1401

## History

- 2027-01-02T01:58:22Z: 10 disagreement(s)
- 2027-01-01T02:10:21Z: 38 disagreement(s)
- 2026-12-31T02:02:02Z: 13 disagreement(s)
