import assert from 'node:assert/strict';
import * as Req from '../js/engine/requirements.js';
import * as X from '../js/engine/extract.js';
import * as C from '../js/engine/compare.js';
import * as Guard from '../js/engine/guard.js';
import { render } from '../js/report/render.js';

const NOW = new Date('2026-12-28T00:00:00Z');
const baseCert = (overrides = {}) => [
  'CERTIFICATE OF LIABILITY INSURANCE',
  'DATE (MM/DD/YYYY): 03/14/2026',
  'INSURED: Ridgeline Roofing LLC, Tampa FL',
  'INSURER A: Sentinel Casualty Insurance Company',
  'GENERAL LIABILITY',
  'POLICY NUMBER: ' + (overrides.glPol || 'GL-4471902'),
  'EACH OCCURRENCE: $1,000,000',
  'GENERAL AGGREGATE: $2,000,000',
  'GENERAL AGGREGATE IS PER PROJECT',
  'CANCELLATION: 30 DAYS NOTICE',
  'ADDITIONAL INSURED: Y (Form CG 20 10 04/13)',
  'WAIVER OF SUBROGATION: Y',
  'PRIMARY AND NON-CONTRIBUTORY: Y',
  'COMPLETED OPERATIONS: Y',
  'EXPIRATION: ' + (overrides.glExp ?? '03/14/2027'),
  'UMBRELLA / EXCESS LIABILITY',
  'EACH OCCURRENCE: $2,000,000',
  'ADDITIONAL INSURED: Y',
  'EXPIRATION: ' + (overrides.umbExp ?? '04/20/2027'),
  'WORKERS COMPENSATION',
  'STATUTORY: Y',
  'EXPIRATION: ' + (overrides.wcExp ?? '05/30/2027'),
  'CERTIFICATE HOLDER: Bayshore Development Group LLC',
  overrides.extra || ''
].join('\n');

let passed = 0, failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('PASS ' + name);
  } catch (e) {
    failed++;
    console.log('FAIL ' + name + '\n      ' + e.message);
  }
}

// 1. nearDate() regression coverage: glExp, umbExp, wcExp valid, invalid, unsupported
test('dates: valid GL, umbrella, and workers comp expiration dates extracted', () => {
  const c = X.fromText(baseCert());
  assert.equal(c.fields.glExp.value?.toISOString().slice(0, 10), '2027-03-14');
  assert.equal(c.fields.umbExp.value?.toISOString().slice(0, 10), '2027-04-20');
  assert.equal(c.fields.wcExp.value?.toISOString().slice(0, 10), '2027-05-30');
  assert.equal(c.dateErrors.length, 0);
});

test('dates: invalid calendar dates detected on GL, umbrella, and WC', () => {
  const c = X.fromText(baseCert({ glExp: '02/31/2027', umbExp: '13/01/2027', wcExp: '04/31/2027' }));
  assert.equal(c.fields.glExp.value, null);
  assert.equal(c.fields.umbExp.value, null);
  assert.equal(c.fields.wcExp.value, null);
  assert.deepEqual(c.dateErrors, [
    { field: 'glExp', error: 'day out of range for month' },
    { field: 'umbExp', error: 'month out of range' },
    { field: 'wcExp', error: 'day out of range for month' }
  ]);
});

test('dates: unsupported ISO formats reported on GL, umbrella, and WC', () => {
  const c = X.fromText(baseCert({ glExp: '2027-03-14', umbExp: '2027-04-20', wcExp: '2027-05-30' }));
  assert.deepEqual(c.dateErrors, [
    { field: 'glExp', error: 'unsupported format' },
    { field: 'umbExp', error: 'unsupported format' },
    { field: 'wcExp', error: 'unsupported format' }
  ]);
});

test('dates: two-digit years parsed on all three lines', () => {
  const c = X.fromText(baseCert({ glExp: '03/14/27', umbExp: '04/20/27', wcExp: '05/30/27' }));
  assert.equal(c.fields.glExp.value?.getFullYear(), 2027);
  assert.equal(c.fields.umbExp.value?.getFullYear(), 2027);
  assert.equal(c.fields.wcExp.value?.getFullYear(), 2027);
  assert.equal(c.dateErrors.length, 0);
});

// 2. aiScheduleName single-line and multiline extraction + certificate-only AI safety
test('aiScheduleName: single-line endorsement schedule', () => {
  const endo = [
    '--- PAGE 2 ---',
    'THIS ENDORSEMENT CHANGES THE POLICY. PLEASE READ IT CAREFULLY.',
    'ADDITIONAL INSURED - OWNERS, LESSEES OR CONTRACTORS - SCHEDULED PERSON OR ORGANIZATION',
    'SCHEDULE',
    'Name Of Additional Insured Person(s) Or Organization(s): Bayshore Development Group LLC',
    'ATTACHED TO AND FORMING A PART OF POLICY NO: GL-4471902'
  ].join('\n');
  const c = X.fromText(baseCert({ extra: endo }));
  assert.equal(c.fields.aiScheduleName.value, 'Bayshore Development Group LLC');
  assert.equal(c.fields.aiNamesHolder.value, 'yes');
  assert.equal(c.fields.aiPolicyMatch.value, 'yes');
});

test('aiScheduleName: multiline endorsement schedule with label wrap', () => {
  const endo = [
    '--- PAGE 2 ---',
    'THIS ENDORSEMENT CHANGES THE POLICY. PLEASE READ IT CAREFULLY.',
    'ADDITIONAL INSURED - OWNERS, LESSEES OR CONTRACTORS - SCHEDULED PERSON OR ORGANIZATION',
    'SCHEDULE',
    'Name Of Additional Insured Person(s)',
    'Or Organization(s):',
    'Bayshore Development Group LLC',
    'ATTACHED TO AND FORMING A PART OF POLICY NO: GL-4471902'
  ].join('\n');
  const c = X.fromText(baseCert({ extra: endo }));
  assert.equal(c.fields.aiScheduleName.value, 'Bayshore Development Group LLC');
  assert.equal(c.fields.aiNamesHolder.value, 'yes');
});

test('aiScheduleName: empty schedule does not capture policy-no line', () => {
  const endo = [
    '--- PAGE 2 ---',
    'THIS ENDORSEMENT CHANGES THE POLICY. PLEASE READ IT CAREFULLY.',
    'ADDITIONAL INSURED - OWNERS, LESSEES OR CONTRACTORS - SCHEDULED PERSON OR ORGANIZATION',
    'SCHEDULE',
    'Name Of Additional Insured Person(s) Or Organization(s):',
    'ATTACHED TO AND FORMING A PART OF POLICY NO: GL-4471902'
  ].join('\n');
  const c = X.fromText(baseCert({ extra: endo }));
  assert.equal(c.fields.aiScheduleName.value, null);
  assert.equal(c.fields.aiNamesHolder.value, 'no');
});

test('aiScheduleName: skips two-column CG 20 10 header to capture name on following line', () => {
  const endo = [
    '--- PAGE 2 ---',
    'THIS ENDORSEMENT CHANGES THE POLICY. PLEASE READ IT CAREFULLY.',
    'ADDITIONAL INSURED - OWNERS, LESSEES OR CONTRACTORS - SCHEDULED PERSON OR ORGANIZATION',
    'SCHEDULE',
    'Name Of Additional Insured Person(s)',
    'Or Organization(s)   Location(s) Of Covered Operations',
    'Bayshore Development Group LLC   Main Street Project',
    'ATTACHED TO AND FORMING A PART OF POLICY NO: GL-4471902'
  ].join('\n');
  const c = X.fromText(baseCert({ extra: endo }));
  assert.equal(c.fields.aiScheduleName.value, 'Bayshore Development Group LLC Main Street Project');
  assert.equal(c.fields.aiNamesHolder.value, 'yes');
});

test('ai safety: matching name + policy on endorsement stays needs_review, never verified', () => {
  const endo = [
    '--- PAGE 2 ---',
    'THIS ENDORSEMENT CHANGES THE POLICY. PLEASE READ IT CAREFULLY.',
    'ADDITIONAL INSURED - OWNERS, LESSEES OR CONTRACTORS - SCHEDULED PERSON OR ORGANIZATION',
    'SCHEDULE',
    'Name Of Additional Insured Person(s) Or Organization(s): Bayshore Development Group LLC',
    'ATTACHED TO AND FORMING A PART OF POLICY NO: GL-4471902'
  ].join('\n');
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const res = C.run(X.fromText(baseCert({ extra: endo })), req, { now: NOW });
  const aiFinding = res.findings.find(f => f.id === 'ai');
  assert.equal(aiFinding.status, 'needs_review');
  assert.equal(res.verdict, 'needs_review');
});

test('ai safety: certificate alone with Y flag and form number stays needs_review', () => {
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const res = C.run(X.fromText(baseCert()), req, { now: NOW });
  const aiFinding = res.findings.find(f => f.id === 'ai');
  assert.equal(aiFinding.status, 'needs_review');
});

// 3. Prototype-chain / invalid trade validation
test('requirements: rejects inherited Object.prototype trade names and invalid inputs', () => {
  for (const bad of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf', '', null, undefined, 123]) {
    const r = Req.build({ state: 'TX', trade: bad, value: 'b', tier: 'p' });
    assert.ok(r.errors.length > 0, `expected error for trade=${String(bad)}`);
    assert.equal(r.limits, null);
  }
  const badInput = Req.build(null);
  assert.ok(badInput.errors.length > 0);
});

// 4. Guard detection: value-before-label positive + negative docs
test('guard: accepts value-before-label certificate layout (L2)', () => {
  const g = Guard.evaluate([
    'certificate of liability insurance',
    'date 03/14/2026',
    'insured: Ridgeline Roofing LLC',
    '$1,000,000 each occurrence',
    '$2,000,000 general aggregate',
    'expiration 03/14/2027',
    'certificate holder: Bayshore Development Group LLC'
  ].join('\n'));
  assert.equal(g.pass, true);
  assert.equal(g.m.limitWithMoney, true);
});

test('guard: rejects negative docs mentioning $ amount before limit phrase without certificate anchor', () => {
  const g1 = Guard.evaluate('Marketing guide: $1,000,000 each occurrence is a common contractor limit.');
  assert.equal(g1.pass, false);
  const g2 = Guard.evaluate('INVOICE #991\nCERTIFICATE HOLDER: Acme LLC\nINSURED: Foo\nAmount due: $2,500,000 each occurrence milestone');
  assert.equal(g2.pass, false);
  const g3 = Guard.evaluate('CERTIFICATE OF LIABILITY INSURANCE\nINSURED: Foo\nNote: see $1,000,000 in brochure');
  assert.equal(g3.pass, false);
});

// 5. Phase 1.1 regressions: value-before-label limits, holder disclaimer skipping, faux-bold schedule cleanup
test('limits: extracts GL each occurrence when $amount appears on standalone preceding line before GENERAL LIABILITY', () => {
  const txt = [
    'CERTIFICATE OF LIABILITY INSURANCE',
    'INSURED: Example Subcontractor LLC',
    'LTR TYPE OF INSURANCE POLICY NUMBER LIMITS',
    '$1,000,000',
    'GENERAL LIABILITY EACH OCCURRENCE',
    'GENERAL AGGREGATE $2,000,000',
    'CERTIFICATE HOLDER: Example GC Inc'
  ].join('\n');
  const c = X.fromText(txt);
  assert.equal(c.fields.glEach.value, 1000000);
  assert.equal(c.fields.glAgg.value, 2000000);
});

test('limits: extracts GL each occurrence when $amount precedes label on same line', () => {
  const txt = [
    'CERTIFICATE OF LIABILITY INSURANCE',
    'INSURED: Example Subcontractor LLC',
    'GENERAL LIABILITY',
    '$1,000,000 EACH OCCURRENCE',
    '$2,000,000 GENERAL AGGREGATE',
    'CERTIFICATE HOLDER: Example GC Inc'
  ].join('\n');
  const c = X.fromText(txt);
  assert.equal(c.fields.glEach.value, 1000000);
  assert.equal(c.fields.glAgg.value, 2000000);
});

test('limits: does not steal unrelated policy limit from earlier section into glEach', () => {
  const txt = [
    'CERTIFICATE OF LIABILITY INSURANCE',
    'INSURED: Example Subcontractor LLC',
    'AUTO LIABILITY COMBINED SINGLE LIMIT $5,000,000',
    'GENERAL LIABILITY',
    'EACH OCCURRENCE $',
    'GENERAL AGGREGATE $2,000,000',
    'CERTIFICATE HOLDER: Example GC Inc'
  ].join('\n');
  const c = X.fromText(txt);
  assert.equal(c.fields.glEach.value, null);
  assert.equal(c.fields.glAgg.value, 2000000);
});

test('holder: skips ACORD disclaimer lines and strips interleaved cancellation text', () => {
  const txt = [
    'CERTIFICATE OF LIABILITY INSURANCE',
    'IMPORTANT: If the certificate holder is an ADDITIONAL INSURED, the policy(ies) must be endorsed.',
    'certificate holder in lieu of such endorsement(s).',
    'INSURED: Example Subcontractor LLC',
    'GENERAL LIABILITY',
    'EACH OCCURRENCE $1,000,000',
    'CERTIFICATE HOLDER CANCELLATION',
    'SHOULD ANY OF THE ABOVE DESCRIBED POLICIES BE CANCELLED BEFORE',
    'THE EXPIRATION DATE THEREOF, NOTICE WILL BE DELIVERED IN Oakridge Construction Co',
    'ACCORDANCE WITH THE POLICY PROVISIONS.'
  ].join('\n');
  const c = X.fromText(txt);
  assert.equal(c.fields.holder.value, 'Oakridge Construction Co');
});

test('aiScheduleName: cleans exact doubled faux-bold text and stray trailing lowercase glyphs', () => {
  const endo = [
    '--- PAGE 2 ---',
    'THIS ENDORSEMENT CHANGES THE POLICY. PLEASE READ IT CAREFULLY.',
    'ADDITIONAL INSURED - OWNERS, LESSEES OR CONTRACTORS - SCHEDULED PERSON OR ORGANIZATION',
    'SCHEDULE',
    'Name Of Additional Insured Person(s)',
    'Or Organization(s) Location(s) Of Covered Operations',
    'Oakridge Construction Co Oakridge Construction Co y y y',
    'ATTACHED TO AND FORMING A PART OF POLICY NO: GL-4471902'
  ].join('\n');
  const c = X.fromText(baseCert({ extra: endo }));
  assert.equal(c.fields.aiScheduleName.value, 'Oakridge Construction Co');
});

test('limits: handles split $ sign with standalone comma amount on immediately preceding line', () => {
  const txt = [
    'CERTIFICATE OF LIABILITY INSURANCE',
    'INSURED: Example Subcontractor LLC',
    'GENERAL LIABILITY',
    'EACH OCCURRENCE $1,000,000',
    '2,000,000',
    'GENERAL AGGREGATE $',
    'CERTIFICATE HOLDER: Example GC Inc'
  ].join('\n');
  const c = X.fromText(txt);
  assert.equal(c.fields.glEach.value, 1000000);
  assert.equal(c.fields.glAgg.value, 2000000);
});

// 6. M1 regressions: Auto Liability, Employers' Liability, effective dates, policy linkage, multi-page packets, provenance, PDF validation
import { MAX_PDF_BYTES, DEFAULT_MAX_PAGES, validatePdfSize, validatePdfBuffer, extractTextFromDoc } from '../js/io/pdf-core.js';

const fullAcord = (extra = '') => [
  'CERTIFICATE OF LIABILITY INSURANCE',
  'DATE (MM/DD/YYYY): 03/14/2026',
  'INSURED: Ridgeline Roofing LLC, Tampa FL',
  'INSURER A: Sentinel Casualty Insurance Company',
  'GENERAL LIABILITY',
  'POLICY NUMBER: GL-4471902',
  'POLICY EFF: 03/14/2026 POLICY EXP: 03/14/2027',
  'EACH OCCURRENCE: $1,000,000',
  'GENERAL AGGREGATE: $2,000,000',
  'AUTOMOBILE LIABILITY',
  'POLICY NUMBER: CA-8891023',
  'POLICY EFF: 01/01/2026 POLICY EXP: 01/01/2027',
  'COMBINED SINGLE LIMIT (Ea accident): $1,000,000',
  'BODILY INJURY (Per person): $500,000',
  'BODILY INJURY (Per accident): $1,000,000',
  'PROPERTY DAMAGE (Per accident): $500,000',
  'UMBRELLA / EXCESS LIABILITY',
  'POLICY NUMBER: UMB-5541200',
  'POLICY EFF: 02/01/2026 POLICY EXP: 02/01/2027',
  'EACH OCCURRENCE: $2,000,000',
  'WORKERS COMPENSATION',
  'STATUTORY: Y',
  'POLICY EFF: 04/01/2026 POLICY EXP: 04/01/2027',
  'EMPLOYERS LIABILITY',
  'E.L. EACH ACCIDENT: $1,000,000',
  'E.L. DISEASE - EA EMPLOYEE: $1,000,000',
  'E.L. DISEASE - POLICY LIMIT: $1,000,000',
  'CERTIFICATE HOLDER: Bayshore Development Group LLC',
  extra
].join('\n');

test('M1 auto: extracts Automobile Liability CSL, BI/PD, policy number, and dates', () => {
  const c = X.fromText(fullAcord());
  assert.equal(c.fields.autoStatus.value, 'present');
  assert.equal(c.fields.autoCsl.value, 1000000);
  assert.equal(c.fields.autoCsl.provenance, 'extracted');
  assert.equal(c.fields.autoBiPerson.value, 500000);
  assert.equal(c.fields.autoBiAccident.value, 1000000);
  assert.equal(c.fields.autoPropertyDamage.value, 500000);
  assert.equal(c.fields.autoPolicy.value, 'CA-8891023');
  assert.equal(c.fields.autoEff.value?.toISOString().slice(0, 10), '2026-01-01');
  assert.equal(c.fields.autoExp.value?.toISOString().slice(0, 10), '2027-01-01');
});

test('M1 employers liability: extracts EL limits with extracted provenance', () => {
  const c = X.fromText(fullAcord());
  assert.equal(c.fields.elStatus.value, 'present');
  assert.equal(c.fields.elEachAccident.value, 1000000);
  assert.equal(c.fields.elDiseaseEmployee.value, 1000000);
  assert.equal(c.fields.elDiseasePolicy.value, 1000000);
  assert.equal(c.fields.elEachAccident.provenance, 'extracted');
});

test('M1 missing auto and EL remain unresolved without fabricating values', () => {
  const c = X.fromText(baseCert());
  assert.equal(c.fields.autoStatus.value, 'absent');
  assert.equal(c.fields.autoCsl.value, null);
  assert.equal(c.fields.autoCsl.provenance, 'unresolved');
  assert.equal(c.fields.elStatus.value, 'absent');
  assert.equal(c.fields.elEachAccident.value, null);
  assert.equal(c.fields.elEachAccident.provenance, 'unresolved');
});

test('M1 effective dates: extracts GL, umbrella, WC, auto effective dates and flags future effective date', () => {
  const c = X.fromText(fullAcord());
  assert.equal(c.fields.glEff.value?.toISOString().slice(0, 10), '2026-03-14');
  assert.equal(c.fields.umbEff.value?.toISOString().slice(0, 10), '2026-02-01');
  assert.equal(c.fields.wcEff.value?.toISOString().slice(0, 10), '2026-04-01');

  const futureTxt = fullAcord().replace('POLICY EFF: 03/14/2026', 'POLICY EFF: 06/01/2027');
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const res = C.run(X.fromText(futureTxt), req, { now: NOW });
  assert.ok(res.findings.some(f => f.id === 'glEff' && f.status === 'needs_review'));
});

test('M1 policy linkage: rejects placeholder Policy Number and links page-header endorsement policy as inferred', () => {
  const placeholder = fullAcord().replace('POLICY NUMBER: GL-4471902', 'POLICY NUMBER: Policy Number');
  const cp = X.fromText(placeholder);
  assert.equal(cp.fields.glPolicy.value, null);
  assert.equal(cp.fields.glPolicy.provenance, 'unresolved');

  const headerEndo = [
    '--- PAGE 2 ---',
    'POLICY NUMBER: GL-4471902 COMMERCIAL GENERAL LIABILITY',
    'CG 20 10 04 13',
    'THIS ENDORSEMENT CHANGES THE POLICY. PLEASE READ IT CAREFULLY.',
    'ADDITIONAL INSURED - OWNERS, LESSEES OR CONTRACTORS - SCHEDULED PERSON OR ORGANIZATION',
    'Name Of Additional Insured Person(s) Or Organization(s): Bayshore Development Group LLC'
  ].join('\n');
  const c = X.fromText(fullAcord(headerEndo));
  assert.equal(c.fields.glPolicy.value, 'GL-4471902');
  assert.equal(c.fields.aiEndoPolicy.value, 'GL-4471902');
  assert.equal(c.fields.aiEndoPolicy.provenance, 'inferred');
  assert.equal(c.fields.aiPolicyMatch.value, 'yes');
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const res = C.run(c, req, { now: NOW });
  assert.equal(res.findings.find(f => f.id === 'ai').status, 'needs_review');
});

test('M1 multi-page endorsement packet selects matching endorsement block and records count', () => {
  const multi = [
    '--- PAGE 2 ---',
    'THIS ENDORSEMENT CHANGES THE POLICY.',
    'ADDITIONAL INSURED - OWNERS, LESSEES OR CONTRACTORS - SCHEDULED PERSON OR ORGANIZATION',
    'Name Of Additional Insured Person(s) Or Organization(s): Unrelated Owner LLC',
    'POLICY NO: GL-9999999',
    '--- PAGE 3 ---',
    'THIS ENDORSEMENT CHANGES THE POLICY.',
    'ADDITIONAL INSURED - OWNERS, LESSEES OR CONTRACTORS - SCHEDULED PERSON OR ORGANIZATION',
    'Name Of Additional Insured Person(s) Or Organization(s): Bayshore Development Group LLC',
    'POLICY NO: GL-4471902'
  ].join('\n');
  const c = X.fromText(fullAcord(multi));
  assert.equal(c.fields.aiEndorsementCount.value, 2);
  assert.equal(c.fields.aiScheduleName.value, 'Bayshore Development Group LLC');
  assert.equal(c.fields.aiNamesHolder.value, 'yes');
  assert.equal(c.fields.aiPolicyMatch.value, 'yes');
});

test('M1 provenance invariant: inferred limit cannot become verified coverage', () => {
  const txt = [
    'CERTIFICATE OF LIABILITY INSURANCE',
    'INSURED: Example Subcontractor LLC',
    'LTR TYPE OF INSURANCE POLICY NUMBER LIMITS',
    '$1,000,000',
    'GENERAL LIABILITY EACH OCCURRENCE',
    'GENERAL AGGREGATE $2,000,000',
    'EXPIRATION: 03/14/2027',
    'CERTIFICATE HOLDER: Example GC Inc'
  ].join('\n');
  const cert = X.fromText(txt);
  assert.equal(cert.fields.glEach.provenance, 'inferred');
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const res = C.run(cert, req, { now: NOW });
  assert.equal(res.findings.find(f => f.id === 'glEach').status, 'needs_review');
});

test('M1 PDF validation: enforces 15 MB size limit, rejects empty and non-PDF files', () => {
  assert.equal(validatePdfSize(0).ok, false);
  assert.equal(validatePdfSize(MAX_PDF_BYTES).ok, true);
  assert.equal(validatePdfSize(MAX_PDF_BYTES + 1).code, 'file_too_large');
  assert.equal(validatePdfBuffer(new TextEncoder().encode('hello world')).code, 'invalid_pdf');
  assert.equal(validatePdfBuffer(new TextEncoder().encode('%PDF-1.7\nbody')).ok, true);
});

const asyncTests = [];
function asyncTest(name, fn) { asyncTests.push({ name, fn }); }

asyncTest('M1 multi-page processing: reads >10 pages without silent truncation and flags >50 page packets', async () => {
  const makeDoc = numPages => ({
    numPages,
    getPage: async i => ({
      getTextContent: async () => ({ items: [{ str: `PAGE_TEXT_${i}`, transform: [1, 0, 0, 1, 10, 700] }] }),
      cleanup: () => {}
    })
  });
  const r15 = await extractTextFromDoc(makeDoc(15), { maxPages: DEFAULT_MAX_PAGES });
  assert.equal(r15.pageCount, 15);
  assert.equal(r15.pagesProcessed, 15);
  assert.equal(r15.truncated, false);
  assert.ok(r15.text.includes('PAGE_TEXT_15'));

  const r55 = await extractTextFromDoc(makeDoc(55), { maxPages: DEFAULT_MAX_PAGES });
  assert.equal(r55.pageCount, 55);
  assert.equal(r55.pagesProcessed, 50);
  assert.equal(r55.truncated, true);
  assert.ok(!r55.text.includes('PAGE_TEXT_51'));

  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const res = C.run(X.fromText(baseCert()), req, { now: NOW, truncated: true, pageCount: 55, pagesProcessed: 50 });
  assert.ok(res.findings.some(f => f.id === 'pages' && f.status === 'needs_review'));
});

asyncTest('M1 corrupted PDF bytes are rejected cleanly by pdfjs-dist', async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const corrupt = new TextEncoder().encode('%PDF-1.7\nnot a real pdf structure %%%%EOF');
  assert.equal(validatePdfBuffer(corrupt).ok, true);
  let threw = false;
  try {
    await pdfjs.getDocument({ data: corrupt }).promise;
  } catch {
    threw = true;
  }
  assert.equal(threw, true);
});

// 7. namedInsured boilerplate rejection (r3-morenovalley.pdf 'INSURER B :.' defect)
test('namedInsured: rejects exact r3 defect "INSURER B :." on same line and next line', () => {
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const variants = [
    baseCert().replace('INSURED: Ridgeline Roofing LLC, Tampa FL', 'INSURED INSURER B :.'),
    baseCert().replace('INSURED: Ridgeline Roofing LLC, Tampa FL', 'INSURED: INSURER B :.'),
    baseCert().replace('INSURED: Ridgeline Roofing LLC, Tampa FL', 'INSURED\nINSURER B :.')
  ];
  for (const txt of variants) {
    const cert = X.fromText(txt);
    assert.equal(cert.fields.namedInsured.value, null);
    assert.equal(cert.fields.namedInsured.provenance, 'unresolved');
    assert.equal(cert.fields.namedInsured.confidence, 'none');
    const res = C.run(cert, req, { now: NOW });
    const named = res.findings.find(f => f.id === 'named');
    assert.equal(named.status, 'missing');
    assert.equal(named.provenance, 'unresolved');
    assert.notEqual(named.status, 'verified');
    assert.equal(res.verdict, 'not_compliant');
  }
});

test('namedInsured: rejects insurer/header/label boilerplate and punctuation-only lines', () => {
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const badValues = [
    'INSURER A:',
    'INSURER B',
    'INSURER B : Travelers',
    'INSURER(S) AFFORDING COVERAGE',
    'NAIC #12345',
    'NAIC: 12345',
    'NAIC',
    'NAME AND ADDRESS',
    "INSURED'S NAME AND ADDRESS",
    'PRODUCER: Harbor Risk Partners',
    'PRODUCER',
    'CONTACT: Jane Doe',
    'PHONE (AC, No, Ext): 555-0100',
    'CERTIFICATE HOLDER',
    'COVERAGES',
    'DESCRIPTION OF OPERATIONS',
    'Acme Roofing INSURER B :.',
    ':.',
    '---'
  ];
  for (const bad of badValues) {
    const txt = baseCert().replace('INSURED: Ridgeline Roofing LLC, Tampa FL', 'INSURED: ' + bad);
    const cert = X.fromText(txt);
    assert.equal(cert.fields.namedInsured.value, null, `expected null for "${bad}", got "${cert.fields.namedInsured.value}"`);
    assert.equal(cert.fields.namedInsured.provenance, 'unresolved');
    const named = C.run(cert, req, { now: NOW }).findings.find(f => f.id === 'named');
    assert.notEqual(named.status, 'verified', `boilerplate "${bad}" must never be verified`);
  }
});

test('namedInsured: skips boilerplate INSURED header row when a valid INSURED line follows', () => {
  const txt = baseCert().replace(
    'INSURED: Ridgeline Roofing LLC, Tampa FL',
    'INSURED INSURER B :.\nINSURED: Ridgeline Roofing LLC, Tampa FL'
  );
  const cert = X.fromText(txt);
  assert.equal(cert.fields.namedInsured.value, 'Ridgeline Roofing LLC, Tampa FL');
  assert.equal(cert.fields.namedInsured.provenance, 'extracted');
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const named = C.run(cert, req, { now: NOW }).findings.find(f => f.id === 'named');
  assert.equal(named.status, 'verified');
});

test('namedInsured: preserves legitimate insured names including words like Insurer or Producer', () => {
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const goodNames = [
    'Ridgeline Roofing LLC, Tampa FL',
    'A & B Construction Co.',
    'Insurer Services LLC',
    'Producer Packaging Corp',
    'NAIC Solutions LLC',
    'Contact Design Build LLC',
    "O'Brien & Sons LLC"
  ];
  for (const name of goodNames) {
    const cert = X.fromText(baseCert().replace('INSURED: Ridgeline Roofing LLC, Tampa FL', 'INSURED: ' + name));
    assert.equal(cert.fields.namedInsured.value, name);
    assert.equal(cert.fields.namedInsured.provenance, 'extracted');
    const named = C.run(cert, req, { now: NOW }).findings.find(f => f.id === 'named');
    assert.equal(named.status, 'verified', `legitimate name "${name}" should verify when holder differs`);
  }
});

test('namedInsured compare guard: rejects boilerplate and never verifies inferred/unresolved/low-confidence values', () => {
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });

  const forged = X.fromText(baseCert());
  forged.fields.namedInsured = { value: 'INSURER B :.', confidence: 'high', evidence: 'INSURER B :.', provenance: 'extracted' };
  const forgedNamed = C.run(forged, req, { now: NOW }).findings.find(f => f.id === 'named');
  assert.equal(forgedNamed.status, 'needs_review');
  assert.equal(forgedNamed.provenance, 'unresolved');

  const inferred = X.fromText(baseCert());
  inferred.fields.namedInsured = { value: 'Ridgeline Roofing LLC', confidence: 'medium', evidence: 'Ridgeline Roofing LLC', provenance: 'inferred' };
  const inferredNamed = C.run(inferred, req, { now: NOW }).findings.find(f => f.id === 'named');
  assert.equal(inferredNamed.status, 'needs_review');
  assert.equal(inferredNamed.provenance, 'inferred');

  const unresolved = X.fromText(baseCert());
  unresolved.fields.namedInsured = { value: 'Ridgeline Roofing LLC', confidence: 'low', evidence: 'Ridgeline Roofing LLC', provenance: 'unresolved' };
  const unresolvedNamed = C.run(unresolved, req, { now: NOW }).findings.find(f => f.id === 'named');
  assert.equal(unresolvedNamed.status, 'missing');
  assert.equal(unresolvedNamed.provenance, 'unresolved');
});

test('namedInsured: does not match lowercase endorsement prose like r3 CG 20 10 clause', () => {
  const txt = [
    'CERTIFICATE OF LIABILITY INSURANCE',
    'INSURED',
    'INSURER B :',
    "Insured's name and address",
    'GENERAL LIABILITY',
    'EACH OCCURRENCE: $1,000,000',
    'GENERAL AGGREGATE: $2,000,000',
    'CERTIFICATE HOLDER: City of Moreno Valley',
    '--- PAGE 2 ---',
    'THIS ENDORSEMENT CHANGES THE POLICY. PLEASE READ IT CAREFULLY.',
    '1. The insurance afforded to such additional',
    'insured only applies to the extent permitted by',
    'law; and'
  ].join('\n');
  const cert = X.fromText(txt);
  assert.equal(cert.fields.namedInsured.value, null);
  assert.equal(cert.fields.namedInsured.provenance, 'unresolved');
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const named = C.run(cert, req, { now: NOW }).findings.find(f => f.id === 'named');
  assert.equal(named.status, 'missing');
  assert.equal(named.provenance, 'unresolved');
});

test('namedInsured: exact r1/r2/r3 sample-PDF snippets stay unresolved (no producer, insurer, or placeholder capture)', () => {
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const snippets = [
    // r1-insureon.pdf (lines 21-31)
    [
      'CERTIFICATE OF LIABILITY INSURANCE',
      'Insureon, Division of Specialty Program Group, LLC',
      'NAIC # INSURER(S) AFFORDING COVERAGE',
      '203 N. LaSalle Street, 20th Floor, Chicago, IL 60601',
      'INSURER A :',
      'INSURED',
      'INSURER B :',
      'INSURER C :',
      'GENERAL LIABILITY',
      'EACH OCCURRENCE: $1,000,000',
      'CERTIFICATE HOLDER: SAMPLE'
    ].join('\n'),
    // r2-fittsandgoodwin.pdf (lines 21-26)
    [
      'CERTIFICATE OF LIABILITY INSURANCE',
      'INSURER(S) AFFORDING COVERAGE   NAIC#',
      'INSURED INSURER A : XYZ Insurance Company   NAIC Number',
      'Subcontractor ABC INSURER B : ABC Insurance Company   NAIC Number',
      'Street or PO Box',
      'INSURER C :',
      'City, State ZIP',
      'GENERAL LIABILITY',
      'EACH OCCURRENCE: $1,000,000',
      'CERTIFICATE HOLDER: Fitts & Goodwin, Inc.'
    ].join('\n'),
    // r3-morenovalley.pdf (page 1 lines 25-33 + page 6 line 292 + page 7 line 334)
    [
      'CERTIFICATE OF LIABILITY INSURANCE',
      'INSURER A :',
      'Insert Insurer name',
      'INSURED',
      'INSURER B :',
      'INSURER C :',
      "Insured's name and address",
      'INSURER D :',
      'GENERAL LIABILITY',
      'EACH OCCURRENCE: $1,000,000',
      'CERTIFICATE HOLDER: City of Moreno Valley',
      '--- PAGE 6 ---',
      'THIS ENDORSEMENT CHANGES THE POLICY. PLEASE READ IT CAREFULLY.',
      'Named Insured:',
      'Endorsement Effective Date:',
      '--- PAGE 7 ---',
      'NAMED INSURED:',
      'MP M'
    ].join('\n')
  ];
  for (const txt of snippets) {
    const cert = X.fromText(txt);
    assert.equal(cert.fields.namedInsured.value, null);
    assert.equal(cert.fields.namedInsured.provenance, 'unresolved');
    const named = C.run(cert, req, { now: NOW }).findings.find(f => f.id === 'named');
    assert.equal(named.status, 'missing');
    assert.equal(named.provenance, 'unresolved');
  }
});

test('namedInsured: accepts legitimate ACORD INSURED line variants (no colon, tight colon, mixed/lower case with colon)', () => {
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const cases = [
    ['INSURED Acme Mechanical LLC', 'Acme Mechanical LLC'],
    ['INSURED:Acme Mechanical LLC', 'Acme Mechanical LLC'],
    ['Insured: Acme Mechanical LLC', 'Acme Mechanical LLC'],
    ['insured: Acme Mechanical LLC', 'Acme Mechanical LLC']
  ];
  for (const [line, expected] of cases) {
    const txt = baseCert().replace('INSURED: Ridgeline Roofing LLC, Tampa FL', line);
    const cert = X.fromText(txt);
    assert.equal(cert.fields.namedInsured.value, expected, `failed for "${line}"`);
    assert.equal(cert.fields.namedInsured.provenance, 'extracted');
    const named = C.run(cert, req, { now: NOW }).findings.find(f => f.id === 'named');
    assert.equal(named.status, 'verified');
  }
});

test('namedInsured: rejects lowercase prose on page 1 without colon', () => {
  const txt = baseCert().replace(
    'INSURED: Ridgeline Roofing LLC, Tampa FL',
    'insured only applies to the extent permitted by'
  );
  const cert = X.fromText(txt);
  assert.equal(cert.fields.namedInsured.value, null);
  assert.equal(cert.fields.namedInsured.provenance, 'unresolved');
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const named = C.run(cert, req, { now: NOW }).findings.find(f => f.id === 'named');
  assert.equal(named.status, 'missing');
});

for (const t of asyncTests) {
  try {
    await t.fn();
    passed++;
    console.log('PASS ' + t.name);
  } catch (e) {
    failed++;
    console.log('FAIL ' + t.name + '\n      ' + e.message);
  }
}





// Manual contract profile: explicit user-entered values only; never infer legal thresholds.
test('contract requirements: accepts sourced user-entered limits and explicit endorsements', () => {
  const req = Req.build({
    state: 'CA', trade: 'Roofing', value: 'b', tier: 'p',
    contractProfile: {
      enabled: true, source: 'Agreement § 12.4', effectiveDate: '2026-01-01',
      limits: { glEach: 2000000, glAgg: 4000000, umb: 3000000 },
      endorsements: ['ai', 'wos', 'pnc', 'co']
    }
  });
  assert.equal(req.errors.length, 0);
  assert.deepEqual(req.limits, { glEach: 2000000, glAgg: 4000000, umb: 3000000 });
  assert.deepEqual(req.endorsements.map(x => x.id), ['ai', 'wos', 'pnc', 'co']);
  assert.equal(req.metadata.basis, 'user_supplied_contract');
  assert.equal(req.metadata.source, 'Agreement § 12.4');
  assert.equal(req.metadata.jurisdictionApplied, false);
});

test('contract requirements: rejects missing source, invalid limits, and unknown endorsement ids', () => {
  const invalid = Req.build({
    state: 'TX', trade: 'Roofing', value: 'b', tier: 'p',
    contractProfile: {
      enabled: true, source: '', limits: { glEach: 0, glAgg: 'x', umb: -1 },
      endorsements: ['invented']
    }
  });
  assert.ok(invalid.errors.length >= 4);
  assert.equal(invalid.limits, null);
});

test('contract requirements: invalid profile never falls back to illustrative thresholds', () => {
  const invalid = Req.build({
    state: 'TX', trade: 'Roofing', value: 'b', tier: 'p',
    contractProfile: { enabled: true, source: 'Contract § 8', limits: { glEach: '', glAgg: '', umb: 0 }, endorsements: [] }
  });
  assert.ok(invalid.errors.length > 0);
  assert.equal(invalid.metadata.basis, 'user_supplied_contract');
  assert.equal(invalid.limits, null);
});


test('contract requirements: rejects impossible effective dates', () => {
  const invalid = Req.build({
    state: 'TX', trade: 'Roofing', value: 'b', tier: 'p',
    contractProfile: {
      enabled: true, source: 'Contract § 8', effectiveDate: '2026-02-31',
      limits: { glEach: 1000000, glAgg: 2000000, umb: 0 }, endorsements: []
    }
  });
  assert.ok(invalid.errors.some(error => error.includes('real date')));
  assert.equal(invalid.limits, null);
});

test('contract requirements: umbrella AI is checked only when explicitly required', () => {
  const req = Req.build({
    state: 'TX', trade: 'Electrical', value: 'b', tier: 'p',
    contractProfile: {
      enabled: true, source: 'Agreement § 9', limits: { glEach: 1000000, glAgg: 2000000, umb: 2000000 },
      endorsements: ['ai']
    }
  });
  assert.equal(req.errors.length, 0);
  assert.ok(!req.endorsements.some(e => e.id === 'ai_umb'));
  const res = C.run(X.fromText(baseCert()), req, { now: NOW });
  assert.ok(!res.findings.some(f => f.id === 'ai_umb'));
  assert.ok(!res.findings.some(f => f.id === 'ai'));
  assert.ok(!res.findings.some(f => f.id === 'wc'));
});

test('contract requirements: user-supplied basis is clearly disclosed in report', () => {
  const req = Req.build({
    state: 'NY', trade: 'Electrical', value: 'b', tier: 'p',
    contractProfile: {
      enabled: true, source: 'Subcontract § 14.2', effectiveDate: '2026-01-01',
      limits: { glEach: 1000000, glAgg: 2000000, umb: 0 }, endorsements: ['ai']
    }
  });
  const result = C.run(X.fromText(baseCert()), req, { now: NOW });
    const html = render(result);
  assert.ok(html.includes('User-entered contract requirements'));
  assert.ok(html.includes('Subcontract § 14.2'));
  assert.ok(html.includes('not independently checked'));
});

// 7. Requirement provenance: selected state is recorded but never represented as applied law.
test('requirements: marks generated thresholds as illustrative and state rules unapplied', () => {
  const req = Req.build({ state: 'CA', trade: 'Roofing', value: 'b', tier: 'p' });
  assert.equal(req.metadata.basis, 'illustrative_example');
  assert.equal(req.metadata.jurisdiction, 'CA');
  assert.equal(req.metadata.jurisdictionApplied, false);
  assert.equal(req.metadata.source, null);
  assert.equal(req.metadata.effectiveDate, null);
});
console.log(`\nRegressions: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
