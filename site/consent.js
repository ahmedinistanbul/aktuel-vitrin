/* The cookie/storage bar. The site keeps a visitor's list and language on their own
   device and nothing else today, so both answers leave the site working: the choice
   is recorded for anything non-essential that is added later, and it can be changed
   from the legal links in the footer. Nothing here invents a consent claim the site
   cannot keep. */
(function () {
  var KEY = 'av:consent:v1';
  var bar = document.getElementById('cookiebar');
  if (!bar) return;
  function read() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
  function save(v) {
    try { localStorage.setItem(KEY, JSON.stringify({ v: v, at: new Date().toISOString() })); } catch (e) {}
    try { document.dispatchEvent(new CustomEvent('av:consent', { detail: { v: v } })); } catch (e) {}
  }
  function show() { bar.hidden = false; document.documentElement.classList.add('cookie-open'); }
  function hide() { bar.hidden = true; document.documentElement.classList.remove('cookie-open'); }
  var saved = read();
  if (saved && saved.v) hide(); else show();
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target : null;
    if (!el) return;
    if (el.id === 'cookie-yes') { save('accept'); hide(); return; }
    if (el.id === 'cookie-no') { save('reject'); hide(); return; }
    if (el.closest('[data-consent-open]')) { e.preventDefault(); show(); return; }
  });
  window.avConsent = { get: function () { var s = read(); return s && s.v ? s.v : null; }, open: show };
})();
