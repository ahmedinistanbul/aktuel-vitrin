/* "Add Oferta to your phone", asked once and never again.
 *
 * Two modes, because the browsers differ:
 *   - a Chromium browser that says the app is installable fires beforeinstallprompt;
 *     we keep the event and the button fires the real prompt.
 *   - iOS Safari never fires it, so there the same banner names the two menu items
 *     (Share, then Add to Home Screen) in that language's own words.
 *
 * It is shown only on a phone, only when something can actually be installed, and only
 * until the visitor closes it or installs it: one localStorage key, checked before the
 * banner is built.
 *
 * Measured on 29 Dec on a 390x844 phone: the banner was a 370x78 card that appeared the
 * moment Chromium fired beforeinstallprompt, sitting at y=548 - over the product list -
 * while the cookie bar took the bottom 140px. Together they covered 25% of the first
 * screen, and a first-time visitor's first look at a price site was two overlays.
 *
 * So it waits now: for the cookie answer first (never two overlays at once, and the
 * install ask is not a legal one), then for the visitor to show interest - one screen of
 * scrolling or 22 seconds on the page - and it appears as a thin bar at the bottom, never
 * over a card. Dismissing is still forever.
 */
(function () {
  var KEY = 'av:install-dismissed';
  var T = {
    ar: { title: 'أوفيرتا على شاشتك', body: 'افتح العروض أسرع، من غير ما تدوّر على الموقع كل مرة.', cta: 'أضف إلى الشاشة', ios: 'اضغط زر المشاركة في سفاري، وبعدها «إضافة إلى الشاشة الرئيسية».', close: 'مش دلوقتي' },
    en: { title: 'Oferta on your screen', body: 'Open the offers faster, without finding the site every time.', cta: 'Add to home screen', ios: 'Tap Share in Safari, then "Add to Home Screen".', close: 'Not now' },
    tr: { title: 'Oferta ekranında', body: 'Fırsatları daha hızlı aç, siteyi her seferinde aramadan.', cta: 'Ana ekrana ekle', ios: 'Safari\'de Paylaş\'a dokun, sonra "Ana Ekrana Ekle".', close: 'Şimdi değil' },
    ru: { title: 'Oferta на экране', body: 'Открывайте акции быстрее, не разыскивая сайт каждый раз.', cta: 'Добавить на экран', ios: 'Нажмите «Поделиться» в Safari, затем «На экран «Домой»».', close: 'Не сейчас' },
    fa: { title: 'اوفرتا روی صفحهٔ شما', body: 'پیشنهادها را سریع‌تر باز کنید، بدون جست‌وجوی دوبارهٔ سایت.', cta: 'افزودن به صفحه', ios: 'در سافاری «اشتراک‌گذاری» را بزنید، سپس «افزودن به صفحهٔ خانه».', close: 'حالا نه' },
    ur: { title: 'اوفرٹا آپ کی اسکرین پر', body: 'پیشکشات جلدی کھولیں، ہر بار سائٹ ڈھونڈنے کی ضرورت نہیں۔', cta: 'ہوم اسکرین پر شامل کریں', ios: 'سفاری میں شیئر دبائیں، پھر "Add to Home Screen"۔', close: 'ابھی نہیں' },
    es: { title: 'Oferta en tu pantalla', body: 'Abre las ofertas más rápido, sin buscar el sitio cada vez.', cta: 'Añadir a inicio', ios: 'Toca Compartir en Safari y luego "Añadir a pantalla de inicio".', close: 'Ahora no' },
    fr: { title: 'Oferta sur votre écran', body: 'Ouvrez les offres plus vite, sans rechercher le site à chaque fois.', cta: 'Ajouter à l\'écran', ios: 'Touchez Partager dans Safari, puis « Sur l\'écran d\'accueil ».', close: 'Pas maintenant' },
    de: { title: 'Oferta auf dem Bildschirm', body: 'Angebote schneller öffnen, ohne die Seite jedes Mal zu suchen.', cta: 'Zum Startbildschirm', ios: 'In Safari auf Teilen tippen, dann "Zum Home-Bildschirm".', close: 'Nicht jetzt' }
  };

  function dismissed() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  function dismiss() { try { localStorage.setItem(KEY, '1'); } catch (e) {} }

  function phone() {
    try {
      return window.matchMedia('(max-width: 820px)').matches &&
        (window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window);
    } catch (e) { return false; }
  }
  function installed() {
    try {
      if (window.navigator.standalone === true) return true;
      return window.matchMedia('(display-mode: standalone)').matches;
    } catch (e) { return false; }
  }
  // A Share instruction inside WhatsApp's or Instagram's own browser is a dead end:
  // those webviews have no Share menu and no Add to Home Screen.
  function webview() { return /(WhatsApp|Instagram|FBAN|FBAV|FB_IAB|Line\/|TikTok)/i.test(navigator.userAgent); }
  function iosSafari() {
    var ua = navigator.userAgent;
    if (!/iPad|iPhone|iPod/.test(ua)) return false;
    // Chrome, Firefox, Edge and Opera on iOS are Safari's engine but not its menus.
    return !/(CriOS|FxiOS|EdgiOS|OPiOS)/.test(ua);
  }

  var deferred = null;
  // Three things have to be true before the bar exists: something can be installed, the
  // visitor has answered the cookie bar, and the visitor has shown interest. The order
  // matters - a consent question and an install question at the same moment is the
  // overlay pile this change is undoing.
  var pending = null;
  var ready = false;
  var engaged = false;
  function consentAnswered() {
    // A page with no cookie bar has nothing to wait for.
    if (!document.getElementById('cookiebar')) return true;
    try { return !!(window.avConsent && window.avConsent.get()); } catch (e) { return false; }
  }
  function maybeShow() { if (pending && ready && engaged) show(pending); }
  ready = consentAnswered();
  document.addEventListener('av:consent', function () { ready = true; maybeShow(); });
  window.addEventListener('scroll', function () {
    if (engaged) return;
    if (window.scrollY > 600) { engaged = true; maybeShow(); }
  }, { passive: true });
  // Twenty-two seconds on the page is interest too, for a visitor who reads without
  // scrolling. Both paths end in the same one bar.
  setTimeout(function () { engaged = true; maybeShow(); }, 22000);
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    pending = 'chromium';
    maybeShow();
  });
  window.addEventListener('appinstalled', function () { dismiss(); hide(); });

  var box = null;
  function hide() {
    if (box && box.parentNode) box.parentNode.removeChild(box);
    box = null;
    document.documentElement.classList.remove('install-open');
    document.documentElement.style.removeProperty('--installbar-h');
  }

  function show(mode) {
    if (!phone() || installed() || dismissed() || webview() || box || !ready || !engaged) return;
    var lang = (document.documentElement.getAttribute('lang') || 'ar').slice(0, 2);
    var t = T[lang] || T.en;
    var rtl = (document.documentElement.getAttribute('dir') || '') === 'rtl';
    // The banner carries its own style: it has to look the same on the pages that load
    // vitrin.css and on the ones that load app.css, and a rule in either file would be
    // missing on the other.
    if (!document.getElementById('av-install-style')) {
      var st = document.createElement('style');
      st.id = 'av-install-style';
      st.textContent = '.av-install{position:fixed;inset-inline:0;bottom:var(--cookiebar-h,0px);z-index:54;display:flex;gap:10px;align-items:center;padding:8px 12px;background:#0d3326;color:#fff;border-top:1px solid rgba(255,255,255,.14);box-shadow:0 -6px 20px rgba(0,0,0,.22);font:inherit}'
        + '.av-install-ic{flex:none;width:26px;height:26px;border-radius:8px;background:var(--lime,#c8f169);color:#0d3326;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;line-height:1}'
        + '.av-install-text{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1}'
        + '.av-install-text b{font-size:13.5px;line-height:1.25;font-weight:700}'
        + '.av-install-text span{font-size:11.5px;line-height:1.3;opacity:.82;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
        + '.av-install-go{flex:none;border:0;border-radius:999px;padding:7px 12px;background:var(--lime,#c8f169);color:#0d3326;font-weight:700;font-size:12.5px}'
        + '.av-install-x{flex:none;background:transparent;border:0;color:#fff;opacity:.7;font-size:19px;line-height:1;padding:2px 6px}'
        // The bar is fixed, so without reserved space the last card sits under it and cannot
        // be scrolled clear - measured on 29 Dec: two cards under a 61px bar. The sheets own
        // the page's own bottom reserve (each layout has a different one) and add both bar
        // heights to it; the floating pill is lifted here because it is positioned in JS's
        // own sheet and has no rule for the install bar.
        + 'html.install-open .rubi-fab,html.install-open .listbar{bottom:calc(var(--cookiebar-h,0px) + var(--installbar-h,0px) + 16px)}';
      document.head.appendChild(st);
    }
    box = document.createElement('div');
    box.className = 'av-install';
    box.setAttribute('role', 'dialog');
    box.setAttribute('dir', rtl ? 'rtl' : 'ltr');
    var action = mode === 'chromium' ? '<button type="button" class="av-install-go">' + t.cta + '</button>' : '';
    box.innerHTML = '<span class="av-install-ic" aria-hidden="true">O</span>' +
      '<div class="av-install-text"><b>' + t.title + '</b><span>' +
      (mode === 'chromium' ? t.body : t.ios) + '</span></div>' + action +
      '<button type="button" class="av-install-x" aria-label="' + t.close + '">\u00d7</button>';
    document.body.appendChild(box);
    document.documentElement.classList.add('install-open');
    document.documentElement.style.setProperty('--installbar-h', box.offsetHeight + 'px');
    box.querySelector('.av-install-x').addEventListener('click', function () { dismiss(); hide(); });
    var go = box.querySelector('.av-install-go');
    if (go) go.addEventListener('click', function () {
      if (!deferred) { hide(); return; }
      deferred.prompt();
      deferred.userChoice.then(function (c) { if (c && c.outcome === 'accepted') dismiss(); hide(); });
    });
  }

  function start() {
    if (dismissed() || installed() || webview() || !phone()) return;
    // iOS has no event to wait for: it arms the same gate, so the bar appears there at
    // the same moment it appears on Android.
    if (iosSafari()) { pending = 'ios'; maybeShow(); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
