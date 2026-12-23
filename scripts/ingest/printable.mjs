// A character no shipped font can print is an empty box in the visitor's face.
//
// The build's font gate (scripts/check-font-coverage.mjs) refuses to write a page that
// contains one, and that is right. But on 2026-12-22 one stray glyph from one chain
// stopped a whole run: onurmarket shipped the title "米 Coca-Cola, Fanta, Sprite" and the
// build exited before writing anything. So the catalogue is cleaned here, at ingest, and
// the run says how much it cleaned. A few rows is a source's own mojibake; past the
// limits below it is a source answering in a broken encoding, and the run must fail
// loudly instead of publishing a catalogue with holes in its names.
//
// Only text a visitor reads is touched. Ids, store keys and category slugs are keys the
// build joins on, not text, so they are never rewritten.
import { readFileSync } from 'node:fs';

const MANIFEST = 'site/fonts/coverage.json';
// Twenty rows or fifty characters in one run is more than a stray glyph.
export const STRIP_ROWS = 20;
export const STRIP_CHARS = 50;
const FIELDS = ['title', 'brand', 'unit', 'raw_category'];

const covered = (() => {
  const set = new Set();
  try {
    const m = JSON.parse(readFileSync(MANIFEST, 'utf8'));
    for (const info of Object.values(m)) {
      for (const [a, b] of info.ranges) for (let c = a; c <= b; c++) set.add(c);
    }
  } catch { /* no manifest: strip nothing, the build gate still decides */ }
  return set;
})();

// Combining marks attach to the letter before them and take its font.
const COMBINING = (c) => c >= 0x0300 && c <= 0x036f;

export function stripUnprintable(offers) {
  const report = { rows: 0, chars: 0, samples: [] };
  if (!covered.size) return report;
  for (const o of offers) {
    let touched = false;
    for (const f of FIELDS) {
      const v = o[f];
      if (typeof v !== 'string' || !v) continue;
      let out = '';
      let dropped = '';
      for (const ch of v) {
        const c = ch.codePointAt(0);
        if (c === 0x20 || c === 0x09 || c === 0x0a || COMBINING(c) || covered.has(c)) out += ch;
        else { dropped += ch; report.chars++; }
      }
      if (!dropped) continue;
      const clean = out.replace(/\s{2,}/g, ' ').trim();
      // A title made only of unprintable characters is not a title: leave it alone so
      // the build gate reports it rather than the site publishing a nameless offer.
      if (f === 'title' && !clean) continue;
      o[f] = clean;
      touched = true;
      if (report.samples.length < 5) report.samples.push(f + ' ' + JSON.stringify(dropped));
    }
    if (touched) report.rows++;
  }
  return report;
}

export function stripVerdict(report) {
  if (!report.rows) return 'font coverage: nothing to strip';
  const line = 'font coverage: stripped ' + report.chars + ' character(s) from ' + report.rows + ' row(s)';
  if (report.rows > STRIP_ROWS || report.chars > STRIP_CHARS) {
    throw new Error(line + ' - over the limit (' + STRIP_ROWS + ' rows / ' + STRIP_CHARS + ' characters), a source is answering in a broken encoding: ' + report.samples.join('; '));
  }
  return line + (report.samples.length ? ' (' + report.samples.join('; ') + ')' : '');
}
