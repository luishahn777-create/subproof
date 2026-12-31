import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { jsPDF } from 'jspdf';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as Req from '../js/engine/requirements.js';
import * as X from '../js/engine/extract.js';
import * as C from '../js/engine/compare.js';
import { render } from '../js/report/render.js';
import { buildReportPdfBytes, makeReportFilename } from '../js/report/pdf-export.js';
import { MAX_PDF_BYTES, validatePdfSize, validatePdfBuffer, extractTextFromDoc, DEFAULT_MAX_PAGES } from '../js/io/pdf-core.js';
import {
  DEFAULT_MAX_OCR_PAGES,
  needsOcr,
  markOcrCert,
  computeOcrPagePlan,
  createAbortError
} from '../js/io/ocr-core.js';

const NOW = new Date('2026-12-28T00:00:00Z');
const sampleCertText = () => [
  'CERTIFICATE OF LIABILITY INSURANCE',
  'DATE (MM/DD/YYYY): 03/14/2026',
  'INSURED: Ridgeline Roofing LLC, Tampa FL',
  'INSURER A: Sentinel Casualty Insurance Company',
  'GENERAL LIABILITY',
  'POLICY NUMBER: GL-4471902',
  'EACH OCCURRENCE: $1,000,000',
  'GENERAL AGGREGATE: $2,000,000',
  'GENERAL AGGREGATE IS PER PROJECT',
  'CANCELLATION: 30 DAYS NOTICE',
  'ADDITIONAL INSURED: Y (Form CG 20 10 04/13)',
  'WAIVER OF SUBROGATION: Y',
  'PRIMARY AND NON-CONTRIBUTORY: Y',
  'COMPLETED OPERATIONS: Y',
  'EXPIRATION: 03/14/2027',
  'UMBRELLA / EXCESS LIABILITY',
  'EACH OCCURRENCE: $2,000,000',
  'ADDITIONAL INSURED: Y',
  'EXPIRATION: 04/20/2027',
  'WORKERS COMPENSATION',
  'STATUTORY: Y',
  'EXPIRATION: 05/30/2027',
  'CERTIFICATE HOLDER: Bayshore Development Group LLC'
].join('\n');

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('PASS ' + name);
  } catch (e) {
    failed++;
    console.log('FAIL ' + name + '\n      ' + e.message);
  }
}

await test('OCR detection: flags empty, page-markers-only, and minimal noise text', () => {
  const empty = needsOcr({ text: '', pageCount: 1, pagesProcessed: 1 });
  assert.equal(empty.needsOcr, true);
  assert.equal(empty.reason, 'no_text_layer');

  const markers = needsOcr({ text: '--- PAGE 1 ---\n--- PAGE 2 ---\n   ', pageCount: 2, pagesProcessed: 2 });
  assert.equal(markers.needsOcr, true);
  assert.equal(markers.reason, 'no_text_layer');

  const tiny = needsOcr({ text: '--- PAGE 1 ---\nScan 123', pageCount: 1, pagesProcessed: 1 });
  assert.equal(tiny.needsOcr, true);
  assert.equal(tiny.reason, 'minimal_text_layer');
});

await test('OCR detection: keeps text-based synthetic certificate on PDF.js text path', () => {
  const res = needsOcr({ text: sampleCertText(), pageCount: 1, pagesProcessed: 1 });
  assert.equal(res.needsOcr, false);
  assert.equal(res.reason, 'sufficient_text');
});

await test('OCR detection: keeps all three real sample PDFs on PDF.js text path when present', async () => {
  for (const file of ['r1-insureon.pdf', 'r2-fittsandgoodwin.pdf', 'r3-morenovalley.pdf']) {
    let buf;
    try {
      buf = await readFile(new URL('./pdfs/' + file, import.meta.url));
    } catch {
      continue;
    }
    const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true });
    const doc = await loadingTask.promise;
    try {
      const ex = await extractTextFromDoc(doc, { maxPages: DEFAULT_MAX_PAGES, includePageMarkers: true });
      const cov = needsOcr(ex);
      assert.equal(cov.needsOcr, false, `${file} should not trigger OCR fallback (chars=${cov.chars}, alnum=${cov.alnum})`);
    } finally {
      if (typeof loadingTask.destroy === 'function') await loadingTask.destroy();
      else if (typeof doc.destroy === 'function') await doc.destroy();
    }
  }
});

await test('OCR provenance: downgrades all extracted fields to inferred and preserves unresolved fields', () => {
  const cert = markOcrCert(X.fromText(sampleCertText()), { pagesOcr: 1, meanConfidence: 82 });
  assert.equal(cert.source, 'ocr');
  assert.equal(cert.ocr.used, true);
  assert.equal(cert.ocr.meanConfidence, 82);
  assert.equal(cert.fields.glEach.provenance, 'inferred');
  assert.equal(cert.fields.glEach.confidence, 'medium');
  assert.equal(cert.fields.glEach.source, 'ocr');
  assert.equal(cert.fields.namedInsured.provenance, 'inferred');
  assert.equal(cert.fields.autoCsl.provenance, 'unresolved');
  assert.equal(cert.fields.autoCsl.value, null);

  const lowCert = markOcrCert(X.fromText(sampleCertText()), { pagesOcr: 1, meanConfidence: 41 });
  assert.equal(lowCert.fields.glEach.confidence, 'low');
  assert.equal(lowCert.fields.glEach.provenance, 'inferred');
});

await test('OCR safety: zero verified findings and verdict never verified for OCR-derived certificate', () => {
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const cert = markOcrCert(X.fromText(sampleCertText()), { pagesOcr: 1, meanConfidence: 91 });
  const res = C.run(cert, req, { now: NOW, ocrUsed: true, pageCount: 1, pagesProcessed: 1 });
  assert.notEqual(res.verdict, 'verified');
  assert.equal(res.verdict, 'needs_review');
  assert.ok(res.findings.some(f => f.id === 'ocr' && f.status === 'needs_review' && f.provenance === 'inferred'));
  const verified = res.findings.filter(f => f.status === 'verified');
  assert.equal(verified.length, 0, `expected zero verified findings under OCR, got: ${verified.map(f => f.id).join(', ')}`);

  const html = render(res);
  assert.ok(html.includes('OCR'));
  assert.ok(html.includes('inferred'));
});

await test('OCR safety: namedInsured stays unresolved on blank/boilerplate OCR text', () => {
  const txt = [
    'CERTIFICATE OF LIABILITY INSURANCE',
    'INSURED',
    'INSURER B :',
    "Insured's name and address",
    'GENERAL LIABILITY',
    'EACH OCCURRENCE: $1,000,000',
    'GENERAL AGGREGATE: $2,000,000',
    'EXPIRATION: 03/14/2027',
    'CERTIFICATE HOLDER: City of Moreno Valley'
  ].join('\n');
  const cert = markOcrCert(X.fromText(txt), { pagesOcr: 1, meanConfidence: 70 });
  assert.equal(cert.fields.namedInsured.value, null);
  assert.equal(cert.fields.namedInsured.provenance, 'unresolved');
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const res = C.run(cert, req, { now: NOW, ocrUsed: true });
  assert.equal(res.findings.find(f => f.id === 'named').status, 'missing');
  assert.equal(res.findings.filter(f => f.status === 'verified').length, 0);
});

await test('OCR limits & abort: enforces 10-page OCR cap, 15 MB size limit, PDF signature, and AbortError shape', () => {
  assert.deepEqual(computeOcrPagePlan(4, DEFAULT_MAX_OCR_PAGES), { pageCount: 4, pagesToOcr: 4, ocrTruncated: false });
  assert.deepEqual(computeOcrPagePlan(18, DEFAULT_MAX_OCR_PAGES), { pageCount: 18, pagesToOcr: 10, ocrTruncated: true });
  assert.equal(validatePdfSize(MAX_PDF_BYTES + 1).code, 'file_too_large');
  assert.equal(validatePdfSize(0).code, 'empty_file');
  assert.equal(validatePdfBuffer(new TextEncoder().encode('plain text not pdf')).code, 'invalid_pdf');

  const abortErr = createAbortError();
  assert.equal(abortErr.name, 'AbortError');
  assert.equal(abortErr.code, 'ocr_cancelled');

  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const cert = markOcrCert(X.fromText(sampleCertText()), { pagesOcr: 10, meanConfidence: 75, ocrTruncated: true });
  const res = C.run(cert, req, { now: NOW, truncated: true, ocrTruncated: true, pageCount: 18, pagesProcessed: 10, ocrUsed: true });
  assert.ok(res.findings.some(f => f.id === 'pages' && f.status === 'needs_review' && f.detail.includes('Local OCR')));
});

await test('PDF report export: produces valid multi-section PDF with verdict, provenance, timestamp, OCR note, and disclaimer', async () => {
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const cert = markOcrCert(X.fromText(sampleCertText()), { pagesOcr: 1, meanConfidence: 78 });
  const res = C.run(cert, req, { now: NOW, ocrUsed: true, pageCount: 1, pagesProcessed: 1 });
  const out = buildReportPdfBytes(jsPDF, res, {
    filename: 'scanned-coi.pdf',
    generatedAt: new Date('2026-12-29T12:00:00Z'),
    job: { state: 'TX', trade: 'Roofing', valueLabel: '$100,000 - $1M', tierLabel: 'Tier 1' },
    pageCount: 1,
    pagesProcessed: 1,
    truncated: false,
    ocrUsed: true,
    ocrConfidence: 78
  });
  assert.ok(out.bytes.byteLength > 1000);
  assert.equal(new TextDecoder().decode(out.bytes.subarray(0, 5)), '%PDF-');
  assert.ok(out.filename.endsWith('.pdf'));

  const loadingTask = pdfjs.getDocument({ data: out.bytes, useSystemFonts: true });
  const doc = await loadingTask.promise;
  try {
    const parsed = await extractTextFromDoc(doc, { includePageMarkers: true });
    const t = parsed.text;
    assert.ok(t.includes('SubProof Compliance Report'), 'missing title');
    assert.ok(t.includes('NEEDS HUMAN REVIEW'), 'missing verdict');
    assert.ok(t.includes('2026-12-29T12:00:00.000Z'), 'missing timestamp');
    assert.ok(t.includes('scanned-coi.pdf'), 'missing filename');
    assert.ok(t.includes('Local browser OCR'), 'missing OCR mode');
    assert.ok(t.includes('provenance: inferred'), 'missing provenance');
    assert.ok(t.includes('Limitations & Disclaimer:'), 'missing disclaimer');
    assert.ok(t.includes('not state-specific legal advice'), 'missing legal disclaimer');
  } finally {
    if (typeof loadingTask.destroy === 'function') await loadingTask.destroy();
    else if (typeof doc.destroy === 'function') await doc.destroy();
  }
});

await test('PDF report export: paginates cleanly with many findings and supports rejected documents', async () => {
  const manyFindings = Array.from({ length: 28 }, (_, i) => ({
    id: 'f' + i,
    label: `Sample Finding ${i + 1}`,
    status: 'needs_review',
    detail: 'Human verification required for this extracted line item against the policy endorsement.',
    evidence: 'Sample evidence text',
    basis: 'certificate',
    provenance: 'inferred',
    confidence: 'medium'
  }));
  const multi = buildReportPdfBytes(jsPDF, { verdict: 'needs_review', findings: manyFindings }, {
    filename: 'long-packet.pdf',
    generatedAt: NOW
  });
  assert.ok(multi.pageCount >= 2, `expected multi-page PDF, got ${multi.pageCount}`);
  assert.equal(new TextDecoder().decode(multi.bytes.subarray(0, 5)), '%PDF-');

  const rejected = buildReportPdfBytes(jsPDF, {
    verdict: 'not_a_certificate',
    guard: { m: { heading: false, acord: false }, structural: 0, reasons: ['no certificate heading'] },
    findings: [{ id: 'guard', label: 'Document type', status: 'gap', detail: 'Rejected.', basis: 'certificate', provenance: 'unresolved', confidence: 'none' }]
  }, { filename: 'invoice.pdf', generatedAt: NOW });
  assert.equal(new TextDecoder().decode(rejected.bytes.subarray(0, 5)), '%PDF-');
  assert.ok(makeReportFilename(NOW).startsWith('subproof-report-2026-12-28T'));
});

await test('Self-hosted offline vendor assets exist locally in node_modules', async () => {
  const required = [
    'node_modules/pdfjs-dist/build/pdf.min.mjs',
    'node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
    'node_modules/tesseract.js/dist/tesseract.esm.min.js',
    'node_modules/tesseract.js/dist/worker.min.js',
    'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
    'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js',
    'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
    'node_modules/jspdf/dist/jspdf.umd.min.js'
  ];
  for (const rel of required) {
    const s = await stat(new URL('../' + rel, import.meta.url));
    assert.ok(s.size > 0, `expected non-empty local asset: ${rel}`);
  }
});

await test('Audit: compare.run with ocrUsed=true blocks verified even if caller skipped markOcrCert', () => {
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const cert = X.fromText(sampleCertText());
  const res = C.run(cert, req, { now: NOW, ocrUsed: true });
  assert.equal(res.findings.filter(f => f.status === 'verified').length, 0);
  assert.notEqual(res.verdict, 'verified');
});

await test('Audit: missing/empty provenance on glExp and wcStatus cannot produce verified', () => {
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const cert = X.fromText(sampleCertText());
  cert.fields.glExp.provenance = '';
  cert.fields.wcStatus.provenance = undefined;
  const res = C.run(cert, req, { now: NOW });
  assert.equal(res.findings.find(f => f.id === 'glExp').status, 'needs_review');
  assert.equal(res.findings.find(f => f.id === 'wc').status, 'needs_review');
});

await test('Audit: PDF report escapes parens/backslashes/PDF tokens, handles Invalid Date, bounds lengths, sanitizes filenameOut', async () => {
  const payload = 'Evil (paren) \\backslash /OpenAction /JavaScript /Launch <script>alert(1)</script> ' + 'X'.repeat(2500);
  const out = buildReportPdfBytes(jsPDF, {
    verdict: 'needs_review',
    findings: [{
      id: 'adv',
      label: 'Adversarial (label) \\test',
      status: 'needs_review',
      detail: payload,
      evidence: payload,
      basis: 'certificate',
      provenance: 'inferred',
      confidence: 'low'
    }]
  }, {
    filename: 'evil(1)<script>.pdf',
    filenameOut: '../../bad/name:test?.txt',
    generatedAt: new Date('not-a-valid-date'),
    ocrUsed: true,
    ocrConfidence: 50
  });
  assert.equal(new TextDecoder().decode(out.bytes.subarray(0, 5)), '%PDF-');
  assert.ok(!out.filename.includes('/') && !out.filename.includes('\\') && !out.filename.includes('..'));
  assert.ok(out.filename.endsWith('.pdf'));
  const raw = Buffer.from(out.bytes).toString('latin1');
  assert.ok(raw.includes('\\(paren\\) \\\\backslash /OpenAction'), 'expected escaped literal PDF string');
  for (const tok of ['/JavaScript', '/Launch']) {
    const linesWithTok = raw.split('\n').filter(l => l.includes(tok));
    assert.ok(linesWithTok.every(l => l.trim().startsWith('(') && l.trim().endsWith(') Tj')), `token ${tok} appeared outside a literal text draw operator`);
  }
  const xCount = (raw.match(/X/g) || []).length;
  assert.ok(xCount < 2500, `expected long evidence/detail strings to be truncated cleanly (got ${xCount} Xs)`);
});

await test('Audit: build ZIP manifest includes runtime + vendor/ assets and excludes tests/, node_modules/, and CI files', async () => {
  const src = await readFile(new URL('../scripts/make-zip.mjs', import.meta.url), 'utf8');
  const match = src.match(/const ASSET_MAP = \[([\s\S]*?)\];/);
  assert.ok(match, 'ASSET_MAP list not found in scripts/make-zip.mjs');
  const entries = [...match[1].matchAll(/\[\s*'([^']+)'\s*,/g)].map(m => m[1]);
  assert.ok(!entries.some(e => e.startsWith('tests/')), `ZIP must exclude tests/: ${entries.filter(e => e.startsWith('tests/')).join(', ')}`);
  assert.ok(!entries.some(e => e.startsWith('.github/')), 'ZIP must exclude .github/ test workflow');
  assert.ok(!entries.some(e => e.startsWith('node_modules/')), 'ZIP must exclude node_modules/');
  for (const required of [
    'index.html',
    'server.js',
    'scripts/serve.mjs',
    'package.json',
    'js/io/ocr.js',
    'js/io/ocr-core.js',
    'js/report/pdf-export.js',
    'js/ui/app.js',
    'vendor/pdfjs/pdf.min.mjs',
    'vendor/pdfjs/pdf.worker.min.mjs',
    'vendor/tesseract/tesseract.esm.min.js',
    'vendor/tesseract/worker.min.js',
    'vendor/tesseract-core/tesseract-core-lstm.wasm.js',
    'vendor/tesseract-core/tesseract-core-simd-lstm.wasm.js',
    'vendor/tesseract-core/tesseract-core-relaxedsimd-lstm.wasm.js',
    'vendor/tesseract-lang/eng.traineddata.gz',
    'vendor/jspdf/jspdf.umd.min.js'
  ]) {
    assert.ok(entries.includes(required), `ZIP missing runtime asset: ${required}`);
  }
});

console.log(`\nM2 tests: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
