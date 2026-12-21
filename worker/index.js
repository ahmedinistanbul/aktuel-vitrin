ror: 'bad json' }, 400); }
      // The question decides the slice: a few dozen rows from the letter files, never
      // the whole catalogue. This is the path that has to fit inside 10ms.
      const q0 = String(body.message || '');
      const lang = ['ar', 'en', 'tr', 'ru'].includes(body.lang) ? body.lang : 'en';
      const question = q0.slice(0, 300);
      if (!question.trim()) return json({ ok: false, error: 'empty question' }, 400);
      // "build me a breakfast basket for 200 lira" used to be answered as a product
      // search, and "sepet" found a toy called Basket. A basket question is a basket
      // question: it goes to the builder, which needs the budget, not the catalogue.
      // Both sides folded: the question is folded before this test, so a list holding the
      // unfolded "سلة" never matched "سله" - and "عايز سلة فطور بـ300 ليرة" was answered
      // as a search for the word "سله" instead of as a basket to build.
      // A folded word can come out empty, and ''.includes('') is true for every
      // question: 'корзин' and 'бюджет' folded to nothing, so this test matched
      // everything and the chat answered "send me your budget" to every product
      // question. An empty or one-letter fold never counts as a match.
      if (BASKET_WORDS.some((w) => { const f = FOLD_W(w); return f.length >= 2 && FOLD_W(question).includes(f); })) {
        // A basket question that already carries a budget is a basket to build, not a
        // request to repeat the budget: "breakfast basket for 300 lira" answered "send
        // me your budget" while the payload held both fields.
        const intent = parseIntentLocal(question);
        const budget = Number(body.budget) || Number(intent.budget) || 0;
        const period = body.period || intent.period || 'week';
        if (!budget) {
          return json({ ok: true, mode: 'basket', answer: BASKET_ASK[lang] || BASKET_ASK.en, items: [], model: false, generated_at: null, need_budget: true });
        }
        const full = await loadChat(env);
        if (!full || !full.offers || !full.offers.length) {
          return json({ ok: true, mode: 'basket', answer: REFRESHING[lang] || REFRESHING.en, items: [], model: false, generated_at: null });
        }
        const basket = buildBasket(liveOffers(full), {
          budget, period, avoid: intent.avoid, cheaper: intent.cheaper, only_store: intent.only_store,
          add_groups: intent.add_groups, drop_groups: intent.drop_groups,
          prev_ids: Array.isArray(body.prev_ids) ? body.prev_ids : [],
        });
        const basketItems = (basket.items || []).filter((o) => o && o.id && o.price).map((o) => ({
          id: o.id, title: o.title, price: o.price, store: o.store, unit: o.unit || '',
          url: '/offer/' + encodeURIComponent(o.id) + '/' + (lang === 'ar' ? '' : '?lang=' + lang),
        }));
        return json({ ok: true, mode: 'basket', answer: fallbackSummary(basket, lang), items: basketItems, budget: basket.budget, period: basket.period, total: basket.total, model: false, generated_at: null });
      }
      const snap = await loadChatFor(env, q0);
      // No index yet is not an error the visitor can act on, and it must not become a
      // 5.5MB load: answer that there is nothing to match against right now.
      if (!snap || !snap.offers || !snap.offers.length) {
        const asked = (snap && snap.words && snap.words[0]) || words0(question);
        // No content word at all ("ايه ارخص؟"): the honest answer is a question back,
        // not "there are no offers with ايه".
        // A sentence that matched nothing is a question we did not understand, and
        // "no offers with X" for a word the shopper never meant as a product reads as
        // "the shop has nothing". Ask for the product instead. A short bare word keeps
        // the honest not-found: there really is no offer with it.
        if (!asked || looksLikeQuestion(question)) {
          const t = ASK_WHAT[lang] || ASK_WHAT.en;
          return json({ ok: true, mode: 'answer', answer: t, items: [], model: false, generated_at: null });
        }
        const text = snap && snap.indexSeen
          ? (NOT_FOUND[lang] || NOT_FOUND.en).replace('{w}', asked)
          : (REFRESHING[lang] || REFRESHING.en);
        return json({ ok: true, mode: 'answer', answer: text, items: [], model: false, generated_at: null });
      }
      snap.offers = liveOffers(snap);
      // The rows already are the answer to the word that was asked: they are the
      // cheapest offers that carry it, in whatever language the question used. Asking
      // ask() to match them again against their Turkish titles is what turned "milk"
      // (15 offers in the index) into "nothing found".
      if (snap.words && snap.words.length) {
        const items = snap.offers.slice(0, 8).map((o) => ({
          id: o.id, title: o.title, price: o.price, store: o.store, unit: o.unit || '',
          url: '/offer/' + encodeURIComponent(o.id) + '/' + (lang === 'ar' ? '' : '?lang=' + lang),
        }));
        const w = snap.words[0];
        const dearer = /(اغلى|أغلى|اغلي|أغلي|dearest|most expensive)/.test(FOLD_W(question));
        const shown = items.length;
        if (dearer) {
          const top = items[0] ? items[0].price : null;
          const line = (DEARER[lang] || DEARER.en).replace('{w}', w).replace('{p}', top == null ? '—' : moneyTR(top));
          return json({ ok: true, mode: 'list', answer: line, items, model: false, generated_at: null, dearer: true });
        }
        const totalN = Math.max(Number(snap.total) || shown, shown);
        const answer = totalN > shown
          ? (FOUND_OF[lang] || FOUND_OF.en).replace('{n}', String(shown)).replace('{t}', String(totalN)).replace('{w}', w)
          : (FOUND[lang] || FOUND.en).replace('{n}', String(shown)).replace('{w}', w);
        // A sentence is a question, and a question deserves an answer written for it:
        // every reply used to be this template, so the model was never called at all.
        // A bare word stays on the index path, which is the fast one.
        if (looksLikeQuestion(question)) {
          try {
            const res = await ask(env, snap, question, lang, body.history, Array.isArray(body.prev_ids) ? body.prev_ids.slice(0, 12) : [], ctx);
            // Only a model-written answer replaces the index answer. ask() falls back to
            // a heuristic when the model call fails, and that fallback said "nothing
            // matched your question" while returning seven coffee offers.
            if (res && res.model && res.answer) {
              logRubi(env, { at: new Date().toISOString(), lang, q: question.slice(0, 120), items: (res.items || []).length, model: Boolean(res.model), error: res.modelError || null }, ctx);
              return json({ ok: true, mode: 'answer', answer: res.answer, items: (res.items && res.items.length) ? res.items : items, model: Boolean(res.model), generated_at: snap.generated_at });
            }
          } catch (e) {
            // The index answer is already correct; a model that is down must not turn
            // a working search into an error.
          }
        }
        return json({ ok: true, mode: 'list', answer, items, model: false, generated_at: null });
      }
      try {
        const res = await ask(env, snap, question, lang, body.history, Array.isArray(body.prev_ids) ? body.prev_ids.slice(0, 12) : [], ctx);
        logRubi(env, { at: new Date().toISOString(), lang, q: question.slice(0, 120), items: res.items.length, model: Boolean(res.model), error: res.modelError || null }, ctx);
        return json({ ok: true, mode: 'answer', answer: res.answer, items: res.items, model: Boolean(res.model), generated_at: snap.generated_at });
      } catch (e) {
        return json({ ok: false, error: String((e && e.message) || e) }, 500);
      }
    }
    // An API path must never answer 200 with HTML or prose: a monitor reading it
    // would call a missing endpoint healthy.
    if (u.pathname.startsWith('/api/')) {
      return json({ ok: false, error: 'unknown endpoint', path: u.pathname }, 404);
    }
    return new Response('Aktüel Vitrin refresh API. See /api/meta.json', { headers: CORS });
  },
};





