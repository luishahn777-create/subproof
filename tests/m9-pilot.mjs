import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { jsPDF } from 'jspdf';
import {
  buildSupportReport,
  sanitizeSupportText,
  makeSupportFilename
} from '../js/ui/support.js';
import {
  SYNTHETIC_PROJECT_NAME,
  SYNTHETIC_SAMPLES,
  evaluateSyntheticSample,
  seedSyntheticDemo
} from '../js/cloud/synthetic-demo.js';
import { createDemoClient } from '../js/cloud/demo-store.js';
import { buildReportPdfBytes } from '../js/report/pdf-export.js';
import { buildReviewChecklistText, render } from '../js/report/render.js';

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

await test('support report sanitizes emails, phone numbers, PDF headers, control chars, and refuses empty input', () => {
  assert.throws(() => buildSupportReport({ description: '   ' }), /Describe the issue/);

  const redacted = sanitizeSupportText(
    'Contact jane.doe@example.org or (555) 123-4567\u0007\n%PDF-1.7 secret bytes here'
  );
  assert.equal(redacted.redactedCount, 3);
  assert.doesNotMatch(redacted.text, /jane\.doe@example\.org/);
  assert.doesNotMatch(redacted.text, /555.*123.*4567/);
  assert.doesNotMatch(redacted.text, /secret bytes here/);
  assert.match(redacted.text, /\[REDACTED_EMAIL\]/);
  assert.match(redacted.text, /\[REDACTED_PHONE\]/);
  assert.match(redacted.text, /\[REDACTED PDF CONTENT\]/);

  const report = buildSupportReport({
    category: 'finding',
    severity: 'high',
    description: 'Wrong label for test@corp.test on umbrella row',
    steps: '1. Clicked Analyse\n2. Read output',
    includeContext: true,
    context: {
      mode: 'demo',
      view: 'dashboard',
      role: 'owner',
      browserSummary: 'TestBrowser/1.0',
      lastAnalysis: {
        verdict: 'not_compliant',
        basis: 'user_supplied_contract',
        ocrUsed: true,
        pagesProcessed: 2
      },
      // Extra fields must never be leaked into the report
      email: 'should-never-appear@corp.test',
      uid: 'uid_secret_12345'
    },
    now: new Date('2027-01-01T12:00:00.000Z')
  });

  assert.equal(report.filename, 'subproof-issue-report-2027-01-01T12-00-00.txt');
  assert.equal(report.redactedCount, 1);
  assert.match(report.text, /Category: finding/);
  assert.match(report.text, /Severity: high/);
  assert.match(report.text, /Last screening verdict: not_compliant/);
  assert.match(report.text, /Last screening OCR used: yes/);
  assert.doesNotMatch(report.text, /test@corp\.test/);
  assert.doesNotMatch(report.text, /should-never-appear@corp\.test/);
  assert.doesNotMatch(report.text, /uid_secret_12345/);
  assert.doesNotMatch(report.text, /mailto:/i);
  assert.equal(makeSupportFilename(new Date('bad')).startsWith('subproof-issue-report-'), true);
});

await test('synthetic demo samples are 100% fictional and yield expected conservative verdicts', () => {
  assert.equal(SYNTHETIC_SAMPLES.length, 3);

  const pinecrest = evaluateSyntheticSample('pinecrest_umb_gap');
  assert.equal(pinecrest.result.verdict, 'not_compliant');
  assert.ok(pinecrest.result.findings.some(f => f.status === 'gap'));
  assert.match(render(pinecrest.result), /NOT COMPLIANT/);

  const redwood = evaluateSyntheticSample('redwood_ai_review');
  // Certificate Y flag + CG 20 10 mention without attached endorsement page must yield needs_review (never verified, never gap-noise)
  assert.equal(redwood.result.verdict, 'needs_review');
  assert.ok(redwood.result.findings.some(f => f.status === 'needs_review'));
  assert.equal(redwood.result.findings.some(f => f.status === 'gap'), false);

  const cobalt = evaluateSyntheticSample('cobalt_expired');
  assert.equal(cobalt.result.verdict, 'not_compliant');
  assert.ok(cobalt.result.findings.some(f => f.status === 'expired'));

  // Checklist and PDF report generation work end-to-end on synthetic output
  const checklist = buildReviewChecklistText(pinecrest.result, { filename: pinecrest.sample.filename });
  assert.match(checklist, /Verdict: NOT COMPLIANT/);
  const pdf = buildReportPdfBytes(jsPDF, pinecrest.result, {
    filename: pinecrest.sample.filename,
    generatedAt: new Date('2027-01-01T12:00:00.000Z'),
    job: pinecrest.job,
    pageCount: 1,
    pagesProcessed: 1,
    truncated: false,
    ocrUsed: false
  });
  assert.equal(new TextDecoder().decode(pdf.bytes.slice(0, 5)), '%PDF-');
  assert.ok(pdf.bytes.byteLength > 500);
});

await test('synthetic demo seeding is idempotent, stores zero PDF/OCR text, and refuses non-demo clients', async () => {
  await assert.rejects(
    () => seedSyntheticDemo({ mode: 'firebase' }, 'ws_real_tenant'),
    /only be loaded in Local Demo Mode/
  );

  const demo = createDemoClient({ uid: 'm9_demo_owner', email: 'demo@local.invalid', displayName: 'Demo Owner' });
  const ws = await demo.ensureDefaultWorkspace('M9 Fictional Demo');

  const first = await seedSyntheticDemo(demo, ws.tenant.id);
  assert.equal(first.seeded, true);
  assert.equal(first.project.name, SYNTHETIC_PROJECT_NAME);
  assert.equal(first.subcontractors.length, 3);

  const second = await seedSyntheticDemo(demo, ws.tenant.id);
  assert.equal(second.seeded, false);
  assert.equal(second.project.id, first.project.id);
  assert.equal(second.subcontractors.length, 3);

  const projects = await demo.listProjects(ws.tenant.id);
  assert.equal(projects.filter(p => p.name === SYNTHETIC_PROJECT_NAME).length, 1);

  const summaries = await demo.listAnalysisSummaries(ws.tenant.id, { pageSize: 20 });
  assert.equal(summaries.items.length, 3);
  const serialized = JSON.stringify(summaries.items);
  assert.doesNotMatch(serialized, /ACORD 25|SYN-CGL-|SYN-UMB-|SYN-WC-|%PDF-/);

  const subs = await demo.listSubcontractors(ws.tenant.id, first.project.id);
  const verdicts = new Map(subs.map(s => [s.name, s.latestVerdict]));
  assert.equal(verdicts.get('Pinecrest Roofing Co. (Fictional)'), 'non_compliant');
  assert.equal(verdicts.get('Cobalt Concrete LLC (Fictional)'), 'non_compliant');
  assert.notEqual(verdicts.get('Redwood Electrical Group (Fictional)'), 'verified');
});

await test('synthetic demo seeding recovers safely after an interrupted partial attempt', async () => {
  const demo = createDemoClient({ uid: 'm9_retry_owner', email: 'retry@local.invalid', displayName: 'Demo Owner' });
  const ws = await demo.ensureDefaultWorkspace('M9 Retry Demo');
  let failOnce = true;
  const flakyClient = {
    ...demo,
    createSubcontractor: async (...args) => {
      if (failOnce) {
        failOnce = false;
        throw new Error('simulated interruption');
      }
      return demo.createSubcontractor(...args);
    }
  };

  await assert.rejects(
    () => seedSyntheticDemo(flakyClient, ws.tenant.id),
    /simulated interruption/
  );
  const recovered = await seedSyntheticDemo(demo, ws.tenant.id);
  assert.equal(recovered.seeded, true);
  assert.equal(recovered.subcontractors.length, 3);
  const summaries = await demo.listAnalysisSummaries(ws.tenant.id, { pageSize: 20 });
  assert.equal(summaries.items.filter(item => item.projectId === recovered.project.id).length, 3);

  const repeated = await seedSyntheticDemo(demo, ws.tenant.id);
  assert.equal(repeated.seeded, false);
  assert.equal(repeated.subcontractors.length, 3);
  const after = await demo.listAnalysisSummaries(ws.tenant.id, { pageSize: 20 });
  assert.equal(after.items.filter(item => item.projectId === recovered.project.id).length, 3);
});

await test('M9 security, privacy, and UI wiring invariants hold', async () => {
  const supportSrc = await readFile(`${ROOT}/js/ui/support.js`, 'utf8');
  const demoSrc = await readFile(`${ROOT}/js/cloud/synthetic-demo.js`, 'utf8');
  const html = await readFile(`${ROOT}/index.html`, 'utf8');
  const rules = await readFile(`${ROOT}/firestore.rules`, 'utf8');
  const appSrc = await readFile(`${ROOT}/js/ui/app.js`, 'utf8');
  const wsSrc = await readFile(`${ROOT}/js/ui/workspace.js`, 'utf8');

  // No invented emails, mailto links, external network calls, or storage SDKs in new M9 modules
  for (const src of [supportSrc, demoSrc]) {
    assert.doesNotMatch(src, /mailto:/i);
    assert.doesNotMatch(src, /\bfetch\s*\(/);
    assert.doesNotMatch(src, /https?:\/\//i);
    assert.doesNotMatch(src, /@gmail\.com|@outlook\.com|@subproof\./i);
    assert.doesNotMatch(src, /firebase-storage|@aws-sdk\/client-s3|r2\.dev/i);
  }

  // Required UI elements exist with proper privacy/demo gating
  assert.match(html, /id="support-panel"/);
  assert.match(html, /id="support-copy-btn"/);
  assert.match(html, /id="support-download-btn"/);
  assert.match(html, /id="support-status"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(html, /id="ws-demo-tools"[^>]*hidden/);
  assert.match(html, /id="ws-seed-demo-btn"/);
  assert.match(html, /id="demo-run-sample-btn"/);

  assert.match(appSrc, /initSupportPanel/);
  assert.match(appSrc, /applyJobMetaToForm\(evaluated\.job\)/);
  assert.match(appSrc, /ctx\.mode !== 'demo'/);
  assert.match(wsSrc, /demoTools\.hidden = authState\.mode !== 'demo'/);

  // Private document collections remain strictly locked closed
  assert.match(rules, /match \/documents\/\{documentId\}\s*\{\s*allow read, write: if false;/);
  assert.match(rules, /match \/documentUploadIntents\/\{intentId\}\s*\{\s*allow read, write: if false;/);
  assert.match(rules, /match \/documentAuditEvents\/\{eventId\}\s*\{\s*allow read, write: if false;/);
});

console.log(`\nM9 pilot tests: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
