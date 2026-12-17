// Happy Center publishes its weekly offers as product cards in plain HTML on
// /aktuel: each card carries the product name, the price and the product page.
import { classifyBim } from '../../../pipeline/taxonomy.mjs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: ahmedinistanbul@gmail.com)';
const URL = 'https://www.happycenter.com.tr/aktuel';

const decode = (s) => String(s || '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&nbsp;/g, ' ').trim();

const price = (s) => {
  const m = String(s || '').match(/(\d{1,3}(?:\.\d{3})*,\d{2}|\d+[.,]\d{2})/);
  if (!m) return null;
  const raw = m[1];
  const v = parseFloat(raw.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 ? v : null;
};

export default {
  id: 'happy',
  name: 'Happy Center',
  source: URL,
  days: [3],
  async fetchCatalogue() {
    const res = await fetch(URL, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const html = await res.text();
    const offers = [];
    const cards = (html.match(/id="urun-/g) || []).length;
    const blocks = html.split('<div id="urun-');
    for (const b of blocks.slice(1)) {
      const id = (b.match(/^(\d+)"/) || [])[1];
      const title = decode((b.match(/<img[^>]*title="([^"]+)"/) || [])[1] || '');
      const img = (b.match(/<img[^>]*src="([^"]+)"/) || [])[1] || '';
      const href = (b.match(/<div class="price">\s*<a href="([^"]+)"/) || [])[1] || '';
      const p = price((b.match(/<div class="price">\s*<a[^>]*>([^<]+)</) || [])[1]);
      if (!id || !title || !p) continue;
      offers.push({
        id: 'happy-' + id,
        store: 'happy',
        title,
        brand: '',
        unit: (title.match(/(\d+\s*(?:kg|gr|g|l|lt|ml|adet|li|lu)\b.*)$/i) || [])[1] || '',
        price: p,
        old_price: null,
        discount_pct: null,
        image: img,
        url: href ? 'https://www.happycenter.com.tr' + href : URL,
        source_url: URL,
        category: classifyBim(title, ''),
        valid: null,
        catalog: 'Haftanın Fırsatları',
      });
    }
    if (!offers.length) throw new Error('no product cards matched on ' + URL);
    return { catalogueId: 'happy-aktuel', offers, cards };
  },
};
