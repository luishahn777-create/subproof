import { SYNTH, NOW_FOR_TESTS } from './synthetic.mjs';
import { build } from '../js/engine/requirements.js';
import { fromText } from '../js/engine/extract.js';
import { run } from '../js/engine/compare.js';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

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
  const doc = await pdfjsLib.getDocument({ data: buf }).promise;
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
};

let pass = 0, fail = 0;
const log = [];

document.getElementById('run').addEventListener('click', async () => {
  for (const [i, fx] of SYNTH.entries()) {
    const n = i + 1, problems = [];
    let verdict = 'error';
    try {
      const text = await fromPdf(toPdf(fx.txt));
      const req = build({ state:'TX', trade: fx.trade || 'Roofing', value: fx.val || 'b', tier: fx.tier || 'p' });
      const cert = fromText(text);
      const res = run(cert, req, { now: NOW_FOR_TESTS });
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
    log.push(`${ok ? 'PASS' : 'FAIL'} ${String(n).padStart(2,'0')} ${fx.n} verdict=${verdict}` +
      (problems.length ? '\n      ' + problems.join('\n      ') : ''));
  }
  document.getElementById('summary').textContent = `${pass} passed, ${fail} failed, ${SYNTH.length} fixtures`;
  document.getElementById('log').textContent = log.join('\n');
});
