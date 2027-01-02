// /admin on the site's own domain.
//
// The admin panel is a Worker route (aktuel-vitrin-api.../admin, which answers 302 to
// /admin/login), and oferta.com.tr/admin answered 404 because the site is served by Pages
// and nothing here named that path: a 404 on the address the owner types is not a panel he
// cannot find, it is a panel that looks missing.
//
// This redirects to the Worker and keeps the path, so /admin/alerts lands on
// /admin/alerts there. A redirect rather than a proxy: the panel's session cookie belongs to
// the Worker's own host, and a proxy would put the login page on a domain that cannot set
// that cookie - a sign-in that appears to work and is not remembered.
const WORKER = 'https://aktuel-vitrin-api.ahmedinistanbul.workers.dev';

export function onRequest(context) {
  const url = new URL(context.request.url);
  const target = new URL(WORKER + url.pathname + url.search);
  // 302, not 301: this is a routing decision about a panel, not a permanent address, and a
  // cached 301 would outlive any later decision to serve the panel here.
  return Response.redirect(target.toString(), 302);
}
