// Loads the card-price table (a plain script) into Node for the tests, the same way
// lexicon-shim.mjs loads the dictionary: the page reads window.AVCARD, the test reads
// the same global rather than a copy.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
globalThis.self = globalThis;
require('../site/cardprice.js');
export default globalThis.AVCARD;
