// The header's language control, for the pages that do not load site/app.js.
//
// The offer pages are rendered by functions/_proto.js and carry one script, the alert
// button. Every header improvement lives in app.js, so those pages kept the nine-link
// strip: measured at 390 the strip was 396px inside a 390px header, the row was 448px,
// the document was 472px wide, and in RTL the excess pushed off the left edge - the empty
// space on the left and the drag to reach the product. The same strip also grew into the
// logo. This file is the control itself, injected by functions/_middleware.js on the
// pages that need it and on no others, so nothing runs twice.
(function () {
  function build(row) {
    if (!row || row.dataset.langpick) return;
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
    btn.innerHTML = '<span>' + (code ? code.textContent.trim() : (current.lang || '').toUpperCase()) + '</span>' +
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
      if (e.key === 'Escape' && wrap.classList.contains('open')) set(false);
    });
  }
  function go() {
    [].slice.call(document.querySelectorAll('.langs')).forEach(build);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
  else go();
})();
