# Health surface check

Compares the status endpoint with the live payload, the committed state and the gate. Prints only disagreements, and each one leads with what a visitor experiences.

## Last run

2026-12-31T02:02:02Z - 34 chains checked

- the visitor is served a 20.5h-old price list for hakmar; the status dates that read 2026-12-30T15:35:39 (10.4h) while the committed state dates it 2026-12-30T05:31:11 (20.5h)
- the visitor is served a 274.2h-old price list for macrocenter; the status dates that read 2026-12-19T15:51:40 (274.2h) while the committed state dates it 2026-12-27T21:52:28 (76.2h)
- the visitor is served current prices for macrocenter (76.2h, inside its 126h limit); the status calls it stale
- the visitor gets 775 offers for teknosa; the status says 879
- the visitor is served a 43.7h-old price list for vatan; the status says not stale (limit 36h on a 24h schedule)
- the visitor is served a 45.0h-old price list for gurmar; the status dates that read 2026-12-30T15:37:14 (10.4h) while the committed state dates it 2026-12-29T05:03:23 (45.0h)
- the visitor is served a 45.0h-old price list for gurmar; the status says not stale (limit 36h on a 24h schedule)
- the visitor is served a 20.7h-old price list for onurmarket; the status dates that read 2026-12-30T06:43:00 (19.3h) while the committed state dates it 2026-12-30T05:21:15 (20.7h)
- the visitor gets 208 offers for hakmarexpress; the status says 229
- the visitor is served a 28.5h-old price list for decathlon; the status dates that read 2026-12-29T21:31:41 (28.5h) while the committed state dates it 2026-12-29T21:31:42 (28.5h)
- the visitor is served a 20.5h-old price list for avon; the status dates that read 2026-12-30T15:36:19 (10.4h) while the committed state dates it 2026-12-30T05:31:49 (20.5h)
- the visitor gets 784 offers for vestel; the status says 791
- the visitor gets 1568 offers for arcelik; the status says 1459

## Expected, not reported as a disagreement

- metro is paused (paused 24 Dec 2026, re-checked 27 Dec 2026: what Metro has in circulation is one wholesale New Year basket (Yılbaşı Sepeti, 22-31 Aralık 2026, 1.349,90 TL KDV dahil, 85.000 adet, 27 ürün), not a retail flyer with shelf prices. Metro comes back the day a retail flyer with shelf prices is published.); the status still counts 0, the site publishes 0

## History

- 2026-12-31T02:02:02Z: 13 disagreement(s)
