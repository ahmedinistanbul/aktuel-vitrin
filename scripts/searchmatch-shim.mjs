// Loads the browser's search-answer rules (a plain script) into Node for the tests,
// the same way lexicon-shim.mjs loads the dictionary: the page reads window.AVMATCH,
// so the test reads the same global rather than a copy of the rules.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
globalThis.self = globalThis;
require('../site/searchmatch.js');
export default globalThis.AVMATCH;
