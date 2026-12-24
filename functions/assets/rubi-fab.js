/* Rubi's control, for the pages that do not load app.js.

   The control is built in site/app.js, and the pages that load app.css get its styles,
   but a page served without app.js - the built offer page, the prototype offer page, the
   alerts page - had no Rubi entry point at all: the only route to /chat/ was typing it.
   The offer pages are the ones a visitor lands on from a search result, so that is the
   worst place to lose the way in.

   This file is the control on its own, and it carries its own styles, because the alerts
   page loads no stylesheet either. It does nothing when the control is already there, so
   it is safe to load beside app.js. The chat pages are built for ar, en, tr and ru only,
   so the other languages go to the English one rather than to a 404. */
(function () {
  if (document.querySelector('.rubi-fab')) return;
  var CHAT = { ar: '/chat/', en: '/en/chat/', tr: '/tr/chat/', ru: '/ru/chat/' };
  var NAME = { ar: '\u0631\u0648\u0628\u064a', en: 'Rubi', tr: 'Rubi', ru: 'Rubi' };
  var MARK = '<svg class="rubi-mark" viewBox="0 0 24 24" aria-hidden="true" fill="none" ' +
    'stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">' +
    '<path d="M11.6 3.6 13.4 9l5.4 1.9-5.4 1.9-1.8 5.4-1.8-5.4L4.4 10.9 9.8 9z"/>' +
    '<circle cx="18.8" cy="5.6" r="1.5" fill="currentColor" stroke="none"/></svg>';
  var CSS = '.rubi-fab{position:fixed;right:16px;bottom:calc(var(--cookiebar-h,0px) + 16px);z-index:54;' +
    'display:inline-flex;align-items:center;gap:8px;height:48px;padding:0 16px 0 13px;' +
    'border-radius:999px;background:#103D2C;color:#fff;font-size:15px;font-weight:700;line-height:1;' +
    'text-decoration:none;box-shadow:0 8px 22px rgba(16,61,44,.28);' +
    'font-family:"Plus Jakarta Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}' +
    '.rubi-fab:hover{background:#0B2E21}.rubi-fab .rubi-mark{width:20px;height:20px;flex:0 0 auto;color:#C6F24E}' +
    'body:has(.nav.open) .rubi-fab{opacity:0;pointer-events:none}' +
    '@media (max-width:420px){.rubi-fab{right:12px}}';

  function go() {
    if (document.querySelector('.rubi-fab')) return;
    var lang = (document.documentElement.lang || 'ar').slice(0, 2);
    var st = document.createElement('style');
    st.id = 'rubi-fab-css';
    st.textContent = CSS;
    document.head.appendChild(st);
    var a = document.createElement('a');
    a.className = 'rubi-fab';
    a.href = CHAT[lang] || CHAT.en;
    a.setAttribute('aria-label', NAME[lang] || NAME.en);
    a.innerHTML = MARK + '<span>' + (NAME[lang] || NAME.en) + '</span>';
    document.body.appendChild(a);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
  else go();
})();
