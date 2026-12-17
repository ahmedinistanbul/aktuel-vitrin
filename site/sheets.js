/* Bottom sheets: the single filter entry and the Rubi strip. */
(function () {
  var open = null;
  function openSheet(id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.hidden = false;
    document.documentElement.classList.add('sheet-open');
    open = el;
    var f = el.querySelector('input, select, button');
    if (f) setTimeout(function () { try { f.focus(); } catch (e) {} }, 60);
  }
  function closeSheet() {
    if (!open) return;
    open.hidden = true;
    document.documentElement.classList.remove('sheet-open');
    open = null;
  }
  document.addEventListener('click', function (e) {
    var t = e.target;
    var opener = t.closest ? t.closest('[data-open]') : null;
    if (opener) {
      e.preventDefault();
      openSheet(opener.getAttribute('data-open') === 'filter' ? 'filter-sheet' : 'rubi-sheet');
      return;
    }
    if (t.closest && (t.closest('[data-close]') || t.classList.contains('sheet'))) closeSheet();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSheet(); });

  // keep a sheet above the on-screen keyboard: follow the visual viewport
  var vv = window.visualViewport;
  function syncViewport() {
    var root = document.documentElement;
    if (!vv) return;
    root.style.setProperty('--vvh', vv.height + 'px');
    root.style.setProperty('--vvt', vv.offsetTop + 'px');
  }
  if (vv) {
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    syncViewport();
  }

  var box = document.getElementById('active-filters');
  var badge = document.getElementById('fcount');
  if (box && badge) {
    var sync = function () {
      var n = box.querySelectorAll('.pill:not(.clear)').length;
      badge.textContent = String(n);
      badge.hidden = n === 0;
    };
    new MutationObserver(sync).observe(box, { childList: true, subtree: true });
    sync();
  }
})();
