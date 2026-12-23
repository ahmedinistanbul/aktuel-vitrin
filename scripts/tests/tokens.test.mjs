/* The palette test.

   It used to be "the values #1B3527, #5F6E64 and 12.5px are absent". That is the wrong
   question: #1B3527 is --ink-2 and 12.5px is --t-sm in site/vitrin.css, so the test
   failed every time somebody legitimately used the design system, and it stayed silent
   about the things that had actually gone wrong: a hard-coded grey beside the token
   that names the same shade, and two :root blocks in one file that disagreed.

   So this asserts consistency instead:
     1. the two page stylesheets use the same value for the same role,
     2. no colour is hidden in a var() fallback,
     3. no text colour sits a few channels away from a token instead of being the token,
     4. no colour token is defined twice with different values in one file,
     5. every var(--x) a stylesheet uses is defined in that stylesheet or set by script.

   Run: node scripts/tests/tokens.test.mjs */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const SHEETS = ['site/vitrin.css', 'site/app.css'];
// Roles that must mean the same colour on every page, and the token that owns them in
// vitrin.css (the sheet every page but /search/ loads).
const SHARED_ROLES = { '--bg': '--n-1', '--card': '--n-0', '--ink': '--ink', '--line': '--n-3', '--muted': '--n-4' };
// Read from the document by site/sheets.js and site/consent.js at runtime.
const FROM_SCRIPT = new Set(['--vvt', '--vvh', '--cookiebar-h']);
const NEAR = 10; // channels; closer than this and it is the same colour spelled differently

const read = (f) => readFileSync(f, 'utf8');
const lines = (f) => read(f).split('\n');
const norm = (c) => {
  const h = c.toLowerCase().replace('#', '');
  return '#' + (h.length === 3 ? h.split('').map((x) => x + x).join('') : h);
};
const rgb = (c) => { const h = norm(c).slice(1); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const distance = (a, b) => Math.max(...rgb(a).map((v, i) => Math.abs(v - rgb(b)[i])));
const isColour = (v) => /^#[0-9a-f]{3,8}$/i.test(v.trim());

// Every custom property in a sheet, in source order, with the line it came from.
function properties(file) {
  const out = [];
  lines(file).forEach((line, i) => {
    // One line can declare several tokens (vitrin.css packs its scale that way).
    for (const m of line.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;{}]+);/gi)) {
      out.push({ name: m[1], value: m[2].trim(), line: i + 1 });
    }
  });
  return out;
}

function tokens(file) {
  const map = new Map();
  for (const p of properties(file)) {
    if (!map.has(p.name)) map.set(p.name, []);
    map.get(p.name).push(p);
  }
  return map;
}

const failures = [];
const fail = (msg) => failures.push(msg);

// 1. The same role is the same colour on both sheets.
{
  const vitrin = tokens('site/vitrin.css');
  const app = tokens('site/app.css');
  for (const [role, owner] of Object.entries(SHARED_ROLES)) {
    const mine = app.get(role)?.[0];
    const theirs = vitrin.get(owner)?.[0];
    if (!mine || !theirs) continue;
    if (norm(mine.value) !== norm(theirs.value)) {
      fail(`${file_role(role)}: site/app.css says ${mine.value} (line ${mine.line}) but site/vitrin.css ${owner} is ${theirs.value} (line ${theirs.line})`);
    }
  }
}
function file_role(role) { return `role ${role}`; }

// 2. No colour hidden in a var() fallback: the fallback is what renders when the token
//    is missing, which is exactly how three greys for one role appeared.
for (const file of SHEETS) {
  lines(file).forEach((line, i) => {
    for (const m of line.matchAll(/var\(\s*(--[a-z0-9-]+)\s*,\s*(#[0-9a-f]{3,8})\s*\)/gi)) {
      fail(`${file}:${i + 1} hides the colour ${m[2]} in a var(${m[1]}, …) fallback`);
    }
  });
}

// 3. A text colour a few channels from a token is that token, not a new colour.
for (const file of SHEETS) {
  const cols = [...tokens(file).entries()].filter(([, v]) => isColour(v[0].value)).map(([n, v]) => [n, norm(v[0].value)]);
  lines(file).forEach((line, i) => {
    if (/^\s*--[a-z0-9-]+\s*:/i.test(line)) return;
    for (const m of line.matchAll(/(?<![-\w])color\s*:\s*([^;{}]+)/gi)) {
      for (const lit of m[1].matchAll(/#[0-9a-f]{3,8}\b/gi)) {
        const value = norm(lit[0]);
        if (cols.some(([, v]) => v === value)) continue;
        const near = cols.map(([n, v]) => [n, v, distance(value, v)]).filter(([, , d]) => d <= NEAR);
        if (near.length) fail(`${file}:${i + 1} sets color:${lit[0]}, which is within ${near[0][2]} channels of ${near[0][0]} ${near[0][1]}; use the token`);
      }
    }
  });
}

// 4. One definition per colour token per file. A second :root that redefines a name is
//    how /search/ ended up on a palette of its own.
for (const file of SHEETS) {
  for (const [name, defs] of tokens(file)) {
    const colours = defs.filter((d) => isColour(d.value));
    if (colours.length < 2) continue;
    const distinct = new Set(colours.map((d) => norm(d.value)));
    if (distinct.size > 1) {
      fail(`${file}: ${name} is defined ${colours.length} times with ${distinct.size} different colours (lines ${colours.map((d) => d.line).join(', ')})`);
    }
  }
}

// 5. A var() that points at a name nobody defines is a silent no-op.
for (const file of SHEETS) {
  const defined = tokens(file);
  lines(file).forEach((line, i) => {
    for (const m of line.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) {
      const name = m[1];
      if (defined.has(name) || FROM_SCRIPT.has(name)) continue;
      fail(`${file}:${i + 1} uses ${name}, which nothing in this file defines and no script sets`);
    }
  });
}

assert.deepEqual(failures, [], `palette:\n  ${failures.join('\n  ')}`);
console.log(`tokens: ${SHEETS.join(' + ')} consistent (${failures.length} failures)`);
