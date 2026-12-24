// The price-alert page, rendered at the edge.
//
// It is a Pages Function and not a built file for one reason: build.mjs writes the
// site, other hands are in it tonight, and this page needs no catalogue at build time -
// it is a form, a search box and one product. Rendering it here keeps the change to new
// files, so nothing that is being edited elsewhere can collide with it.
//
// The styles are the page's own, inline, drawn from the same palette the rest of the
// site uses (app.css :root): --bg #F6F7F4, --ink #103D2C, --lime #D5F65B, --line #DCE3DC,
// --muted #5A6A5F. app.css and vitrin.css are not touched.
//
// The form posts JSON to the worker (worker/alerts.js). It is JS-only on purpose: the
// site's CSP allows form-action 'self', so a plain form post to the worker's host would
// be blocked, and a control that silently does nothing is worse than one that says so.

const API = 'https://aktuel-vitrin-api.ahmedinistanbul.workers.dev';
// The origin this page declares as itself comes from the build, not from the host the
// request arrived on, for the same reason the offer pages do: a second host serving the
// same page must not become its own canonical.
let SITE = 'https://aktuel-vitrin.pages.dev';
let SITE_AT = 0;
export async function resolveSite(env, origin) {
  if (SITE_AT && Date.now() - SITE_AT < 300000) return SITE;
  try {
    const res = await env.ASSETS.fetch(new Request(new URL('/data/site.json', origin).toString()));
    if (res.ok) { const j = await res.json(); if (j && j.origin) { SITE = String(j.origin).replace(/\/+$/, ''); SITE_AT = Date.now(); } }
  } catch (e) { /* keep the last good origin */ }
  return SITE;
}
export const LANGS = ['ar', 'en', 'tr', 'ru'];
const DIR = { ar: 'rtl', en: 'ltr', tr: 'ltr', ru: 'ltr' };

const STORES = {
  bim: 'BİM', sok: 'Şok', hakmar: 'Hakmar', bizimtoptan: 'Bizim Toptan', happy: 'Happy Center',
  migros: 'Migros', macrocenter: 'Macrocenter', gratis: 'Gratis', carrefoursa: 'CarrefourSA',
  watsons: 'Watsons', teknosa: 'Teknosa', vatan: 'Vatan Bilgisayar', mopas: 'Mopaş',
  gurmar: 'Gürmar', ikea: 'IKEA', metro: 'Metro', onurmarket: 'Onur Market', kimmarket: 'Kim Market',
  a101: 'A101', rossmann: 'Rossmann', hakmarexpress: 'Hakmar Express', koctas: 'Koçtaş',
  tarimkredi: 'Tarım Kredi', karaca: 'Karaca', mediamarkt: 'MediaMarkt', decathlon: 'Decathlon',
  yunus: 'Yunus Market', cagri: 'Çağrı Market', flormar: 'Flormar',
};
export const storeName = (id) => STORES[id] || String(id || '');

const T = {
  ar: {
    title: 'تنبيهات السعر',
    desc: 'اكتب السعر اللي مستعد تدفعه، وإحنا نبلّغك على الإيميل لما المنتج ينزل له أو أقل.',
    lead: 'اكتب السعر اللي مستعد تدفعه، وإحنا نبلّغك على الإيميل لما المنتج ينزل له أو أقل.',
    how: [
      'بنقرا كتالوج المتجر نفسه، عادة مرة في اليوم.',
      'رسالة واحدة لما السعر ينزل. لو السعر فضل زي ما هو مش بنكرر الرسالة.',
      'إيميل بس. مفيش حساب ومفيش إعلانات، وتقدر تلغي من نفس الرسالة.',
    ],
    pick: 'المنتج اللي هتتابعه',
    search: 'دور على منتج',
    searchPh: 'مثال: زيت زيتون',
    searchBtn: 'دور',
    choose: 'اختار',
    searching: 'بندور…',
    noResults: 'مفيش نتائج. جرّب كلمة تانية.',
    email: 'الإيميل',
    emailPh: 'name@example.com',
    price: 'أقصى سعر تدفعه (₺)',
    consent: 'موافق أستقبل رسالة تنبيه على الإيميل ده.',
    submit: 'فعّل التنبيه',
    sending: 'بنبعت…',
    confirmTitle: 'أكّد التنبيه',
    confirmBody: 'اضغط الزر عشان نأكد إن الإيميل ده بتاعك.',
    confirmBtn: 'أكّد',
    okTitle: 'بص على إيميلك',
    okBody: 'بعتنا رسالة تأكيد. التنبيه مش شغال غير لما تضغط اللينك اللي فيها.',
    confirmedTitle: 'التنبيه اتفعّل',
    confirmedBody: 'هنبعتلك رسالة لما السعر ينزل للحد اللي كتبته أو أقل.',
    stoppedTitle: 'التنبيه اتوقف',
    stoppedBody: 'مش هيجيلك أي رسالة تانية على التنبيه ده.',
    badTitle: 'اللينك مش صالح',
    badBody: 'يمكن اللينك قديم أو اتلغى. تقدر تعمل تنبيه جديد من هنا.',
    manage: 'تنبيهك',
    mTitle: 'المنتج',
    mPrice: 'الحد اللي كتبته',
    mStatus: 'الحالة',
    mLast: 'آخر رسالة',
    mNever: 'لسه مبعتناش',
    stop: 'إلغاء التنبيه',
    statusPending: 'مستني تأكيد الإيميل',
    statusActive: 'شغال',
    statusStopped: 'متوقف',
    needOffer: 'اختار منتج الأول.',
    needEmail: 'اكتب إيميل صح.',
    needPrice: 'اكتب سعر أقل من السعر الحالي.',
    needConsent: 'لازم توافق على رسالة التنبيه.',
    netErr: 'مش عارفين نوصل للسيرفر دلوقتي. جرّب تاني بعد شوية.',
    foot: 'الأسعار بتتقرأ من كتالوج المتجر نفسه. السعر النهائي عند الكاشير.',
  },
  en: {
    title: 'Price alerts',
    desc: 'Name the price you would pay and we email you when the product falls to it or below.',
    lead: 'Name the price you would pay and we email you when the product falls to it or below.',
    how: [
      'We read the store\u2019s own catalogue, usually once a day.',
      'One email when the price falls. If it stays there we do not write again.',
      'Email only. No account, no ads, and you can stop from the message itself.',
    ],
    pick: 'The product you will watch',
    search: 'Find a product',
    searchPh: 'e.g. olive oil',
    searchBtn: 'Search',
    choose: 'Choose',
    searching: 'Searching…',
    noResults: 'Nothing found. Try another word.',
    email: 'Your email',
    emailPh: 'name@example.com',
    price: 'The most you would pay (₺)',
    consent: 'I agree to get this alert by email.',
    submit: 'Turn the alert on',
    sending: 'Sending…',
    confirmTitle: 'Confirm the alert',
    confirmBody: 'Press the button to confirm that this address is yours.',
    confirmBtn: 'Confirm',
    okTitle: 'Check your inbox',
    okBody: 'We sent a confirmation. The alert is not on until you press the link in it.',
    confirmedTitle: 'The alert is on',
    confirmedBody: 'We will write when the price falls to your price or below.',
    stoppedTitle: 'The alert is off',
    stoppedBody: 'You will not hear from us about this alert again.',
    badTitle: 'That link is not valid',
    badBody: 'It may be old or already used. You can set a new alert here.',
    manage: 'Your alert',
    mTitle: 'Product',
    mPrice: 'Your price',
    mStatus: 'Status',
    mLast: 'Last message',
    mNever: 'Not sent yet',
    stop: 'Stop this alert',
    statusPending: 'Waiting for your confirmation',
    statusActive: 'On',
    statusStopped: 'Stopped',
    needOffer: 'Pick a product first.',
    needEmail: 'Type a valid email address.',
    needPrice: 'Type a price below the current one.',
    needConsent: 'The alert needs your agreement.',
    netErr: 'We cannot reach the server right now. Try again in a moment.',
    foot: 'Prices are read from the store\u2019s own catalogue. The price at the till is final.',
  },
  tr: {
    title: 'Fiyat uyarıları',
    desc: 'Ödemeye razı olduğun fiyatı yaz; ürün o fiyata ya da altına düşünce e-postayla haber verelim.',
    lead: 'Ödemeye razı olduğun fiyatı yaz; ürün o fiyata ya da altına düşünce e-postayla haber verelim.',
    how: [
      'Mağazanın kendi kataloğunu okuyoruz, genellikle günde bir kez.',
      'Fiyat düşünce tek bir e-posta. Fiyat aynı kaldıkça tekrar yazmayız.',
      'Sadece e-posta. Hesap yok, reklam yok; mesajın kendisinden kapatabilirsin.',
    ],
    pick: 'İzleyeceğin ürün',
    search: 'Ürün ara',
    searchPh: 'ör. zeytinyağı',
    searchBtn: 'Ara',
    choose: 'Seç',
    searching: 'Aranıyor…',
    noResults: 'Sonuç yok. Başka bir kelime dene.',
    email: 'E-posta adresin',
    emailPh: 'name@example.com',
    price: 'Ödeyeceğin en yüksek fiyat (₺)',
    consent: 'Bu uyarıyı e-postayla almayı kabul ediyorum.',
    submit: 'Uyarıyı aç',
    sending: 'Gönderiliyor…',
    confirmTitle: 'Uyarıyı onayla',
    confirmBody: 'Bu adresin sana ait olduğunu onaylamak için düğmeye bas.',
    confirmBtn: 'Onayla',
    okTitle: 'Gelen kutuna bak',
    okBody: 'Bir onay e-postası gönderdik. İçindeki bağlantıya basmadan uyarı açılmaz.',
    confirmedTitle: 'Uyarı açık',
    confirmedBody: 'Fiyat senin fiyatına ya da altına düşünce yazacağız.',
    stoppedTitle: 'Uyarı kapandı',
    stoppedBody: 'Bu uyarı için bir daha yazmayacağız.',
    badTitle: 'Bu bağlantı geçerli değil',
    badBody: 'Eski ya da kullanılmış olabilir. Buradan yeni bir uyarı kurabilirsin.',
    manage: 'Uyarın',
    mTitle: 'Ürün',
    mPrice: 'Senin fiyatın',
    mStatus: 'Durum',
    mLast: 'Son mesaj',
    mNever: 'Henüz gönderilmedi',
    stop: 'Uyarıyı kapat',
    statusPending: 'Onayını bekliyor',
    statusActive: 'Açık',
    statusStopped: 'Kapalı',
    needOffer: 'Önce bir ürün seç.',
    needEmail: 'Geçerli bir e-posta yaz.',
    needPrice: 'Şu anki fiyatın altında bir fiyat yaz.',
    needConsent: 'Uyarı için onayın gerekiyor.',
    netErr: 'Sunucuya şu anda ulaşamıyoruz. Birazdan tekrar dene.',
    foot: 'Fiyatlar mağazanın kendi kataloğundan okunur. Kasada geçerli fiyat esastır.',
  },
  ru: {
    title: 'Уведомления о цене',
    desc: 'Укажите цену, которую готовы заплатить, и мы напишем, когда товар подешевеет до неё или ниже.',
    lead: 'Укажите цену, которую готовы заплатить, и мы напишем, когда товар подешевеет до неё или ниже.',
    how: [
      'Мы читаем каталог самого магазина, обычно раз в день.',
      'Одно письмо, когда цена падает. Если она не меняется, мы не пишем снова.',
      'Только почта. Без аккаунта и без рекламы, отписаться можно из самого письма.',
    ],
    pick: 'Товар, за которым следим',
    search: 'Найти товар',
    searchPh: 'например, оливковое масло',
    searchBtn: 'Искать',
    choose: 'Выбрать',
    searching: 'Ищем…',
    noResults: 'Ничего не найдено. Попробуйте другое слово.',
    email: 'Ваша почта',
    emailPh: 'name@example.com',
    price: 'Максимальная цена (₺)',
    consent: 'Я согласен получать это уведомление по почте.',
    submit: 'Включить уведомление',
    sending: 'Отправляем…',
    confirmTitle: 'Подтвердите уведомление',
    confirmBody: 'Нажмите кнопку, чтобы подтвердить, что адрес ваш.',
    confirmBtn: 'Подтвердить',
    okTitle: 'Проверьте почту',
    okBody: 'Мы отправили письмо для подтверждения. Уведомление не работает, пока вы не нажмёте ссылку в нём.',
    confirmedTitle: 'Уведомление включено',
    confirmedBody: 'Напишем, когда цена опустится до вашей или ниже.',
    stoppedTitle: 'Уведомление отключено',
    stoppedBody: 'Больше писем по этому уведомлению не будет.',
    badTitle: 'Ссылка недействительна',
    badBody: 'Возможно, она устарела. Новое уведомление можно создать здесь.',
    manage: 'Ваше уведомление',
    mTitle: 'Товар',
    mPrice: 'Ваша цена',
    mStatus: 'Состояние',
    mLast: 'Последнее письмо',
    mNever: 'Ещё не отправляли',
    stop: 'Отключить уведомление',
    statusPending: 'Ждём подтверждения',
    statusActive: 'Включено',
    statusStopped: 'Отключено',
    needOffer: 'Сначала выберите товар.',
    needEmail: 'Введите корректный адрес почты.',
    needPrice: 'Введите цену ниже текущей.',
    needConsent: 'Нужно ваше согласие.',
    netErr: 'Сервер сейчас недоступен. Попробуйте через минуту.',
    foot: 'Цены читаются из каталога магазина. Цена на кассе — окончательная.',
  },
};

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// The site writes 1.999,88 ₺ (Turkish grouping), not 1999,88 ₺: one money format on
// the whole site, so a price on this page looks like the price on the card that led here.
const money = (n) => Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₺';

const CSS = `
/* The site's own faces, from the site's own paths: Manrope for Latin, Noto Arabic for
   Arabic. Without them this page rendered in the system font and the lira sign came out
   as a box on a machine with no font that carries it. */
@font-face{font-family:Manrope;src:url(/assets/fonts/manrope-latin.woff2) format("woff2");font-weight:400 800;font-display:swap}
@font-face{font-family:Manrope;src:url(/assets/fonts/manrope-latin-ext.woff2) format("woff2");font-weight:400 800;font-display:swap;unicode-range:U+0100-024F,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+1E00-1EFF,U+2020,U+20A0-20AB,U+20AD-20CF,U+2113,U+2C60-2C7F,U+A720-A7FF}
@font-face{font-family:"Noto Arabic";src:url(/assets/fonts/noto-arabic-400.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"Noto Arabic";src:url(/assets/fonts/noto-arabic-700.woff2) format("woff2");font-weight:700;font-display:swap}
*{box-sizing:border-box}
body{margin:0;background:#F6F7F4;color:#103D2C;font:16px/1.55 Manrope,"Noto Arabic",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
a{color:#103D2C}
.wrap{max-width:720px;margin:0 auto;padding:20px}
header.site{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 0}
.brand{display:flex;align-items:center;gap:8px;font-weight:700;text-decoration:none;font-size:17px}
.brand .dot{display:grid;place-items:center;width:28px;height:28px;border-radius:9px;background:#103D2C;color:#D5F65B;font-size:15px}
.langs{display:flex;gap:4px;flex-wrap:wrap}
.langs a{text-decoration:none;font-size:13px;padding:5px 8px;border-radius:999px;border:1px solid #DCE3DC;background:#fff}
.langs a[aria-current="true"]{background:#103D2C;color:#fff;border-color:#103D2C}
h1{font-size:clamp(24px,4vw,32px);line-height:1.2;margin:18px 0 8px;letter-spacing:-.01em}
.lead{color:#5A6A5F;margin:0 0 20px;font-size:17px}
.card{background:#fff;border:1px solid #DCE3DC;border-radius:14px;padding:20px;margin:0 0 16px}
.card h2{font-size:15px;margin:0 0 12px;letter-spacing:.02em;text-transform:uppercase;color:#5A6A5F}
.product{display:flex;gap:14px;align-items:flex-start;justify-content:space-between}
.product b{display:block;font-size:17px;line-height:1.35}
.product .meta{color:#5A6A5F;font-size:14px;margin-top:4px}
.product .now{font-size:22px;font-weight:700;white-space:nowrap}
label{display:block;font-size:14px;font-weight:600;margin:14px 0 6px}
input[type=email],input[type=text],input[type=number],input[type=search]{width:100%;padding:12px 14px;border:1px solid #DCE3DC;border-radius:12px;font-size:16px;background:#fff;color:#103D2C}
input:focus-visible,button:focus-visible,a:focus-visible{outline:3px solid #1F6B4A;outline-offset:2px}
.row{display:flex;gap:10px;flex-wrap:wrap}
.row>*{flex:1 1 200px}
.consent{display:flex;gap:10px;align-items:flex-start;margin:16px 0;font-size:14px;color:#103D2C}
.consent input{margin-top:3px;width:18px;height:18px;flex:none}
button{font:inherit;cursor:pointer;border-radius:999px;border:1px solid #103D2C;background:#103D2C;color:#fff;padding:12px 22px;font-weight:700}
button.ghost{background:#fff;color:#103D2C}
button[disabled]{opacity:.55;cursor:progress}
button.lime{background:#D5F65B;color:#103D2C;border-color:#D5F65B}
.btnlink{display:inline-block;margin-top:10px;padding:12px 22px;border-radius:999px;background:#D5F65B;color:#103D2C;font-weight:700;text-decoration:none}
.how{margin:0;padding:0;list-style:none;display:grid;gap:10px}
.how li{display:flex;gap:10px;font-size:15px}
.how li span{color:#0F7B45;font-weight:700}
.banner{border-radius:14px;padding:14px 18px;margin:0 0 16px;border:1px solid}
.banner.ok{background:#F0FAD3;border-color:#DDEBB6}
.banner.err{background:#FCE9EC;border-color:#F3C9CF;color:#B3261E}
.banner b{display:block;margin-bottom:2px}
.msg{min-height:1.4em;font-size:14px;color:#B3261E;margin:10px 0 0}
.results{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:8px}
.results li{display:flex;justify-content:space-between;gap:12px;align-items:center;border:1px solid #EFF2ED;border-radius:12px;padding:10px 12px}
.results .t{font-size:14px;line-height:1.35}
.results .m{color:#5A6A5F;font-size:12.5px}
.results .p{font-weight:700;white-space:nowrap}
.results button{padding:8px 14px;font-size:14px}
table.kv{width:100%;border-collapse:collapse;font-size:15px}
table.kv th,table.kv td{text-align:start;padding:10px 0;border-bottom:1px solid #EFF2ED;vertical-align:top}
table.kv th{color:#5A6A5F;font-weight:600;width:40%}
.pill{display:inline-block;padding:3px 10px;border-radius:999px;font-size:13px;background:#EFF2ED}
.pill.active{background:#D5F65B}.pill.pending{background:#FFF6E0;color:#8A5A00}.pill.stopped{background:#FCE9EC;color:#B3261E}
footer{color:#5A6A5F;font-size:13px;margin:28px 0 8px;border-top:1px solid #DCE3DC;padding-top:14px}
`;

function head(lang, t, canonical, build) {
  const alts = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${SITE}/alerts/${l === 'ar' ? '' : l + '/'}">`).join('\n')
    + `\n<link rel="alternate" hreflang="x-default" href="${SITE}/alerts/">`;
  // The build that rendered this page, so the injected tags can carry ?v=<build>.
  // /assets/* is immutable for a year, and a tag without a version is a script a reader
  // keeps forever: this page is a Function, not a built file, so the id has to come from
  // the deploy itself rather than from build.mjs.
  const db = build ? ` data-build="${String(build).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 16)}"` : '';
  return `<!doctype html><html lang="${lang}" dir="${DIR[lang]}"${db}><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(t.title)} — Aktüel Vitrin</title>
<meta name="description" content="${esc(t.desc)}">
<link rel="canonical" href="${canonical}">
${alts}
<meta name="theme-color" content="#F6F7F4">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(t.title)} — Aktüel Vitrin">
<meta property="og:description" content="${esc(t.desc)}"><meta property="og:url" content="${canonical}">
<style>${CSS}</style>
</head><body>`;
}

function header(lang) {
  const links = LANGS.map((l) => `<a href="/alerts/${l === 'ar' ? '' : l + '/'}" hreflang="${l}" ${l === lang ? 'aria-current="true"' : ''}>${l.toUpperCase()}</a>`).join('');
  return `<div class="wrap"><header class="site">
  <a class="brand" href="/${lang === 'ar' ? '' : lang + '/'}"><span class="dot">₺</span>Aktüel Vitrin</a>
  <nav class="langs" aria-label="Language">${links}</nav>
</header>`;
}

// The form. `offer` is what the visitor arrived with: a product from an offer page or
// from the search box. The worker recomputes the product key from the store, title and
// pack it is given, so a tampered page cannot attach an alert to a product the visitor
// was never shown.
function form(t, offer, lang) {
  const has = Boolean(offer && offer.title);
  const base = lang === 'ar' ? '' : lang + '/';
  return `<section class="card" id="formcard">
  <h2>${esc(t.pick)}</h2>
  <div class="product" id="product" ${has ? '' : 'hidden'}>
    <div>
      <b id="p-title">${esc(has ? offer.title : '')}</b>
      <div class="meta" id="p-meta">${esc(has ? storeName(offer.store) + (offer.unit ? ' · ' + offer.unit : '') : '')}</div>
    </div>
    <div class="now" id="p-now">${has ? esc(money(offer.price)) : ''}</div>
  </div>
  <div id="searchwrap" ${has ? 'hidden' : ''}>
    <label for="q">${esc(t.search)}</label>
    <div class="row">
      <input id="q" type="search" placeholder="${esc(t.searchPh)}" autocomplete="off" enterkeyhint="search">
      <button type="button" class="ghost" id="qbtn" style="flex:0 0 auto">${esc(t.searchBtn)}</button>
    </div>
    <ul class="results" id="results" aria-live="polite"></ul>
  </div>
  <form id="af" novalidate>
    <input type="hidden" id="f-offer" value="${esc(has ? offer.id : '')}">
    <input type="hidden" id="f-store" value="${esc(has ? offer.store : '')}">
    <input type="hidden" id="f-title" value="${esc(has ? offer.title : '')}">
    <input type="hidden" id="f-unit" value="${esc(has ? offer.unit : '')}">
    <input type="hidden" id="f-price" value="${esc(has ? offer.price : '')}">
    <label for="email">${esc(t.email)}</label>
    <input id="email" type="email" inputmode="email" autocomplete="email" placeholder="${esc(t.emailPh)}" required>
    <label for="threshold">${esc(t.price)}</label>
    <input id="threshold" type="number" inputmode="decimal" step="0.01" min="1" required>
    <div class="consent">
      <input id="consent" type="checkbox" required>
      <label for="consent" style="margin:0;font-weight:400">${esc(t.consent)}</label>
    </div>
    <button type="submit" class="lime" id="submit">${esc(t.submit)}</button>
    <p class="msg" id="msg" role="status" aria-live="polite"></p>
  </form>
</section>
<script>
(function(){
  var API=${JSON.stringify(API)};
  var LANG=${JSON.stringify(lang)};
  var BASE=${JSON.stringify(base)};
  var T=${JSON.stringify({ needOffer: t.needOffer, needEmail: t.needEmail, needPrice: t.needPrice, needConsent: t.needConsent, netErr: t.netErr, searching: t.searching, noResults: t.noResults, sending: t.sending, choose: t.choose })};
  var S=${JSON.stringify(STORES)};
  var $=function(id){return document.getElementById(id)};
  var msg=$('msg');
  function say(s,err){ msg.textContent=s||''; msg.style.color=err?'#B3261E':'#0F7B45'; }
  function money(n){ return Number(n||0).toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2})+' \\u20ba'; }
  function prefill(price){
    var th=$('threshold');
    if(th.value) return;
    var p=Number(price);
    if(p>0) th.value=(Math.floor(p*0.9*100)/100).toFixed(2);
  }
  function show(o){
    $('product').hidden=false; $('searchwrap').hidden=true;
    $('p-title').textContent=o.title;
    $('p-meta').textContent=(S[o.store]||o.store)+(o.unit?' \\u00b7 '+o.unit:'');
    $('p-now').textContent=money(o.price);
    $('f-offer').value=o.id||''; $('f-store').value=o.store||''; $('f-title').value=o.title||'';
    $('f-unit').value=o.unit||''; $('f-price').value=o.price||'';
    prefill(o.price);
    $('product').scrollIntoView({block:'center',behavior:'smooth'});
  }
  if($('f-title').value) prefill($('f-price').value);
  function search(){
    var q=$('q').value.trim(); if(q.length<2) return;
    var btn=$('qbtn'); btn.disabled=true; $('results').innerHTML='<li><span class="m">'+T.searching+'</span></li>';
    fetch(API+'/api/offers.json?q='+encodeURIComponent(q)+'&per_page=12',{cache:'no-store'})
      .then(function(r){return r.json()})
      .then(function(d){
        var rows=(d&&d.offers)||[];
        if(!rows.length){ $('results').innerHTML='<li><span class="m">'+T.noResults+'</span></li>'; return; }
        $('results').innerHTML='';
        rows.forEach(function(o){
          var li=document.createElement('li');
          var box=document.createElement('div');
          var t1=document.createElement('div'); t1.className='t'; t1.textContent=o.title;
          var m1=document.createElement('div'); m1.className='m'; m1.textContent=(S[o.store]||o.store)+(o.unit?' \\u00b7 '+o.unit:'');
          box.appendChild(t1); box.appendChild(m1);
          var p1=document.createElement('div'); p1.className='p'; p1.textContent=money(o.price);
          var b=document.createElement('button'); b.type='button'; b.className='ghost'; b.textContent=T.choose;
          b.addEventListener('click',function(){ show(o); });
          li.appendChild(box); li.appendChild(p1); li.appendChild(b);
          $('results').appendChild(li);
        });
      })
      .catch(function(){ $('results').innerHTML='<li><span class="m">'+T.netErr+'</span></li>'; })
      .then(function(){ btn.disabled=false; });
  }
  $('qbtn').addEventListener('click',search);
  $('q').addEventListener('keydown',function(e){ if(e.key==='Enter'){ e.preventDefault(); search(); } });
  $('af').addEventListener('submit',function(e){
    e.preventDefault();
    var email=$('email').value.trim(), th=Number(String($('threshold').value).replace(',','.'));
    var price=Number($('f-price').value);
    if(!$('f-title').value){ say(T.needOffer,1); return; }
    if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(email)){ say(T.needEmail,1); return; }
    if(!(th>=1) || !(th<price)){ say(T.needPrice,1); return; }
    if(!$('consent').checked){ say(T.needConsent,1); return; }
    var btn=$('submit'); btn.disabled=true; say(T.sending,0);
    fetch(API+'/api/alerts',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({
      email:email, threshold:th, price:price, lang:LANG,
      offer_id:$('f-offer').value, store:$('f-store').value, store_name:S[$('f-store').value]||'',
      title:$('f-title').value, unit:$('f-unit').value, consent:true
    })}).then(function(r){ return r.json().catch(function(){return {ok:r.ok}}) })
      .then(function(d){
        if(d && d.ok){ location.href='/alerts/'+BASE+'?ok=1'; return; }
        say(T.netErr,1);
      })
      .catch(function(){ say(T.netErr,1); })
      .then(function(){ btn.disabled=false; });
  });
})();
</script>`;
}

function manage(t, lang, alert, token) {
  const base = lang === 'ar' ? '' : lang + '/';
  const LOCALE = { ar: 'ar', en: 'en-GB', tr: 'tr-TR', ru: 'ru-RU' };
  const when = (iso) => {
    try {
      return new Date(iso).toLocaleString(LOCALE[lang] || 'en-GB', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    } catch { return String(iso).slice(0, 16).replace('T', ' '); }
  };
  const st = alert.status === 'active' ? t.statusActive : alert.status === 'stopped' ? t.statusStopped : t.statusPending;
  const last = alert.last_fired_at
    ? when(alert.last_fired_at) + ' · ' + money(alert.last_fired_price)
    : t.mNever;
  return `<section class="card">
  <h2>${esc(t.manage)}</h2>
  <table class="kv">
    <tr><th>${esc(t.mTitle)}</th><td>${esc(alert.title)}<div style="color:#5A6A5F;font-size:13px">${esc(storeName(alert.store))}</div></td></tr>
    <tr><th>${esc(t.mPrice)}</th><td>${esc(money(alert.threshold))}</td></tr>
    <tr><th>${esc(t.mStatus)}</th><td><span class="pill ${esc(alert.status)}">${esc(st)}</span></td></tr>
    <tr><th>${esc(t.mLast)}</th><td>${esc(last)}</td></tr>
  </table>
  ${alert.status === 'stopped' ? '' : `<form id="stopf" style="margin-top:16px"><button type="submit" class="ghost">${esc(t.stop)}</button></form>
  <script>(function(){var f=document.getElementById('stopf');f.addEventListener('submit',function(e){
    e.preventDefault();fetch(${JSON.stringify(API + '/api/alerts/stop?t=' + token)},{method:'POST'})
      .then(function(){location.href=${JSON.stringify('/alerts/' + base + '?stopped=1')}})
      .catch(function(){location.href=${JSON.stringify('/alerts/' + base + '?stopped=1')}});
  });})();</script>`}
</section>`;
}

export function renderAlertsPage({ lang = 'ar', offer = null, banner = null, alert = null, token = '', status = 200, build = '', site = '' } = {}) {
  const L = LANGS.includes(lang) ? lang : 'ar';
  const t = T[L];
  const canonical = `${site || SITE}/alerts/${L === 'ar' ? '' : L + '/'}`;
  const body = [];
  body.push(`<h1>${esc(t.title)}</h1><p class="lead">${esc(t.lead)}</p>`);
  if (banner === 'ok') body.push(`<div class="banner ok"><b>${esc(t.okTitle)}</b>${esc(t.okBody)}</div>`);
  if (banner === 'confirmed') body.push(`<div class="banner ok"><b>${esc(t.confirmedTitle)}</b>${esc(t.confirmedBody)}</div>`);
  if (banner === 'stopped') body.push(`<div class="banner ok"><b>${esc(t.stoppedTitle)}</b>${esc(t.stoppedBody)}</div>`);
  if (banner === 'confirm') body.push(`<div class="banner ok"><b>${esc(t.confirmTitle)}</b>${esc(t.confirmBody)}<br><a class="btnlink" href="${API}/api/alerts/confirm?t=${encodeURIComponent(token)}">${esc(t.confirmBtn)}</a></div>`);
  if (banner === 'bad') body.push(`<div class="banner err"><b>${esc(t.badTitle)}</b>${esc(t.badBody)}</div>`);
  body.push(alert ? manage(t, L, alert, token) : form(t, offer, L));
  body.push(`<section class="card"><h2>${esc(t.title)}</h2><ul class="how">${t.how.map((x) => `<li><span aria-hidden="true">✓</span><div>${esc(x)}</div></li>`).join('')}</ul></section>`);
  body.push(`<footer>${esc(t.foot)}</footer></div>`);
  return new Response(head(L, t, canonical, build) + header(L) + body.join('\n') + `</body></html>`, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=0, must-revalidate',
    },
  });
}
