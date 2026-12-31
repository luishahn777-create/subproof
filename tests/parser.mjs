import { readFile } from 'node:fs/promises';
import { REAL } from './real.mjs';
import * as Req from '../js/engine/requirements.js';
import * as X from '../js/engine/extract.js';
import * as C from '../js/engine/compare.js';
import { validatePdfBuffer, extractTextFromDoc, DEFAULT_MAX_PAGES } from '../js/io/pdf-core.js';

const NOW = new Date('2026-12-28T00:00:00Z');
let pdfjs;
try { pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'); }
catch { console.error('FAIL — pdfjs-dist not installed'); process.exit(1); }

async function parsePdf(buf) {
  const check = validatePdfBuffer(buf);
  if (!check.ok) throw new Error(check.error);
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true });
  const doc = await loadingTask.promise;
  try {
    return await extractTextFromDoc(doc, { maxPages: DEFAULT_MAX_PAGES, includePageMarkers: true });
  } finally {
    if (typeof loadingTask.destroy === 'function') await loadingTask.destroy();
    else if (doc && typeof doc.destroy === 'function') await doc.destroy();
  }
}

let pass = 0, fail = 0, skip = 0;

for (const [i, c] of REAL.entries()) {
  const n = i + 1, problems = [];
  let buf;
  try { buf = await readFile(new URL('./pdfs/' + c.file, import.meta.url)); }
  catch { console.log(`SKIP ${n} ${c.file} — not downloaded`); skip++; continue; }

  let extracted;
  try { extracted = await parsePdf(buf); }
  catch (e) { console.log(`FAIL ${n} ${c.file} — parser threw: ${e.message}`); fail++; continue; }

  const text = extracted.text;
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const cert = X.fromText(text);
  const res = C.run(cert, req, { now: NOW, truncated: extracted.truncated, pageCount: extracted.pageCount, pagesProcessed: extracted.pagesProcessed });

  if (res.verdict !== c.exp) problems.push(`verdict ${res.verdict} != ${c.exp}`);
  for (const [k, v] of Object.entries(c.want || {})) {
    const got = cert.fields[k]?.value;
    if (String(v) !== String(got)) problems.push(`field ${k}: got ${got}, want ${v}`);
  }
  for (const [id, status] of c.check || []) {
    if (!res.findings.some(f => f.id === id && f.status === status))
      problems.push(`finding ${id} not ${status}`);
  }

  const ok = problems.length === 0;
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${n} ${c.file} (${extracted.pagesProcessed}/${extracted.pageCount} pages)` +
    (problems.length ? '\n      ' + problems.join('\n      ') : ''));
  if (process.env.DUMP) console.log('      --- extracted text ---\n' + text.split('\n').map(l => '      ' + l).join('\n'));
}

console.log(`\n${pass} passed, ${fail} failed, ${skip} skipped, ${REAL.length} cases`);
process.exit(fail || skip ? 1 : 0);
