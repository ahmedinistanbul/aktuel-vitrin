// The Pages site as a Worker with static assets.
//
// functions/_middleware.js is unchanged: it takes a Pages context ({request, env, next}),
// so the same object is built here around env.ASSETS.fetch. What Pages did for us and a
// Worker does not is in the three places marked below.
import { onRequest } from '../functions/_middleware.js';

const SECURITY = {
  'x-frame-options': 'SAMEORIGIN',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

// Pages proxied these two to the API Worker with a 200 in _redirects. Workers Static
// Assets refuses a 200 proxy to another host at deploy time, and fetch() to the same zone
// returns 1042, so the proxy goes through the service binding.
const PROXIED = new Set(['/api/ingest-status.json', '/api/meta.json']);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (PROXIED.has(url.pathname)) {
      return env.API.fetch(new Request('https://api' + url.pathname + url.search, request));
    }

    const context = {
      request,
      env,
      params: {},
      data: {},
      next: () => env.ASSETS.fetch(new Request(new URL(url.pathname + url.search, url.origin).toString(), request)),
      waitUntil: (p) => ctx.waitUntil(p),
    };

    const res = await onRequest(context);

    // 1. not_found_handling does not apply to a response the Worker produces, so a path
    //    with no asset behind it gets the real 404 page instead of a bare "404 Not Found".
    if (res.status === 404) {
      const page = await env.ASSETS.fetch(new URL('/404.html', url.origin));
      if (page.ok) {
        return new Response(page.body, { status: 404, headers: page.headers });
      }
    }

    // 2. _headers is not applied to Worker-generated responses: the offer pages come out
    //    of the Worker, so the security headers are attached here.
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(SECURITY)) if (!out.headers.has(k)) out.headers.set(k, v);
    return out;
  },
};
