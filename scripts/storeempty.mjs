// A store page with nothing to show on it. Two ways that happens: we hold no rows for the
// store at all, or the publish floor holds it back for the week. Both used to answer 200
// with an empty grid - thin for a search engine, a dead end for a shopper - and both are
// noindex,follow until the store has offers again. The condition is the offer count, so a
// store that gets offers back is indexed again on the next build with nothing to undo.

export const isEmptyStorePage = (route, offers, blockedPage) =>
  !!route && route.kind === 'store' && (blockedPage === true || !(offers || []).length);

const T = {
  ar: (n) => `لا توجد عروض من ${n} الآن. نقرأ كتالوجها كل يوم، والعروض تظهر هنا أول ما تنزل.`,
  en: (n) => `No ${n} offers right now. We read its catalogue every day, and its offers appear here as soon as they are published.`,
  tr: (n) => `${n} için şu anda fırsat yok. Kataloğunu her gün okuyoruz; fırsatlar yayımlandığı anda burada görünür.`,
};

// The languages without their own sentence fall back to English, which is what the rest of
// the site does for a line that has not been written in all nine yet.
export const storeEmptyLine = (name, lang) => (T[lang] || T.en)(name);
