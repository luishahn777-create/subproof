import { SYNTH, NOW_FOR_TESTS } from './synthetic.mjs';
import { build } from '../js/engine/requirements.js';
import { fromText } from '../js/engine/extract.js';
import { run } from '../js/engine/compare.js';
import { extractTextFromDoc, DEFAULT_MAX_PAGES } from '../js/io/pdf-core.js';

let pdfjsPromise = null;
async function getPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('/vendor/pdfjs/pdf.min.mjs').then(mod => {
      mod.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
      return mod;
    });
  }
  return pdfjsPromise;
}

const toPdf = text => {
  const doc = new jspdf.jsPDF({ unit: 'pt', format: 'a4' });
  doc.setFont('helvetica', 'normal').setFontSize(8);
  let y = 38;
  text.split('\n').forEach(line => {
    if (y > 800) { doc.addPage(); y = 38; }
    doc.text(line.slice(0, 112), 32, y); y += 10.5;
  });
  return doc.output('arraybuffer');
};

const fromPdf = async buf => {
  const pdfjs = await getPdfjs();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buf) });
  const doc = await loadingTask.promise;
  try {
    return await extractTextFromDoc(doc, { maxPages: DEFAULT_MAX_PAGES, includePageMarkers: true });
  } finally {
    if (typeof loadingTask.destroy === 'function') await loadingTask.destroy();
    else if (doc && typeof doc.destroy === 'function') await doc.destroy();
  }
};

document.getElementById('run').addEventListener('click', async () => {
  let pass = 0, fail = 0;
  const log = [];
  for (const [i, fx] of SYNTH.entries()) {
    const n = i + 1, problems = [];
    let verdict = 'error';
    try {
      const extracted = await fromPdf(toPdf(fx.txt));
      const req = build({ state: 'TX', trade: fx.trade || 'Roofing', value: fx.val || 'b', tier: fx.tier || 'p' });
      const cert = fromText(extracted.text);
      const res = run(cert, req, {
        now: NOW_FOR_TESTS,
        truncated: extracted.truncated,
        pageCount: extracted.pageCount,
        pagesProcessed: extracted.pagesProcessed
      });
      verdict = res.verdict;
      if (res.verdict !== fx.exp) problems.push(`verdict ${res.verdict} != ${fx.exp}`);
      for (const [k, v] of Object.entries(fx.want || {})) {
        const got = cert.fields[k]?.value;
        if (String(v) !== String(got)) problems.push(`field ${k}: got ${got}`);
      }
      for (const [id, status] of fx.check || []) {
        if (!res.findings.some(f => f.id === id && f.status === status))
          problems.push(`finding ${id} not ${status}`);
      }
    } catch (e) { problems.push('exception: ' + e.message); }
    const ok = problems.length === 0;
    ok ? pass++ : fail++;
    log.push(`${ok ? 'PASS' : 'FAIL'} ${String(n).padStart(2, '0')} ${fx.n} verdict=${verdict}` +
      (problems.length ? '\n      ' + problems.join('\n      ') : ''));
  }
  document.getElementById('summary').textContent = `${pass} passed, ${fail} failed, ${SYNTH.length} fixtures`;
  document.getElementById('log').textContent = log.join('\n');
});
