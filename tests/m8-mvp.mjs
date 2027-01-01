import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { jsPDF } from 'jspdf';
import {
  normalizeVerdictForStorage,
  buildAnalysisSummaryPayload,
  buildReportMetadataPayload,
  buildContractProfilePayload
} from '../js/cloud/schema.js';
import { createDemoClient } from '../js/cloud/demo-store.js';
import { fromText } from '../js/engine/extract.js';
import { build } from '../js/engine/requirements.js';
import { run } from '../js/engine/compare.js';
import { buildReviewChecklistText, render } from '../js/report/render.js';
import { buildReportPdfBytes } from '../js/report/pdf-export.js';

const ROOT = resolve(process.cwd());
let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL: ${name}\n  ${err?.stack || err}`);
  }
}

await test('verdict normalization maps not_compliant to non_compliant without downgrading to needs_review', () => {
  assert.equal(normalizeVerdictForStorage('not_compliant'), 'non_compliant');
  assert.equal(normalizeVerdictForStorage('non_compliant'), 'non_compliant');
  assert.equal(normalizeVerdictForStorage('verified'), 'verified');
  assert.equal(normalizeVerdictForStorage('needs_review'), 'needs_review');
  assert.equal(normalizeVerdictForStorage('not_a_certificate'), 'not_a_certificate');
  assert.equal(normalizeVerdictForStorage('unreadable'), 'needs_review');
  assert.equal(normalizeVerdictForStorage('invalid_requirements'), 'needs_review');
  assert.equal(normalizeVerdictForStorage('unexpected_value'), 'needs_review');

  const summary = buildAnalysisSummaryPayload({
    tenantId: 'ws_owner1',
    projectId: 'proj_1',
    subId: 'sub_1',
    createdBy: 'owner1',
    result: {
      verdict: 'not_compliant',
      findings: [{ status: 'gap', confidence: 'high', provenance: 'extracted' }]
    },
    job: { state: 'TX', trade: 'Roofing', value: 'b', tier: 'p', contractProfile: null },
    pageCount: 1,
    pagesProcessed: 1,
    truncated: false,
    ocrUsed: false,
    ocrConfidence: null,
    createdAt: '2026-12-31T00:00:00.000Z'
  });
  assert.equal(summary.verdict, 'non_compliant');

  const reportMeta = buildReportMetadataPayload({
    tenantId: 'ws_owner1',
    projectId: 'proj_1',
    subId: 'sub_1',
    summaryId: 'sum_1',
    createdBy: 'owner1',
    filename: 'coi-report.pdf',
    reportSizeBytes: 4096,
    pageCount: 1,
    ocrUsed: false,
    verdict: 'not_compliant',
    generatedAt: '2026-12-31T00:00:00.000Z'
  });
  assert.equal(reportMeta.verdict, 'non_compliant');
});

await test('PDF report export prints user-entered contract basis, limits, endorsements, counts, and contract disclaimer', () => {
  const captured = [];
  class FakeDoc {
    constructor() {
      this.page = 1;
      this.pages = 1;
      this.internal = { pageSize: { getWidth: () => 612, getHeight: () => 792 } };
    }
    setFillColor() {}
    setDrawColor() {}
    setFont() {}
    setFontSize() {}
    setTextColor() {}
    rect() {}
    roundedRect() {}
    line() {}
    addPage() { this.pages++; this.page = this.pages; }
    setPage(p) { this.page = p; }
    getNumberOfPages() { return this.pages; }
    splitTextToSize(text) { return [String(text)]; }
    text(str) { captured.push(String(str)); }
    output() { return new ArrayBuffer(16); }
  }

  const contractProfile = buildContractProfilePayload({
    enabled: true,
    source: 'Subcontract Agreement § 12.4',
    effectiveDate: '2026-01-15',
    limits: { glEach: 2000000, glAgg: 4000000, umb: 5000000 },
    endorsements: ['ai', 'wos']
  });

  const sampleResult = {
    verdict: 'not_compliant',
    requirements: {
      basis: 'user_supplied_contract',
      source: contractProfile.source,
      effectiveDate: contractProfile.effectiveDate
    },
    findings: [
      { label: 'GL each occurrence', status: 'gap', basis: 'certificate', provenance: 'extracted', confidence: 'high', detail: 'Limit below contract requirement' },
      { label: 'Workers compensation', status: 'verified', basis: 'certificate', provenance: 'extracted', confidence: 'high', detail: 'Active policy dates' }
    ]
  };

  buildReportPdfBytes(FakeDoc, sampleResult, {
    filename: 'acme-coi.pdf',
    generatedAt: new Date('2026-12-31T00:00:00.000Z'),
    job: { state: 'TX', trade: 'Roofing', valueLabel: '$1M - $5M', tierLabel: 'Tier 1', contractProfile },
    pageCount: 2,
    pagesProcessed: 2,
    truncated: false,
    ocrUsed: false
  });

  const joined = captured.join('\n');
  assert.match(joined, /Verdict: NOT COMPLIANT/);
  assert.match(joined, /User-entered contract terms/);
  assert.match(joined, /Subcontract Agreement/);
  assert.match(joined, /2026-01-15/);
  assert.match(joined, /\$2,000,000/);
  assert.match(joined, /\$4,000,000/);
  assert.match(joined, /\$5,000,000/);
  assert.match(joined, /Additional insured - GL/);
  assert.match(joined, /Waiver of subrogation/);
  assert.match(joined, /Findings summary: 1 verified \| 1 gaps \| 0 expired \| 0 missing \| 0 needs review/);
  assert.match(joined, /entered by the user from a referenced contract/);
  assert.doesNotMatch(joined, /Preliminary requirement thresholds shown are configurable examples only/);

  // Real jsPDF smoke test ensures output is valid PDF bytes
  const realPdf = buildReportPdfBytes(jsPDF, sampleResult, {
    filename: 'acme-coi.pdf',
    generatedAt: new Date('2026-12-31T00:00:00.000Z'),
    job: { state: 'TX', trade: 'Roofing', valueLabel: '$1M - $5M', tierLabel: 'Tier 1', contractProfile },
    pageCount: 2,
    pagesProcessed: 2,
    truncated: false,
    ocrUsed: false
  });
  assert.ok(realPdf.bytes.byteLength > 500, 'PDF bytes should be non-trivial');
  assert.equal(new TextDecoder().decode(realPdf.bytes.slice(0, 5)), '%PDF-');
});

await test('render() escapes untrusted text, handles unknown/non_compliant verdicts, and builds checklist text', () => {
  const result = {
    verdict: 'non_compliant',
    requirements: {
      basis: 'user_supplied_contract',
      source: '<script>alert(1)</script> §9',
      effectiveDate: '2026-03-01'
    },
    findings: [
      { label: 'GL <each>', status: 'gap', basis: 'certificate', provenance: 'extracted', detail: 'Too low', evidence: '<img src=x onerror=1>' },
      { label: 'Endorsement', status: 'needs_review', basis: 'endorsement', provenance: 'inferred', confidence: 'low', detail: 'Check wording' }
    ]
  };
  const html = render(result);
  assert.match(html, /class="verdict v-non">Verdict: NOT COMPLIANT/);
  assert.match(html, /class="summary-counts"/);
  assert.match(html, /<b>1<\/b> gaps/);
  assert.match(html, /<b>1<\/b> review/);
  assert.match(html, /Copy review checklist/);
  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);

  const fallbackHtml = render({ verdict: 'something_new', findings: [] });
  assert.match(fallbackHtml, /class="verdict v-na">Verdict: SOMETHING_NEW/);

  const guardHtml = render({ verdict: 'not_a_certificate', guard: { structural: 0, reasons: ['missing heading'] }, findings: [] });
  assert.match(guardHtml, /anchor=false/);

  const checklist = buildReviewChecklistText(result, { filename: 'sample.pdf', ocrUsed: true });
  assert.match(checklist, /Verdict: NOT COMPLIANT/);
  assert.match(checklist, /OCR note:/);
  assert.match(checklist, /\[GAP\] GL <each>/);
  assert.match(checklist, /\[NEEDS REVIEW\] Endorsement/);
  assert.match(checklist, /Action items requiring follow-up \(2\)/);
});

await test('end-to-end zero-cost Demo Mode workflow preserves not_compliant verdict and stores zero PDF/OCR text', async () => {
  const user = { uid: 'm8_mvp_owner', email: 'm8@example.test', displayName: 'M8 Owner' };
  const demo = createDemoClient(user);
  const ws = await demo.ensureDefaultWorkspace('M8 MVP Workspace');

  const contractProfile = {
    enabled: true,
    source: 'MSA § 8.2 Insurance',
    effectiveDate: '2026-01-01',
    limits: { glEach: 2000000, glAgg: 4000000, umb: 1000000 },
    endorsements: ['ai', 'wos']
  };
  const project = await demo.createProject(ws.tenant.id, {
    name: 'M8 Pilot Roof',
    state: 'TX',
    trade: 'Roofing',
    valueBand: 'b',
    tier: 'p',
    contractProfile
  });
  const sub = await demo.createSubcontractor(ws.tenant.id, project.id, {
    name: 'Apex Roofing LLC',
    trade: 'Roofing',
    tier: 'p'
  });

  const certText = [
    'ACORD 25 (2016/03) CERTIFICATE OF LIABILITY INSURANCE',
    'PRODUCER: Example Insurance Agency',
    'INSURED: Apex Roofing LLC',
    'COMMERCIAL GENERAL LIABILITY',
    'POLICY NUMBER: CGL-99887766',
    'POLICY EFF: 01/01/2026 POLICY EXP: 01/01/2028',
    'EACH OCCURRENCE $1,000,000',
    'GENERAL AGGREGATE $2,000,000',
    'CERTIFICATE HOLDER: General Contractor Corp'
  ].join('\n');

  const job = { state: 'TX', trade: 'Roofing', value: 'b', tier: 'p', contractProfile };
  const req = build(job);
  const result = run(fromText(certText), req, { pageCount: 1, pagesProcessed: 1, truncated: false });
  assert.equal(result.verdict, 'not_compliant');

  const savedSummary = await demo.saveAnalysisSummary({
    tenantId: ws.tenant.id,
    projectId: project.id,
    subId: sub.id,
    result,
    job,
    pageCount: 1,
    pagesProcessed: 1,
    truncated: false,
    ocrUsed: false,
    ocrConfidence: null
  });
  assert.equal(savedSummary.verdict, 'non_compliant', 'must not silently downgrade not_compliant to needs_review');
  assert.equal(savedSummary.contractProfileSnapshot?.source, 'MSA § 8.2 Insurance');

  const subs = await demo.listSubcontractors(ws.tenant.id, project.id);
  assert.equal(subs.find(s => s.id === sub.id)?.latestVerdict, 'non_compliant');

  const pdfOut = buildReportPdfBytes(jsPDF, result, {
    filename: 'apex-coi.pdf',
    generatedAt: new Date(),
    job,
    pageCount: 1,
    pagesProcessed: 1,
    truncated: false,
    ocrUsed: false
  });
  const savedReport = await demo.saveReportMetadata({
    tenantId: ws.tenant.id,
    projectId: project.id,
    subId: sub.id,
    summaryId: savedSummary.id,
    filename: pdfOut.filename,
    reportSizeBytes: pdfOut.bytes.byteLength,
    pageCount: pdfOut.pageCount,
    ocrUsed: false,
    verdict: result.verdict
  });
  assert.equal(savedReport.verdict, 'non_compliant');

  const serialized = JSON.stringify({ savedSummary, savedReport });
  assert.doesNotMatch(serialized, /ACORD 25|CGL-99887766|%PDF-/);
});

await test('index.html, css/app.css, app.js, and workspace.js satisfy M8 accessibility and guard invariants', async () => {
  const html = await readFile(`${ROOT}/index.html`, 'utf8');
  const css = await readFile(`${ROOT}/css/app.css`, 'utf8');
  const appSrc = await readFile(`${ROOT}/js/ui/app.js`, 'utf8');
  const wsSrc = await readFile(`${ROOT}/js/ui/workspace.js`, 'utf8');

  assert.match(html, /id="tab-login"[^>]*aria-selected="true"[^>]*aria-controls="form-login"/);
  assert.match(html, /id="form-login"[^>]*role="tabpanel"[^>]*aria-labelledby="tab-login"/);
  assert.match(html, /id="auth-msg"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(html, /id="ws-msg"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(html, /id="hint"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(html, /id="out"[^>]*aria-live="polite"/);
  assert.match(html, /id="file"[^>]*accept="application\/pdf,\.pdf"/);
  assert.match(html, /id="ws-home-btn"/);

  assert.match(css, /:focus-visible/);
  assert.match(css, /\.summary-counts/);
  assert.match(css, /\.stale-note/);

  assert.match(appSrc, /lastValidatedFile/);
  assert.match(appSrc, /canEnableAnalyse\(\)/);
  assert.match(appSrc, /stale-banner/);
  assert.match(appSrc, /copy-checklist/);
  assert.match(appSrc, /role="progressbar"/);

  assert.match(wsSrc, /refreshTenantData\(\{\s*preserveForm:\s*true\s*\}\)/);
  assert.match(wsSrc, /formatVerdictLabel/);
  assert.match(wsSrc, /buildContractProfilePayload/);
  assert.match(wsSrc, /aria-selected/);
});

console.log(`\nM8 MVP tests: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
