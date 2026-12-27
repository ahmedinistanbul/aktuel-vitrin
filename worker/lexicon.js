// The dictionary itself lives in site/lexicon.js so the browser search and Rubi
// read the same words. This file only re-exports it to the Worker.
import '../site/lexicon.js';
const L = globalThis.AVLEX;
export const norm = L.norm;
export const tokens = L.tokens;
export const sameToken = L.sameToken;
export const hasToken = L.hasToken;
export const isStop = L.isStop;
export const isShortProduct = L.isShortProduct;
export const isContentToken = L.isContentToken;
export const lexiconKeywords = L.lexiconKeywords;
export const LEX = L.LEX;

