/* Language switcher, on its own so the pages that are not the grid can have it too.
   The proto pages (category, store, brand, catalog) do not load app.js - it is the whole
   grid/offers script and returns early on markup they do not have - so the switcher they
   need was never built there and the nine links rendered as nine raw pills at 354x88.

   The block below is the same one app.js carried, unchanged, moved rather than copied: one
   file, loaded by both, so the two cannot drift. */

/* Language switcher: one small control that shows the current language as a two-letter
   code and opens the other eight stacked behind it. The nine-pill row could not fit a
   phone, overflowed to the right in RTL and showed its tail (UR ES FR DE) with the current
   language hidden. The markup is reused, not rebuilt: the same links move into the panel,
   so every language keeps its href, its lang attribute and its aria-current. */
(function () {
  function build(row) {
    if (row.dataset.langpick) return;
    var links = [].slice.call(row.querySelectorAll('a'));
    if (links.length < 2) return;
    row.dataset.langpick = '1';
    var current = row.querySelector('a[aria-current]') || links[0];
    var wrap = document.createElement('div');
    wrap.className = 'langpick';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'langpick-btn';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-haspopup', 'true');
    btn.setAttribute('aria-label', current.lang ? 'Language: ' + current.lang.toUpperCase() : 'Language');
    var code = current.querySelector('.lg-s');
    btn.innerHTML = '<span>' + (code ? code.textContent.trim() : current.lang.toUpperCase()) + '</span>' +
      '<svg viewBox="0 0 10 6" width="10" height="6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    var list = document.createElement('ul');
    list.className = 'langpick-list';
    list.hidden = true;
    links.forEach(function (a) {
      var li = document.createElement('li');
      li.appendChild(a);
      list.appendChild(li);
    });
    wrap.appendChild(btn);
    wrap.appendChild(list);
    row.appendChild(wrap);
    row.classList.add('has-langpick');

    function set(open) {
      wrap.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      list.hidden = !open;
    }
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      set(!wrap.classList.contains('open'));
    });
    list.addEventListener('click', function (e) {
      if (e.target.closest('a')) set(false);
    });
    document.addEventListener('click', function (e) {
      if (!wrap.contains(e.target)) set(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && wrap.classList.contains('open')) {
        set(false);
        btn.focus();
      }
    });
  }
  function init() {
    [].forEach.call(document.querySelectorAll('.langs, .lang'), build);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
