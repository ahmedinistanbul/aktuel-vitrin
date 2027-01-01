// The files the site serves that the build does not write.
//
// app.css, app.js, lexicon.js, sheets.js, chat.js, chat.css and og.png live in site/ and are
// copied into dist/assets/, and _headers is copied to the root. `wrangler pages deploy dist`
// serves only dist/, so a file that is not copied is a 404 in production even though it is
// in the repository - and a gate that runs on a tree without them fails on links that are
// fine in the real deployment.
//
// One function, called by the pipeline and by the pre-flight. Two copies of this step is how
// the pre-flight came to report /assets/sheets.js as a dead link that the pipeline never has.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

export const STATIC_FILES = ['app.css', 'app.js', 'lexicon.js', 'sheets.js', 'chat.js', 'chat.css', 'og.png'];

export function copyStaticAssets(dist = 'dist', { site = 'site', run = execFileSync } = {}) {
  if (!existsSync(site)) return { copied: 0, why: `no ${site}/ directory` };
  const files = STATIC_FILES.filter((f) => existsSync(`${site}/${f}`));
  if (!files.length) return { copied: 0, why: `no static files in ${site}/` };
  run('bash', ['-lc', `mkdir -p ${dist}/assets && cp ${files.map((f) => `${site}/${f}`).join(' ')} ${dist}/assets/`]);
  if (existsSync(`${site}/_headers`)) run('bash', ['-lc', `cp ${site}/_headers ${dist}/_headers`]);
  return { copied: files.length, files };
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) {
  const r = copyStaticAssets(process.argv[2] || 'dist');
  console.log(`static-assets: ${r.copied} file(s) copied${r.why ? ` (${r.why})` : ''}`);
}
