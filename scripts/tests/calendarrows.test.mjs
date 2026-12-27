// The calendar may only name a chain that has a page.
//
// The bug this pins: on 27 Dec data/chains.json listed 35 chains while
// scripts/ingest/chains held 32 modules. Vestel and Arcelik were registered before their
// readers existed, so the pipeline never read them and no store page was built - but the
// calendar linked /store/vestel/ and /store/arcelik/ in every language, and the visitor
// gate failed the run on 18 dead links after a 43-minute build.
//
// Two facts, tested apart: a chain with no reader module is a registration that cannot
// publish yet, and a chain with a reader and no offers today must simply not be linked.
import { calendarRows, chainModuleIds, missingModuleLine } from '../chainset.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, got) => {
  if (cond) { pass++; return; }
  fail++;
  console.error('FAIL ' + name + '  got: ' + JSON.stringify(got));
};

const chains = {
  bim: { name: 'BIM', enabled: true, days: [0, 1, 2, 3, 4, 5, 6] },
  vestel: { name: 'Vestel', enabled: true, days: [0, 1, 2, 3, 4, 5, 6], file_fed: true },
  file: { name: 'File', enabled: false, days: [0, 1, 2, 3, 4, 5, 6] },
  a101: { name: 'A101', enabled: true, days: [1, 4] },
};
const modules = ['bim', 'a101'];

// The day that failed: a registered chain with no reader is not listed and is named.
const r = calendarRows(chains, { bim: 266, a101: 228 }, modules);
ok('a chain with published offers is listed', r.rows.includes('bim'), r.rows);
ok('a chain with no reader module is not listed', !r.rows.includes('vestel'), r.rows);
ok('a chain with no reader module is named', r.missingModule.join(',') === 'vestel', r.missingModule);
ok('a chain with a reader and no offers is named separately, not as module-less',
  r.noOffers.join(',') === 'a101' || r.rows.includes('a101'), { rows: r.rows, noOffers: r.noOffers });
ok('a disabled chain is neither listed nor reported', !r.rows.includes('file') && !r.missingModule.includes('file') && !r.noOffers.includes('file'),
  { rows: r.rows, missingModule: r.missingModule, noOffers: r.noOffers });

// A chain with a reader but nothing published today: no page, so no link, and it is the
// second list - a chain that came back empty is not a broken registration.
const empty = calendarRows({ bim: chains.bim, a101: chains.a101 }, { bim: 266 }, modules);
ok('a chain with a reader and zero offers is not listed', !empty.rows.includes('a101'), empty.rows);
ok('a chain with a reader and zero offers is not called module-less', empty.missingModule.length === 0, empty.missingModule);
ok('the same chain is reported as having no offers', empty.noOffers.join(',') === 'a101', empty.noOffers);

// With no directory to compare against, nothing is called module-less: an empty list would
// have blamed every chain.
const noDir = calendarRows(chains, { bim: 1 }, null);
ok('no module list means no missing-module claims', noDir.missingModule.length === 0, noDir.missingModule);

// The line the build and the gate print.
const line = missingModuleLine(['vestel', 'arcelik']);
ok('the warning names every chain and says why', /vestel, arcelik/.test(line) && /no <id>\.mjs/.test(line), line);
ok('no warning when every chain has a module', missingModuleLine([]) === null, missingModuleLine([]));

// The real repository agrees with itself: every module id is a file name in the directory.
const ids = chainModuleIds(new URL('../ingest/chains/', import.meta.url).pathname);
ok('the reader directory is readable and names its modules', Array.isArray(ids) && ids.includes('bim') && ids.includes('a101'), ids && ids.slice(0, 5));

if (fail) { console.error(`calendar rows: ${fail} failed, ${pass} passed`); process.exit(1); }
console.log(`calendar rows: ${pass} checks passed`);
