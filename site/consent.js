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
  // The bar is fixed to the bottom, so the page has to know how tall it is or the
  // first row of cards sits underneath it. The height is published as --cookiebar-h
  // and re-measured whenever the bar folds to its slim one-line form.
  function measure() {
    if (bar.hidden) return;
    // Read the height after the frame that shows the bar, not inside the script that
    // is still parsing the page: reading offsetHeight here forces the first layout of
    // the whole document into the same task, and that task is the long one.
    requestAnimationFrame(function () {
      if (bar.hidden) return;
      document.documentElement.style.setProperty('--cookiebar-h', bar.offsetHeight + 'px');
    });
  }
  function show() {
    bar.hidden = false;
    bar.classList.toggle('slim', window.scrollY > 240);
    document.documentElement.classList.add('cookie-open');
    measure();
  }
  function hide() {
    bar.hidden = true;
    document.documentElement.classList.remove('cookie-open');
    document.documentElement.style.removeProperty('--cookiebar-h');
  }
  // After the first scroll the bar keeps only its buttons: the same choice, less room.
  function onScroll() {
    if (bar.hidden) return;
    var slim = window.scrollY > 240;
    if (slim !== bar.classList.contains('slim')) { bar.classList.toggle('slim', slim); measure(); }
  }
  var saved = read();
  if (saved && saved.v) hide(); else show();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', measure);
  window.addEventListener('load', measure);
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target : null;
    if (!el) return;
    if (el.id === 'cookie-yes') { save('accept'); hide(); return; }
    if (el.id === 'cookie-no') { save('reject'); hide(); return; }
    if (el.closest('[data-consent-open]')) { e.preventDefault(); show(); return; }
  });
  window.avConsent = { get: function () { var s = read(); return s && s.v ? s.v : null; }, open: show };
})();
