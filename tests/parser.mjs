import { readFile } from 'node:fs/promises';
import { REAL } from './real.mjs';
import * as Req from '../js/engine/requirements.js';
import * as X from '../js/engine/extract.js';
import * as C from '../js/engine/compare.js';

const NOW = new Date('2026-12-28T00:00:00Z');
let pdfjs;
try { pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'); }
catch { console.log('SKIP all — pdfjs-dist not installed'); process.exit(0); }

async function textOf(buf) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true }).promise;
  const out = [];
  for (let i = 1; i <= Math.min(doc.numPages, 10); i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    const rows = new Map();
    content.items.forEach(it => {
      const y = Math.round(it.transform[5]);
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push(it.str);
    });
    [...rows.keys()].sort((a, b) => b - a).forEach(y => out.push(rows.get(y).join(' ')));
  }
  return out.join('\n');
}

let pass = 0, fail = 0, skip = 0;

for (const [i, c] of REAL.entries()) {
  const n = i + 1, problems = [];
  let buf;
  try { buf = await readFile(new URL('./pdfs/' + c.file, import.meta.url)); }
  catch { console.log(`SKIP ${n} ${c.file} — not downloaded`); skip++; continue; }

  let text;
  try { text = await textOf(buf); }
  catch (e) { console.log(`FAIL ${n} ${c.file} — parser threw: ${e.message}`); fail++; continue; }

  const req = Req.build({ state:'TX', trade:'Roofing', value:'b', tier:'p' });
  const cert = X.fromText(text);
  const res = C.run(cert, req, { now: NOW });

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
  console.log(`${ok ? 'PASS' : 'FAIL'} ${n} ${c.file}` + (problems.length ? '\n      ' + problems.join('\n      ') : ''));
  if (process.env.DUMP) console.log('      --- extracted text ---\n' + text.split('\n').map(l => '      ' + l).join('\n'));
}

console.log(`\n${pass} passed, ${fail} failed, ${skip} skipped, ${REAL.length} cases`);
process.exit(fail ? 1 : 0);
