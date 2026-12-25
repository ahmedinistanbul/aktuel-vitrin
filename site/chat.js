/* Basket chat: the model reads the words, the worker builds the basket from
   the live snapshot. Every price and total comes from the data, never the model. */
(function () {
  var uiEl = document.getElementById('ui');
  if (!uiEl) return;
  var ui = JSON.parse(uiEl.textContent);
  var t = ui.t;
  var LANG = document.body.getAttribute('data-lang') || document.documentElement.getAttribute('data-lang') || 'en';
  var API = document.body.getAttribute('data-api') || '';
  var OFFER_BASE = LANG === 'ar' ? '/offer/' : '/' + LANG + '/offer/';
  // Every chain on the site, not five: the basket printed the raw id for the other
  // fifteen, so a basket showed "migros" and "tarimkredi" in lower case beside
  // "Şok" and "BİM". Names match STORE_BADGE in build.mjs.
  var BADGE = { bim: 'B\u0130M', sok: '\u015eok', bizimtoptan: 'Bizim Toptan', happy: 'Happy Center', mopas: 'Mopa\u015f',
    a101: 'A101', migros: 'Migros', macrocenter: 'Macrocenter', gurmar: 'G\u00fcrmar', carrefoursa: 'CarrefourSA',
    tarimkredi: 'Tar\u0131m Kredi', yunus: 'Yunus Market', rossmann: 'Rossmann', hakmarexpress: 'Hakmar Express',
    gratis: 'Gratis', watsons: 'Watsons', kimmarket: 'Kim Market', teknosa: 'Teknosa', vatan: 'Vatan Bilgisayar', ikea: 'IKEA',
    // A chain missing from this table printed its raw id ("cagri") under every result.
    // The page carries the full table from data/chains.json in data-stores, and that
    // table is merged over this one, so a chain added tomorrow needs no edit here.
    cagri: '\u00c7a\u011fr\u0131 Market', flormar: 'Flormar', karaca: 'Karaca', koctas: 'Ko\u00e7ta\u015f',
    metro: 'Metro', onurmarket: 'Onur Market', mediamarkt: 'MediaMarkt', decathlon: 'Decathlon' };
  try {
    var STORE_MAP = JSON.parse(document.body.getAttribute('data-stores') || '{}');
    for (var sk in STORE_MAP) if (STORE_MAP[sk]) BADGE[sk] = STORE_MAP[sk];
  } catch (e) {}
  var history = [];
  var lastIds = [];
  var lastAskIds = [];
  var period = 'week';
  var busy = false;
  var STORE_KEY = 'av:basket:' + LANG;

  var log = document.getElementById('log');
  var form = document.getElementById('builder');
  var msg = document.getElementById('msg');
  var budget = document.getElementById('budget');
  var send = document.getElementById('send');

  function money(v) {
    var loc = LANG === 'tr' ? 'tr-TR' : LANG === 'ar' ? 'ar' : 'en-GB';
    try { return new Intl.NumberFormat(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2, numberingSystem: 'latn' }).format(v) + ' \u20BA'; }
    catch (e) { return v.toFixed(2) + ' \u20BA'; }
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function img(o) { var u = o && o.image ? String(o.image) : ''; return o.store === 'sok' ? u.replace('width=216,height=216', 'width=400,height=400') : u; }
  // The chat's items come from the packed index, which carries no picture, so every
  // row used to render <img src=""> and the browser drew a broken-image icon for each
  // one. No picture means no <img>: the row shows the chain's badge on a neutral tile
  // instead, the same rule the product cards follow.
  function thumb(o) {
    var u = img(o);
    if (!u) return '<span class="chat-ph" aria-hidden="true">' + esc(BADGE[o.store] || '') + '</span>';
    return '<img src="' + esc(u) + '" alt="" loading="lazy">';
  }
  function label(l) { return l && (l[LANG] || l.en) || ''; }

  // How many people the basket is for. Without it the only way to say "four" was to
  // type it in the note, which is also the path where the model wrote the sentence.
  var people = 1;
  document.querySelectorAll('[data-people]').forEach(function (b) {
    b.addEventListener('click', function () {
      people = Number(b.getAttribute('data-people')) || 1;
      document.querySelectorAll('[data-people]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
    });
  });
  document.querySelectorAll('[data-period]').forEach(function (b) {
    b.addEventListener('click', function () {
      period = b.getAttribute('data-period');
      document.querySelectorAll('[data-period]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
    });
  });
  document.querySelectorAll('#suggest .chip').forEach(function (b) {
    b.addEventListener('click', function () { msg.value = b.textContent; form.requestSubmit(); });
  });

  function bubble(who, html) {
    var d = document.createElement('div');
    d.className = 'msg ' + who;
    d.innerHTML = html;
    log.appendChild(d);
    if (d.scrollIntoView) d.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return d;
  }

  function renderBasket(res) {
    var b = res.basket;
    if (res.need_budget) return '<p class="muted">' + esc(t.needBudget) + '</p>';
    if (!b.items.length) {
      return '<p class="muted">' + esc(t.empty) + (b.cheapest ? ' (' + money(b.cheapest) + ')' : '') + '</p>';
    }
    var groups = {};
    b.items.forEach(function (i) { (groups[i.group] = groups[i.group] || []).push(i); });
    var rows = Object.keys(groups).map(function (g) {
      var gl = groups[g][0] && groups[g][0].group_label ? label(groups[g][0].group_label) : g;
      return '<div class="bgroup"><h4>' + esc(gl) + '</h4>' + groups[g].map(function (i) {
        var cmp = '';
        return '<a class="bitem" href="' + esc(OFFER_BASE + i.id + '/') + '">' +
          thumb(i) +
          '<span class="bmeta"><span class="bstore ' + i.store + '">' + (BADGE[i.store] || i.store) + '</span>' +
          (i.brand ? '<span class="bunit">' + esc(i.brand) + '</span>' : '') + '<span class="btitle">' + esc(i.title) + '</span>' +
          (i.unit ? '<span class="bunit">' + esc(i.unit) + '</span>' : '') +
          (i.desc && (i.desc[LANG] || i.desc.en) ? '<span class="bunit">' + esc(i.desc[LANG] || i.desc.en) + '</span>' : '') + cmp + '</span>' +
          '<span class="bprice">' + money(i.price) + '</span></a>';
      }).join('') + '</div>';
    }).join('');
    var foot = '<div class="btotal"><span>' + esc(t.total) + ': <b>' + money(b.total) + '</b> / ' + esc(t.budgetWord) + ' ' + money(b.budget) + '</span>' +
      '<span class="bleft">' + esc(t.left) + ' ' + money(b.left_budget) + '</span></div>';
    var left = b.left_out && b.left_out.length
      ? '<p class="bleftout">' + esc(t.leftOut) + ': ' + b.left_out.map(function (x) { return esc(label(x)); }).join(' \u00b7 ') + '</p>'
      : '';
    var sugg = (b.suggestions || []).filter(function (s) { return !s.none; }).slice(0, 3).map(function (s) {
      return '<a class="bsugg" href="' + esc(OFFER_BASE + s.id + '/') + '">' +
        '<span class="bsugglabel">' + esc(label(s.label)) + '</span>' +
        '<span class="bsuggtitle">' + esc(s.title) + '</span>' +
        '<span class="bsuggprice">' + money(s.price) + '</span>' +
        '<span class="bsuggfit">' + esc(s.fits ? t.fits : t.stillOver) + '</span></a>';
    }).join('');
    if (sugg) sugg = '<div class="bsuggs"><h4>' + esc(t.alternatives) + '</h4>' + sugg + '</div>';
    return '<div class="basket">' + rows + foot + left + sugg + '</div>';
  }

  function persist(res) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ at: Date.now(), budget: Number(budget.value) || 0, period: period, ids: res.basket.item_ids || [], summary: res.summary || '' }));
    } catch (e) {}
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy) return;
    var text = msg.value.trim();
    var b = Number(budget.value) || 0;
    // A first-time visitor's first click used to do nothing at all: no message, no
    // highlight, no focus. The sentence was already in the page and never rendered.
    if (!text && !b) {
      var hint = bubble('bot', '<p class="muted" id="need-budget">' + esc(t.needBudget) + '</p>');
      budget.setAttribute('aria-invalid', 'true');
      budget.setAttribute('aria-describedby', 'need-budget');
      budget.focus();
      void hint;
      return;
    }
    budget.removeAttribute('aria-invalid');
    budget.removeAttribute('aria-describedby');
    var line = text || (t.budgetWord + ' ' + b);
    bubble('user', esc(line));
    history.push({ role: 'user', content: line });
    msg.value = '';
    busy = true;
    send.disabled = true;
    var wait = bubble('bot pending', '<span class="dots">' + esc(t.thinking) + '</span>');
    fetch(API + '/api/basket', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: text, lang: LANG, budget: b, period: period, people: people, history: history.slice(-6), prev_ids: lastIds, deterministic: !text }),
    })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || !res.ok) throw new Error('bad');
        wait.className = 'msg bot';
        wait.innerHTML = (res.summary ? '<p class="sum">' + esc(res.summary) + '</p>' : '') + renderBasket(res);
        lastIds = res.basket.item_ids || [];
        history.push({ role: 'assistant', content: (res.summary || '') + ' [' + res.basket.items.length + ' items]' });
        persist(res);
      })
      .catch(function () {
        // One sentence for every failure on the page, and a way to try again without
        // retyping: the error used to be worded differently here and in the question
        // box, carried no retry, and threw away what the visitor had written.
        wait.className = 'msg bot';
        wait.innerHTML = '<p class="muted">' + esc(t.err) + '</p>';
        var again = document.createElement('button');
        again.type = 'button';
        again.className = 'chip';
        again.textContent = t.retry || 'Retry';
        again.addEventListener('click', function () {
          wait.parentNode && wait.parentNode.removeChild(wait);
          if (!text) budget.value = String(b);
          else msg.value = line;
          form.requestSubmit();
        });
        wait.appendChild(again);
        if (text) msg.value = line;
      })
      .then(function () { busy = false; send.disabled = false; });
  });

  // open chat: any typed question goes to /api/ask, which answers from the snapshot
  var askForm = document.getElementById('askform');
  var askIn = document.getElementById('ask-in');
  var askSend = document.getElementById('ask-send');
  function offerPath(id) {
    return (LANG === 'ar' ? '' : '/' + LANG) + '/offer/' + id + '/';
  }
  function renderItems(items) {
    if (!items || !items.length) return '';
    return '<div class="askitems">' + items.map(function (o) {
      return '<a class="askitem" href="' + offerPath(o.id) + '">' +
        thumb(o) +
        '<span class="ameta"><b>' + esc(o.title) + '</b><span class="astore">' + esc(o.store_name || BADGE[o.store] || o.store) + (o.brand ? ' \u00b7 ' + esc(o.brand) : '') + '</span></span>' +
        '<span class="aprice">' + money(o.price) + (o.unit_line ? '<span class="aunit">' + esc(o.unit_line) + '</span>' : '') + '</span></a>';
    }).join('') + '</div>';
  }
  if (askForm) askForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var q = (askIn.value || '').trim();
    if (!q) { askIn.focus(); return; }
    // A basket request typed into the question box ("سلة أسبوع بـ 500 ليرة")
    // belongs to the basket builder, which knows budgets and periods. Sending it
    // to the question endpoint answered it with products of 500 ml.
    if (/[0-9\u0660-\u0669\u06f0-\u06f9]{2,6}/.test(q) && /(سلة|سلّة|sepet|basket|lira|ليرة|ليره|tl|₺)/i.test(q)) {
      msg.value = q; askIn.value = '';
      form.requestSubmit();
      return;
    }
    bubble('user', esc(q));
    askIn.value = '';
    askSend.disabled = true;
    var wait = bubble('bot pending', '<span class="dots">' + esc(t.askThink) + '</span>');
    fetch(API + '/api/ask', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: q, lang: LANG, history: history.slice(-6), prev_ids: lastAskIds }),
    })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || !res.ok) throw new Error((res && res.error) || 'bad');
        wait.className = 'msg bot';
        wait.innerHTML = '<p class="sum">' + esc(res.answer || '') + '</p>' + renderItems(res.items);
        lastAskIds = (res.items || []).map(function (o) { return o.id; });
        history.push({ role: 'user', content: q });
        history.push({ role: 'assistant', content: res.answer || '' });
      })
      .catch(function () { wait.className = 'msg bot'; wait.innerHTML = '<p class="muted">' + esc(t.askErr) + '</p>'; })
      .then(function () { askSend.disabled = false; var lg = document.getElementById('log'); if (lg && lg.lastElementChild) lg.lastElementChild.scrollIntoView({ block: 'end', behavior: 'smooth' }); });
  });

  // last basket comes back when the visitor returns
  try {
    var saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (saved && saved.ids && saved.ids.length && Date.now() - saved.at < 7 * 864e5) {
      lastIds = saved.ids;
      if (saved.budget) budget.value = saved.budget;
      if (saved.period) {
        period = saved.period;
        document.querySelectorAll('[data-period]').forEach(function (x) { x.setAttribute('aria-pressed', String(x.getAttribute('data-period') === period)); });
      }
      if (saved.summary) bubble('bot', '<p class="sum">' + esc(saved.summary) + '</p><p class="muted">' + esc(t.restored) + '</p>');
    }
  } catch (e) {}
})();

