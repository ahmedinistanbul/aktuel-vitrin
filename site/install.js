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
 * banner is built. It never covers the basket pill - it sits in the strip above it.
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
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    show('chromium');
  });
  window.addEventListener('appinstalled', function () { dismiss(); hide(); });

  var box = null;
  function hide() { if (box && box.parentNode) box.parentNode.removeChild(box); box = null; }

  function show(mode) {
    if (!phone() || installed() || dismissed() || webview() || box) return;
    var lang = (document.documentElement.getAttribute('lang') || 'ar').slice(0, 2);
    var t = T[lang] || T.en;
    var rtl = (document.documentElement.getAttribute('dir') || '') === 'rtl';
    // The banner carries its own style: it has to look the same on the pages that load
    // vitrin.css and on the ones that load app.css, and a rule in either file would be
    // missing on the other.
    if (!document.getElementById('av-install-style')) {
      var st = document.createElement('style');
      st.id = 'av-install-style';
      st.textContent = '.av-install{position:fixed;inset-inline:10px;bottom:calc(var(--cookiebar-h,0px) + 78px);z-index:54;display:flex;gap:10px;align-items:center;padding:12px 14px;border-radius:16px;background:var(--ink,#103d2c);color:#fff;box-shadow:0 10px 30px rgba(0,0,0,.28);font:inherit}'
        + '.av-install-text{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}'
        + '.av-install-text b{font-size:15px;line-height:1.2}'
        + '.av-install-text span{font-size:12.5px;line-height:1.35;opacity:.86}'
        + '.av-install-go{flex:none;border:0;border-radius:999px;padding:9px 14px;background:var(--lime,#c8f169);color:#103d2c;font-weight:700;font-size:13px}'
        + '.av-install-x{flex:none;background:transparent;border:0;color:#fff;opacity:.7;font-size:22px;line-height:1;padding:2px 6px}';
      document.head.appendChild(st);
    }
    box = document.createElement('div');
    box.className = 'av-install';
    box.setAttribute('role', 'dialog');
    box.setAttribute('dir', rtl ? 'rtl' : 'ltr');
    var action = mode === 'chromium' ? '<button type="button" class="av-install-go">' + t.cta + '</button>' : '';
    box.innerHTML = '<div class="av-install-text"><b>' + t.title + '</b><span>' +
      (mode === 'chromium' ? t.body : t.ios) + '</span></div>' + action +
      '<button type="button" class="av-install-x" aria-label="' + t.close + '">\u00d7</button>';
    document.body.appendChild(box);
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
    // iOS has no event to wait for, so it is offered once the page is quiet.
    if (iosSafari()) setTimeout(function () { show('ios'); }, 6000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
