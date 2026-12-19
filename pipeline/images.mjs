/* The largest picture each chain will actually serve.

   The parsers read whatever <img src> the chain's page happened to carry, and most
   chains put their list thumbnail there: 95px at Happy Center, 110px at Mopaş, 120px
   at CarrefourSA, 195px at Watsons, 216px at Şok. A card shows the picture at about
   200px and a product page at 600px, so those files were being stretched and looked
   soft next to the chain's own site.

   Where the size is a value inside the URL, asking for the big one costs nothing and
   is the whole fix. Where the CDN stores only the small blob (Mopaş, IKEA, Yunus,
   Migros, Hakmar Express all answer 404/403 for a larger sibling), the URL is left
   exactly as it was - inventing a bigger path would ship a broken image - and the
   chain is listed in SMALL_MAX so the site knows, and says, that this is as large as
   that chain publishes.

   Nothing here upscales: a 200px original stays a 200px original. */

// Measured on 20 Dec 2026 by fetching a sample of each chain's images and reading the
// pixel width. "max" is the widest file the chain serves for a list product.
export const SMALL_MAX = {
  happy: 500,
  bim: 543,
  gurmar: 1000,
  sok: 800,
  carrefoursa: 800,
  teknosa: 800,
  bizimtoptan: 800,
  watsons: 800,
  migros: 330,        // the CDN serves one size; ?width= is ignored
  hakmarexpress: 200, // S3 denies every path but /thumbnail/
  mopas: 110,         // one blob per product, named with its size
  ikea: 500,
  yunus: 400,
  rossmann: 1400,
  macrocenter: 1650,
  gratis: 1024,
  a101: 1000,
  tarimkredi: 1667,
};

const RULES = [
  // Şok serves through Cloudflare's image resizer, so the width is just a parameter.
  ['sok', (u) => u.replace(/width=\d+,height=\d+/, 'width=800,height=800')],
  // The mncdn chains resize on the path.
  ['carrefoursa', (u) => u.replace(/\/mnresize\/\d+\/\d+\//, '/mnresize/800/800/')],
  ['teknosa', (u) => u.replace(/\/mnresize\/\d+\/\d+\//, '/mnresize/800/800/')],
  ['bizimtoptan', (u) => u.replace(/\/mnresize\/\d+\/\d+\//, '/mnresize/800/800/')],
  // Watsons names the size twice, in the folder and in the file name.
  ['watsons', (u) => u.replace(/_?\d+x\d+/g, '800x800')],
  // Happy Center appends the size to the file name.
  ['happy', (u) => u.replace(/-\d+x\d+(\.\w+)$/, '$1')],
  // BİM says it in the file name: "kucuk" is small, "buyuk" is large.
  ['bim', (u) => u.replace(/_kucuk_/i, '_buyuk_')],
  // Gürmar serves /thumbnail/ for the list and the full file beside it.
  ['gurmar', (u) => u.replace('/thumbnail/', '/product/')],
];

export function largeImage(store, url) {
  if (!url || typeof url !== 'string') return url || '';
  if (!/^https?:/.test(url)) return url;
  const rule = RULES.find(([id]) => id === store);
  if (!rule) return url;
  try {
    return rule[1](url);
  } catch {
    return url;
  }
}

// True when the chain simply has no bigger file, so nothing is wrong with the card.
export const chainMaxWidth = (store) => SMALL_MAX[store] || null;
