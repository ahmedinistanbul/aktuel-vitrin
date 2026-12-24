// /alerts/ — the price-alert page (Arabic, the site's default language).
//
// The route exists for every language at /<lang>/alerts/ (functions/[lang]/alerts.js).
// Everything the page needs from the outside is either a query parameter or one small
// JSON call to the worker, so the page renders in one pass and holds no state.
import { renderAlertsPage, resolveSite, LANGS } from './_alerts-page.js';

const API = 'https://aktuel-vitrin-api.ahmedinistanbul.workers.dev';

const cut = (s, n) => String(s == null ? '' : s).replace(/[<>]/g, '').trim().slice(0, n);

// One product, from the query string the offer page hands over. A missing price or
// title means "no product yet" and the page opens on its search box instead.
function offerFrom(u) {
  const title = cut(u.searchParams.get('title'), 200);
  if (!title) return null;
  const price = Number(String(u.searchParams.get('price') || '').replace(',', '.'));
  return {
    id: cut(u.searchParams.get('offer'), 60),
    title,
    store: cut(u.searchParams.get('store'), 40),
    unit: cut(u.searchParams.get('unit'), 40),
    price: Number.isFinite(price) && price > 0 ? price : 0,
  };
}

export async function onRequestGet(context) {
  const u = new URL(context.request.url);
  const lang = LANGS.includes('ar') ? 'ar' : 'ar';

  // A manage link carries the alert's own token. It is read through the worker, which
  // is the only place that knows what a token points at.
  const token = cut(u.searchParams.get('t'), 64);
  let alert = null;
  if (token && !u.searchParams.has('confirm')) {
    try {
      const r = await fetch(API + '/api/alerts/one?t=' + encodeURIComponent(token), { cf: { cacheTtl: 0 } });
      if (r.ok) alert = (await r.json()).alert || null;
    } catch { alert = null; }
  }

  // The worker redirects a confirmed reader to ?ok=1&t=..., the same shape it uses
  // right after the form is sent. Reading the alert back is what tells the two apart:
  // an address that just clicked the link is looking at an alert that is already on,
  // and telling it "we sent you a confirmation, click the link" would be wrong.
  const banner = u.searchParams.has('confirm') ? 'confirm'
    : u.searchParams.has('ok') ? (alert && alert.status === 'active' ? 'confirmed' : 'ok')
      : u.searchParams.has('stopped') ? 'stopped'
        : u.searchParams.has('bad') ? 'bad' : null;

  return renderAlertsPage({
    lang,
    offer: offerFrom(u),
    alert,
    token: u.searchParams.has('confirm') ? cut(u.searchParams.get('confirm'), 64) : token,
    banner,
    // Pages gives every Function the commit it was deployed from; the first eight
    // characters are the same shape as the build id the static pages carry.
    build: String((context.env && context.env.CF_PAGES_COMMIT_SHA) || '').slice(0, 8),
    // The canonical names the configured origin, not the host that answered.
    site: await resolveSite(context.env, new URL(context.request.url).origin),
  });
}
