import { SYNTH, NOW_FOR_TESTS } from './synthetic.mjs';
import * as Req from '../js/engine/requirements.js';
import * as X from '../js/engine/extract.js';
import * as C from '../js/engine/compare.js';

let pass = 0, fail = 0, assertions = 0;

for (const [i, fx] of SYNTH.entries()) {
  const n = i + 1, problems = [];
  const req = Req.build({ state:'TX', trade: fx.trade || 'Roofing', value: fx.val || 'b', tier: fx.tier || 'p' });

  if (fx.expectReqErrors && req.errors.length === 0) problems.push('expected requirement errors, got none');
  if (!fx.expectReqErrors && req.errors.length) problems.push('unexpected requirement errors: ' + req.errors.join(', '));

  const cert = X.fromText(fx.txt);
  const res = C.run(cert, req, { now: NOW_FOR_TESTS });

  if (res.verdict !== fx.exp) problems.push(`verdict ${res.verdict} != ${fx.exp}`);
  for (const [k, v] of Object.entries(fx.want || {})) {
    const got = cert.fields[k]?.value;
    if (String(v) !== String(got)) problems.push(`field ${k}: got ${got}, want ${v}`);
  }
  for (const [id, status] of fx.check || []) {
    if (!res.findings.some(f => f.id === id && f.status === status))
      problems.push(`finding ${id} not ${status}`);
  }
  for (const d of fx.dateErrors || []) {
    if (!cert.dateErrors.some(e => e.field === d.field && e.error === d.error))
      problems.push(`dateError ${d.field}:${d.error} missing`);
  }

  const ok = problems.length === 0;
  ok ? pass++ : (fail++, assertions += problems.length);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${String(n).padStart(2,'0')} ${fx.n}` +
    (problems.length ? '\n      ' + problems.join('\n      ') : ''));
}

console.log(`\n${pass} passed, ${fail} failed, ${assertions} assertion failures, ${SYNTH.length} fixtures`);
process.exit(fail ? 1 : 0);
