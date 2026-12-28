// aktuel-vitrin.pages.dev is the project's own address, not the site's.
//
// It answers on the same project as oferta.com.tr, so a link that reached it showed the
// site under an address nobody bookmarks and made two hosts look like two sites. The
// project host now redirects to the domain for good, keeping the path and the query.
//
// Three things must not move: the domain itself (a redirect to itself is a loop), a
// preview deployment at <hash>.aktuel-vitrin.pages.dev (that is how a change is looked
// at before it ships), and the API on its own workers.dev host (it never comes here).
// Run: node scripts/tests/pagesredirect.test.mjs
import assert from 'node:assert/strict';
import { onRequest } from '../../functions/_middleware.js';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const ctx = (url) => ({
  request: new Request(url, { headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Safari/537.36' } }),
  env: {},
  waitUntil: () => {},
  next: async () => new Response('the site', { status: 200, headers: { 'content-type': 'text/html' } }),
});

const root = await onRequest(ctx('https://aktuel-vitrin.pages.dev/'));
check('the project host redirects', root.status, 301);
check('to the domain', root.headers.get('location'), 'https://oferta.com.tr/');

const deep = await onRequest(ctx('https://aktuel-vitrin.pages.dev/tr/store/bim/?utm_source=x&a=1'));
check('a path on the project host redirects', deep.status, 301);
check('and keeps the path and the query', deep.headers.get('location'), 'https://oferta.com.tr/tr/store/bim/?utm_source=x&a=1');

const plain = await onRequest(ctx('https://aktuel-vitrin.pages.dev/offer/bim-1/'));
check('an offer link on the project host redirects', plain.headers.get('location'), 'https://oferta.com.tr/offer/bim-1/');

const domain = await onRequest(ctx('https://oferta.com.tr/tr/store/bim/'));
check('the domain does not redirect to itself', domain.status, 200);

const preview = await onRequest(ctx('https://3e827eb.aktuel-vitrin.pages.dev/tr/store/bim/'));
check('a preview deployment answers as it is', preview.status, 200);

const upper = await onRequest(ctx('https://AKTUEL-VITRIN.pages.dev/'));
check('the host is compared without case', upper.status, 301);

console.log(`pagesredirect: ${pass} checks passed`);
