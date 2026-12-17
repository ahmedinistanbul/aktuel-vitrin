// Loads the browser dictionary (a plain script) into Node for the tests.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
globalThis.self = globalThis;
require('../site/lexicon.js');
