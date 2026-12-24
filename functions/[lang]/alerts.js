// /<lang>/alerts/ — the price-alert page in a language other than the default.
//
// The site puts Arabic at the root (/drops/, /best/) and every other language behind
// its code (/en/drops/), and this page follows the same rule. An unknown code falls
// through to the static site, which answers its own 404 rather than this page pretending
// to be a language it has no words for.
import { renderAlertsPage, resolveSite, LANGS } from '../_alerts-page.js';

const API = 'https://aktuel-vitrin-api.ahmedinistanbul.workers.dev';

const cut = (s, n) => String(s == null ? '' : s).replace(/[<>]/g, '').trim().slice(0, n);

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
  const lang = String((context.params && context.params.lang) || '');
  if (!LANGS.includes(lang) || lang === 'ar') return context.next();

  const u = new URL(context.request.url);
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
