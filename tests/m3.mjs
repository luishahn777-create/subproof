import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import * as Req from '../js/engine/requirements.js';
import * as X from '../js/engine/extract.js';
import * as C from '../js/engine/compare.js';
import { markOcrCert } from '../js/io/ocr-core.js';
import {
  AUTH_STATUS,
  createInitialAuthState,
  isDashboardAllowed,
  reduceAuthState,
  resolveProtectedRoute
} from '../js/cloud/auth-state.js';
import {
  ALLOWED_ROLES,
  ALLOWED_STATES,
  ASSIGNABLE_MEMBER_ROLES,
  JOB_SUMMARY_KEYS,
  METRICS_KEYS,
  REVIEW_TASK_KEYS,
  ALLOWED_REVIEW_TASK_CATEGORIES,
  ALLOWED_REVIEW_TASK_STATUSES,
  ALLOWED_REVIEW_TASK_PRIORITIES,
  PROJECT_KEYS,
  REPORT_META_KEYS,
  SUB_KEYS,
  SUMMARY_KEYS,
  TENANT_KEYS,
  TENANT_USER_KEYS,
  assertNoForbiddenDocumentContent,
  buildAnalysisSummaryPayload,
  buildContractProfilePayload,
  buildProjectPayload,
  buildReportMetadataPayload,
  buildReviewTaskPayload,
  buildReviewTaskUpdatePayload,
  buildSubcontractorPayload,
  buildTenantPayload,
  buildTenantUserPayload,
  deriveDefaultTenantId,
  isRealFirebaseConfig,
  isValidId,
  sanitizeFilenameForMeta
} from '../js/cloud/schema.js';
import { createDemoClient } from '../js/cloud/demo-store.js';
import { getProjectJobSettings } from '../js/ui/workspace.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const NOW_DATE = new Date('2026-12-29T12:00:00Z');
const TS = { _methodName: 'serverTimestamp' };

const sampleCertText = [
  'CERTIFICATE OF LIABILITY INSURANCE',
  'DATE (MM/DD/YYYY): 03/14/2026',
  'INSURED: Ridgeline Roofing LLC, Tampa FL',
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

await test('M3 auth: state transitions and protected-dashboard redirect', () => {
  let state = createInitialAuthState();
  assert.equal(state.status, AUTH_STATUS.INITIALIZING);
  assert.equal(resolveProtectedRoute(state, '#/dashboard').view, 'loading');
  assert.equal(isDashboardAllowed(state), false);

  // Unauthenticated redirect from #/dashboard -> #/login
  state = reduceAuthState(state, { type: 'AUTH_USER', user: null });
  assert.equal(state.status, AUTH_STATUS.UNAUTHENTICATED);
  assert.equal(isDashboardAllowed(state), false);
  const redirDash = resolveProtectedRoute(state, '#/dashboard');
  assert.deepEqual(redirDash, { view: 'auth', hash: '#/login', redirect: true });

  // Preserves #/signup and #/reset for unauthenticated users
  assert.deepEqual(resolveProtectedRoute(state, '#/signup'), { view: 'auth', hash: '#/signup', redirect: false });
  assert.deepEqual(resolveProtectedRoute(state, '#/reset'), { view: 'auth', hash: '#/reset', redirect: false });
  // #/workspace redirects to #/login when unauthenticated
  assert.deepEqual(resolveProtectedRoute(state, '#/workspace'), { view: 'auth', hash: '#/login', redirect: true });

  // Authenticated unverified user enters dashboard with needsEmailVerification=true
  state = reduceAuthState(state, {
    type: 'AUTH_USER',
    user: { uid: 'uid_abc123', email: 'a@example.com', displayName: 'Alice', emailVerified: false }
  });
  assert.equal(state.status, AUTH_STATUS.AUTHENTICATED);
  assert.equal(state.needsEmailVerification, true);
  assert.equal(isDashboardAllowed(state), true);
  assert.deepEqual(resolveProtectedRoute(state, '#/login'), { view: 'dashboard', hash: '#/dashboard', redirect: true });
  assert.deepEqual(resolveProtectedRoute(state, '#/workspace'), { view: 'dashboard', hash: '#/dashboard', redirect: true });

  // Verified user clears needsEmailVerification
  state = reduceAuthState(state, {
    type: 'AUTH_USER',
    user: { uid: 'uid_abc123', email: 'a@example.com', displayName: 'Alice', emailVerified: true }
  });
  assert.equal(state.needsEmailVerification, false);

  // Sign out redirects protected dashboard back to login
  state = reduceAuthState(state, { type: 'SIGN_OUT' });
  assert.equal(state.status, AUTH_STATUS.UNAUTHENTICATED);
  assert.equal(state.user, null);
  assert.deepEqual(resolveProtectedRoute(state, '#/dashboard'), { view: 'auth', hash: '#/login', redirect: true });

  // Local Demo Mode fallback transitions cleanly
  state = reduceAuthState(state, { type: 'ENTER_DEMO', reason: 'offline' });
  assert.equal(state.status, AUTH_STATUS.DEMO);
  assert.equal(state.mode, 'demo');
  assert.equal(isDashboardAllowed(state), true);
  assert.equal(resolveProtectedRoute(state, '#/login').view, 'dashboard');
});

await test('M3 config: real AI Studio firebase-applet-config.json present and valid', async () => {
  const cfg = JSON.parse(await readFile(`${ROOT}/firebase-applet-config.json`, 'utf8'));
  assert.equal(isRealFirebaseConfig(cfg), true, 'firebase-applet-config.json must contain real non-placeholder values');
  assert.equal(cfg.projectId, 'gen-lang-client-0775253430');
  assert.ok(cfg.firestoreDatabaseId && cfg.firestoreDatabaseId !== '(default)', 'must use explicit firestoreDatabaseId');
  assert.equal(isRealFirebaseConfig({ projectId: 'placeholder', apiKey: 'TODO', appId: 'x', authDomain: 'y', firestoreDatabaseId: 'z' }), false);
});

await test('M3 schema: ID hardening, role allowlists, and strict key validation', () => {
  assert.equal(isValidId('ws_abc-123_XYZ'), true);
  assert.equal(isValidId('../evil'), false);
  assert.equal(isValidId('has space'), false);
  assert.equal(isValidId('a'.repeat(129)), false);
  assert.equal(deriveDefaultTenantId('user123'), 'ws_user123');

  assert.equal(ALLOWED_ROLES.includes('admin'), false, 'admin role must never be allowed');
  assert.deepEqual(ASSIGNABLE_MEMBER_ROLES, ['member', 'viewer'], 'owners cannot assign owner/admin via member management');

  assert.throws(() => buildTenantUserPayload({
    userId: 'u1', tenantId: 'ws_u1', role: 'admin', isActive: true, createdAt: TS, updatedAt: TS
  }));

  const tenant = buildTenantPayload({ name: 'Acme GC', ownerId: 'u1', createdAt: TS, updatedAt: TS });
  assert.deepEqual(Object.keys(tenant).sort(), [...TENANT_KEYS].sort());

  const user = buildTenantUserPayload({ userId: 'u1', tenantId: 'ws_u1', displayName: 'Alice', email: 'a@b.co', role: 'owner', createdAt: TS, updatedAt: TS });
  assert.deepEqual(Object.keys(user).sort(), [...TENANT_USER_KEYS].sort());

  const project = buildProjectPayload({ tenantId: 'ws_u1', name: 'Job 1', state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p', createdBy: 'u1', createdAt: TS, updatedAt: TS });
  assert.deepEqual(Object.keys(project).sort(), [...PROJECT_KEYS].sort());

  const sub = buildSubcontractorPayload({ tenantId: 'ws_u1', projectId: 'p1', name: 'Sub 1', trade: 'Roofing', tier: 'p', createdBy: 'u1', createdAt: TS, updatedAt: TS });
  assert.deepEqual(Object.keys(sub).sort(), [...SUB_KEYS].sort());
});

await test('M3 project selection: restores all saved job settings from the selected project', () => {
  assert.deepEqual(getProjectJobSettings({
    state: 'CA', trade: 'Electrical', valueBand: 'c', tier: 's'
  }), { state: 'CA', trade: 'Electrical', value: 'c', tier: 's' });
  assert.deepEqual(getProjectJobSettings({
    state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p'
  }), { state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  assert.equal(getProjectJobSettings(null), null);
});

await test('M6.2 project location metadata supports all 50 states and DC while legal research remains limited', () => {
  const expectedStates = ["AL","AK","AZ","AR","CA","CO","CT","DE","DC","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY"];
  assert.deepEqual(ALLOWED_STATES, expectedStates);
  for (const state of expectedStates) {
    const project = buildProjectPayload({
      tenantId: 'ws_u1', name: 'State Scope Job', state, trade: 'Roofing',
      valueBand: 'b', tier: 'p', createdBy: 'u1', createdAt: TS, updatedAt: TS
    });
    assert.equal(project.state, state);
  }
  assert.throws(() => buildProjectPayload({
    tenantId: 'ws_u1', name: 'Unsupported State', state: 'XX', trade: 'Roofing',
    valueBand: 'b', tier: 'p', createdBy: 'u1', createdAt: TS, updatedAt: TS
  }), /Invalid state/);
  assert.deepEqual(getProjectJobSettings({
    state: 'VA', trade: 'Concrete', valueBand: 'c', tier: 's'
  }), { state: 'VA', trade: 'Concrete', value: 'c', tier: 's' });
});

await test('M3 project contract profile: strict validation and durable tenant-scoped demo persistence', async () => {
  const owner = createDemoClient({ uid: 'contract_owner_1', email: 'contract@example.com', displayName: 'Contract Owner' });
  const ws = await owner.ensureDefaultWorkspace('Contract Workspace');
  const project = await owner.createProject(ws.tenant.id, { name: 'Contract Job', state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p' });
  const profile = { enabled: true, source: 'Agreement Section 12.4', effectiveDate: '2026-11-01', limits: { glEach: 1000000, glAgg: 2000000, umb: 3000000 }, endorsements: ['ai', 'wos', 'pnc'] };
  const createdWithProfile = await owner.createProject(ws.tenant.id, { name: 'Preconfigured Job', state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p', contractProfile: profile });
  assert.deepEqual(createdWithProfile.contractProfile, profile, 'new projects must persist contract settings at creation');
  assert.deepEqual(buildContractProfilePayload(profile), profile);
  assert.equal(buildContractProfilePayload(null), null);
  assert.throws(() => buildContractProfilePayload({ ...profile, source: '' }));
  assert.throws(() => buildContractProfilePayload({ ...profile, effectiveDate: '2026-02-31' }));
  assert.throws(() => buildContractProfilePayload({ ...profile, endorsements: ['admin'] }));
  await owner.saveProjectContractRequirements(ws.tenant.id, project.id, profile);
  const reopened = createDemoClient({ uid: 'contract_owner_1', email: 'contract@example.com', displayName: 'Contract Owner' });
  const projects = await reopened.listProjects(ws.tenant.id);
  assert.deepEqual(projects.find(p => p.id === project.id).contractProfile, profile, 'profile must survive client recreation/reload');
  const outsider = createDemoClient({ uid: 'contract_outsider_1', email: 'outsider@example.com' });
  await assert.rejects(() => outsider.saveProjectContractRequirements(ws.tenant.id, project.id, profile));
});
await test('M3 data minimization: analysisSummaries stores ONLY verdict, confidence, and counts (never PDFs or OCR text)', () => {
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const cert = markOcrCert(X.fromText(sampleCertText), { pagesOcr: 1, meanConfidence: 81 });
  const result = C.run(cert, req, { now: NOW_DATE, ocrUsed: true, pageCount: 1, pagesProcessed: 1 });

  const summary = buildAnalysisSummaryPayload({
    tenantId: 'ws_u1',
    projectId: 'proj_1',
    subId: 'sub_1',
    createdBy: 'u1',
    result,
    job: { state: 'TX', trade: 'Roofing', value: 'b', tier: 'p', contractProfile: { enabled: true, source: 'Agreement Section 12.4', effectiveDate: '2026-11-01', limits: { glEach: 1000000, glAgg: 2000000, umb: 3000000 }, endorsements: ['ai', 'wos'] } },
    pageCount: 1,
    pagesProcessed: 1,
    truncated: false,
    ocrUsed: true,
    ocrConfidence: 81,
    createdAt: TS
  });

  assert.deepEqual(Object.keys(summary).sort(), [...SUMMARY_KEYS].sort());
  assert.deepEqual(Object.keys(summary.metrics).sort(), [...METRICS_KEYS].sort());
  assert.deepEqual(Object.keys(summary.jobSummary).sort(), [...JOB_SUMMARY_KEYS].sort());
  assert.deepEqual(summary.contractProfileSnapshot, { enabled: true, source: 'Agreement Section 12.4', effectiveDate: '2026-11-01', limits: { glEach: 1000000, glAgg: 2000000, umb: 3000000 }, endorsements: ['ai', 'wos'] });
  assert.equal(summary.ocrUsed, true);
  assert.equal(summary.ocrMeanConfidence, 81);
  assert.notEqual(summary.verdict, 'verified', 'OCR summary must never be verified');
  assert.equal(summary.confidence, 'medium');

  const serialized = JSON.stringify(summary);
  assert.equal(serialized.includes('Ridgeline Roofing'), false, 'extracted insured name must not leak into summary');
  assert.equal(serialized.includes('GL-4471902'), false, 'policy number must not leak into summary');
  assert.equal(serialized.includes('Bayshore Development'), false, 'certificate holder must not leak into summary');
  assert.equal(serialized.includes('%PDF-'), false);
});

await test('M3 data minimization: reportMetadata sanitizes filename and rejects PDF/OCR/binary payloads', () => {
  const meta = buildReportMetadataPayload({
    tenantId: 'ws_u1',
    projectId: 'proj_1',
    subId: 'sub_1',
    summaryId: 'sum_1',
    createdBy: 'u1',
    filename: '../../evil/dir/coi(1)<script>.pdf',
    reportSizeBytes: 18432,
    pageCount: 2,
    ocrUsed: true,
    verdict: 'needs_review',
    generatedAt: TS
  });
  assert.deepEqual(Object.keys(meta).sort(), [...REPORT_META_KEYS].sort());
  assert.equal(meta.filename.includes('/'), false);
  assert.equal(meta.filename.includes('..'), false);
  assert.equal(meta.filename.includes('<'), false);
  assert.equal(sanitizeFilenameForMeta('../../'), 'subproof-report.pdf');

  // Dirty payloads must all throw
  for (const bad of [
    { ocrText: 'SECRET' },
    { rawText: 'SECRET' },
    { pdfBytes: new Uint8Array([37, 80, 68, 70]) },
    { pdfBase64: 'JVBERi0xLjY=' },
    { findings: [{ detail: 'leak' }] },
    { evidence: 'POLICY 123' },
    { note: '%PDF-1.6 binary header' },
    { note: '   %PDF-1.6 binary header' },
    { note: 'data:application/pdf;base64,AAAA' },
    { note: '\n data:application/pdf;base64,AAAA' },
    { buf: new ArrayBuffer(8) },
    { _methodName: 'fake', ocrText: 'SECRET' },
    { _methodName: 'serverTimestamp', ocrText: 'SECRET' },
    { _methodName: 'serverTimestamp', pdfBase64: 'JVBERi0xLjY=' }
  ]) {
    assert.throws(() => assertNoForbiddenDocumentContent(bad), `expected forbidden payload to throw: ${Object.keys(bad).join(',')}`);
  }
  // Legitimate serverTimestamp sentinel must still be allowed
  assert.doesNotThrow(() => assertNoForbiddenDocumentContent({ _methodName: 'serverTimestamp' }));
});

await test('M3 tenant isolation & RBAC in Local Demo Store (owner/member/viewer/inactive)', async () => {
  const owner = createDemoClient({ uid: 'owner_1', email: 'owner@example.com', displayName: 'Owner' });
  const ws = await owner.ensureDefaultWorkspace('Owner WS');
  const tid = ws.tenant.id;
  const proj = await owner.createProject(tid, { name: 'Alpha', state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p' });
  const sub = await owner.createSubcontractor(tid, proj.id, { name: 'Sub A', trade: 'Roofing', tier: 'p' });

  // Owner cannot assign 'owner' or 'admin' via addMember or overwrite self
  await assert.rejects(() => owner.addMember(tid, { userId: 'u2', email: 'u2@x.com', displayName: 'U2', role: 'owner' }));
  await assert.rejects(() => owner.addMember(tid, { userId: 'u2', email: 'u2@x.com', displayName: 'U2', role: 'admin' }));
  await assert.rejects(() => owner.addMember(tid, { userId: 'owner_1', email: 'owner@example.com', displayName: 'Owner', role: 'member' }));

  // Owner adds viewer + member
  await owner.addMember(tid, { userId: 'viewer_1', email: 'v@x.com', displayName: 'Viewer', role: 'viewer' });
  await owner.addMember(tid, { userId: 'member_1', email: 'm@x.com', displayName: 'Member', role: 'member' });
  await owner.updateProjectAccess(tid, proj.id, ['owner_1', 'viewer_1', 'member_1']);

  // Outsider has ZERO access to owner's tenant
  const outsider = createDemoClient({ uid: 'outsider_9', email: 'out@example.com', displayName: 'Out' });
  assert.equal(await outsider.loadWorkspace(tid), null);
  assert.deepEqual(await outsider.listProjects(tid), []);
  await assert.rejects(() => outsider.listMembers(tid));
  await assert.rejects(() => outsider.createProject(tid, { name: 'Hack', state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p' }));

  // Viewer can read tenant projects/subs but CANNOT create or manage members
  const viewer = createDemoClient({ uid: 'viewer_1', email: 'v@x.com', displayName: 'Viewer' });
  assert.equal((await viewer.listProjects(tid)).length, 1);
  await assert.rejects(() => viewer.listMembers(tid));
  await assert.rejects(() => viewer.createProject(tid, { name: 'Nope', state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p' }));

  // Member can save summary & report metadata — without leaking raw text passed in extra props
  const member = createDemoClient({ uid: 'member_1', email: 'm@x.com', displayName: 'Member' });
  const req = Req.build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
  const result = C.run(X.fromText(sampleCertText), req, { now: NOW_DATE });

  // Reject orphaned summary/report targeting a missing subcontractor
  await assert.rejects(() => member.saveAnalysisSummary({
    tenantId: tid, projectId: proj.id, subId: 'missing_sub',
    result, job: { state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' },
    pageCount: 1, pagesProcessed: 1, ocrUsed: false
  }));
  await assert.rejects(() => member.saveReportMetadata({
    tenantId: tid, projectId: proj.id, subId: 'missing_sub', summaryId: '',
    filename: 'report.pdf', reportSizeBytes: 12345, pageCount: 1, ocrUsed: false, verdict: result.verdict
  }));

  const savedSum = await member.saveAnalysisSummary({
    tenantId: tid, projectId: proj.id, subId: sub.id,
    result, job: { state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' },
    pageCount: 1, pagesProcessed: 1, ocrUsed: false, ocrText: 'SHOULD_BE_DROPPED', rawText: 'SECRET'
  });
  assert.equal('ocrText' in savedSum, false);
  assert.equal('rawText' in savedSum, false);
  assert.equal(JSON.stringify(savedSum).includes('SECRET'), false);

  const savedRpt = await member.saveReportMetadata({
    tenantId: tid, projectId: proj.id, subId: sub.id, summaryId: savedSum.id,
    filename: 'report.pdf', reportSizeBytes: 12345, pageCount: 1, ocrUsed: false, verdict: result.verdict,
    pdfBase64: 'SHOULD_BE_DROPPED'
  });
  assert.equal('pdfBase64' in savedRpt, false);

  // Manual review tasks store only short workflow metadata; project members can update, viewers can only read.
  const reviewTask = await member.createReviewTask(tid, proj.id, sub.id, {
    category: 'endorsement_review', title: 'Confirm AI endorsement copy', priority: 'high',
    ocrText: 'SHOULD_BE_DROPPED'
  });
  assert.equal(reviewTask.status, 'open');
  assert.equal(reviewTask.priority, 'high');
  assert.equal('ocrText' in reviewTask, false);
  assert.equal((await member.listReviewTasks(tid, proj.id, sub.id)).length, 1);
  await member.updateReviewTask(tid, proj.id, reviewTask.id, { status: 'in_review' });
  assert.equal((await member.listReviewTasks(tid, proj.id, sub.id))[0].status, 'in_review');
  assert.equal((await viewer.listReviewTasks(tid, proj.id, sub.id)).length, 1);
  await assert.rejects(() => viewer.updateReviewTask(tid, proj.id, reviewTask.id, { status: 'resolved' }));
  assert.deepEqual(await outsider.listReviewTasks(tid, proj.id, sub.id), []);
  await assert.rejects(() => outsider.createReviewTask(tid, proj.id, sub.id, { category: 'other', title: 'Unauthorized' }));
  await assert.rejects(() => member.createReviewTask(tid, proj.id, 'missing_sub', { category: 'other', title: 'Orphan task' }));

  // Reject cross-tenant summaryId reference in saveReportMetadata
  const otherOwner = createDemoClient({ uid: 'owner_2', email: 'owner2@example.com', displayName: 'Owner 2' });
  const ws2 = await otherOwner.ensureDefaultWorkspace('Owner 2 WS');
  const p2 = await otherOwner.createProject(ws2.tenant.id, { name: 'Beta', state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p' });
  const s2 = await otherOwner.createSubcontractor(ws2.tenant.id, p2.id, { name: 'Sub B', trade: 'Roofing', tier: 'p' });
  await assert.rejects(() => otherOwner.saveReportMetadata({
    tenantId: ws2.tenant.id, projectId: p2.id, subId: s2.id, summaryId: savedSum.id,
    filename: 'cross.pdf', reportSizeBytes: 1000, pageCount: 1, ocrUsed: false, verdict: result.verdict
  }));

  // Deactivating member immediately revokes access
  await owner.updateMember(tid, 'member_1', { isActive: false });
  assert.equal(await member.loadWorkspace(tid), null);
  assert.deepEqual(await member.listProjects(tid), []);
  await assert.rejects(() => member.createProject(tid, { name: 'Revoked', state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p' }));

  // Unassigned member cannot update contract requirements, read history, or link cross-project summaryId
  await owner.addMember(tid, { userId: 'member_2', email: 'm2@x.com', displayName: 'Member 2', role: 'member' });
  const projB = await owner.createProject(tid, { name: 'Gamma', state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p' });
  const subB = await owner.createSubcontractor(tid, projB.id, { name: 'Sub C', trade: 'Roofing', tier: 'p' });
  const member2 = createDemoClient({ uid: 'member_2', email: 'm2@x.com', displayName: 'Member 2' });
  await assert.rejects(() => member2.saveProjectContractRequirements(tid, proj.id, {
    enabled: true, source: 'Agreement 1.1', effectiveDate: '2026-11-01',
    limits: { glEach: 1000000, glAgg: 2000000, umb: 0 }, endorsements: ['ai']
  }));
  const unassignedHist = await member2.listAnalysisSummaries(tid, { projectIds: [proj.id] });
  assert.equal(unassignedHist.items.length, 0);
  const unassignedAllHist = await member2.listAnalysisSummaries(tid, { projectIds: null });
  assert.equal(unassignedAllHist.items.length, 0);
  await owner.updateProjectAccess(tid, projB.id, ['owner_1', 'member_2']);
  await assert.rejects(() => member2.saveReportMetadata({
    tenantId: tid, projectId: projB.id, subId: subB.id, summaryId: savedSum.id,
    filename: 'cross-proj.pdf', reportSizeBytes: 1000, pageCount: 1, ocrUsed: false, verdict: result.verdict
  }));
});

await test('M7 manual review task schema is strict, bounded, and metadata-only', () => {
  const task = buildReviewTaskPayload({
    tenantId: 'ws_u1', projectId: 'proj_1', subId: 'sub_1',
    category: 'endorsement_review', title: 'Confirm AI endorsement copy',
    createdBy: 'u1', createdAt: TS, updatedAt: TS,
    ocrText: 'SHOULD_BE_DROPPED', pdfBase64: 'SHOULD_BE_DROPPED'
  });
  assert.equal(task.status, 'open');
  assert.equal(task.priority, 'normal');
  assert.deepEqual(Object.keys(task).sort(), [...REVIEW_TASK_KEYS].sort());
  assert.equal('ocrText' in task, false);
  assert.equal('pdfBase64' in task, false);
  assert.equal(ALLOWED_REVIEW_TASK_CATEGORIES.length, 6);
  assert.deepEqual(ALLOWED_REVIEW_TASK_STATUSES, ['open', 'in_review', 'blocked', 'resolved']);
  assert.deepEqual(ALLOWED_REVIEW_TASK_PRIORITIES, ['low', 'normal', 'high']);
  assert.deepEqual(buildReviewTaskUpdatePayload({ status: 'resolved', priority: 'high' }), { status: 'resolved', priority: 'high' });
  assert.throws(() => buildReviewTaskPayload({
    tenantId: 'ws_u1', projectId: 'proj_1', subId: 'sub_1',
    category: 'unknown', title: 'Task', createdBy: 'u1', createdAt: TS, updatedAt: TS
  }), /Invalid review task category/);
  assert.throws(() => buildReviewTaskPayload({
    tenantId: 'ws_u1', projectId: 'proj_1', subId: 'sub_1',
    category: 'other', title: 'Task', status: 'pass', createdBy: 'u1', createdAt: TS, updatedAt: TS
  }), /Invalid review task status/);
  assert.throws(() => buildReviewTaskPayload({
    tenantId: 'ws_u1', projectId: 'proj_1', subId: 'sub_1',
    category: 'other', title: ' ', createdBy: 'u1', createdAt: TS, updatedAt: TS
  }), /title is required/);
  assert.throws(() => buildReviewTaskUpdatePayload({ ocrText: 'no', status: 'resolved' }), /unsupported fields/);
  assert.throws(() => buildReviewTaskUpdatePayload({ status: 'pass' }), /Invalid review task status/);
});

await test('M3 firestore.rules: enforces default deny, exact collections, active members, no self-owner/admin, immutability, and schema sync', async () => {
  const rules = await readFile(`${ROOT}/firestore.rules`, 'utf8');
  const bp = JSON.parse(await readFile(`${ROOT}/firebase-blueprint.json`, 'utf8'));

  assert.ok(rules.includes("rules_version = '2';"));
  assert.ok(rules.includes('match /{document=**} {\n      allow read, write: if false;\n    }'), 'missing default deny catch-all');
  assert.ok(rules.includes('request.auth.token.email_verified == true'), 'missing email_verified check');
  assert.ok(rules.includes('isActive == true'), 'missing active membership check');
  assert.ok(rules.includes("role in ['owner', 'member', 'viewer']"), 'role enum missing or allows admin');
  assert.equal(rules.includes("'admin'"), false, 'admin role must not exist in rules');
  assert.ok(rules.includes('!exists(tenantPath(tenantId))'), 'missing atomic new-tenant guard for initial owner');
  assert.ok(rules.includes('existsAfter(tenantPath(tenantId))'), 'missing atomic tenant existsAfter guard');
  assert.ok(rules.includes('existsAfter(memberPath(tenantId, request.auth.uid))'), 'missing atomic owner member existsAfter guard');
  assert.ok(rules.includes("incoming().role in ['member', 'viewer']"), 'owner member add/update must forbid assigning owner/admin');
  assert.ok(rules.includes('allow update: if false;'), 'analysisSummaries/reportMetadata must be immutable');
  assert.ok(rules.includes('request.time'), 'must enforce server timestamp request.time');

  // Verify every blueprint collection exists in firestore.rules
  for (const path of Object.keys(bp.firestore)) {
    const seg = path.split('/').filter(Boolean).pop();
    assert.ok(rules.includes(seg), `missing blueprint path segment ${seg} in firestore.rules`);
  }

  assert.ok(rules.includes('getAfter(memberPath(tenantId, request.auth.uid)).data.tenantId == tenantId'), 'missing atomic owner member tenantId check');

  // Verify every blueprint entity key list matches schema.js and firestore.rules hasOnly allowlist
  const expectedKeysByEntity = [
    ['Tenant', 'isValidTenant', TENANT_KEYS],
    ['TenantUser', 'isValidTenantUser', TENANT_USER_KEYS],
    ['Project', 'isValidProject', PROJECT_KEYS],
    ['Subcontractor', 'isValidSubcontractor', SUB_KEYS],
    ['AnalysisSummary', 'isValidAnalysisSummary', SUMMARY_KEYS],
    ['ReportMetadata', 'isValidReportMetadata', REPORT_META_KEYS],
    ['ReviewTask', 'isValidReviewTask', REVIEW_TASK_KEYS]
  ];
  for (const [entityName, helperName, keys] of expectedKeysByEntity) {
    assert.deepEqual(Object.keys(bp.entities[entityName].properties).sort(), [...keys].sort(), `${entityName} blueprint keys drifted from schema.js`);
    const fnMatch = rules.match(new RegExp(`function ${helperName}\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n    \\}`));
    assert.ok(fnMatch, `missing ${helperName} in firestore.rules`);
    const hasOnlyMatch = fnMatch[1].match(/\.keys\(\)\.hasOnly\(\[([^\]]+)\]\)/);
    assert.ok(hasOnlyMatch, `missing hasOnly in ${helperName}`);
    const ruleKeys = [...hasOnlyMatch[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
    assert.deepEqual(ruleKeys.sort(), [...keys].sort(), `${helperName} hasOnly keys drifted from schema.js`);
  }

  // Verify nested map allowlists in rules match schema.js
  for (const [helperName, keys] of [['isValidMetricsMap', METRICS_KEYS], ['isValidJobSummaryMap', JOB_SUMMARY_KEYS]]) {
    const fnMatch = rules.match(new RegExp(`function ${helperName}\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n    \\}`));
    assert.ok(fnMatch, `missing ${helperName}`);
    const hasOnlyMatch = fnMatch[1].match(/\.keys\(\)\.hasOnly\(\[([^\]]+)\]\)/);
    assert.ok(hasOnlyMatch, `missing hasOnly in ${helperName}`);
    const ruleKeys = [...hasOnlyMatch[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
    assert.deepEqual(ruleKeys.sort(), [...keys].sort(), `${helperName} keys drifted from schema.js`);
  }

  // Verify firebase-client.js passes cfg.firestoreDatabaseId explicitly
  const fbSrc = await readFile(`${ROOT}/js/cloud/firebase-client.js`, 'utf8');
  assert.ok(fbSrc.includes('getFirestore(app, cfg.firestoreDatabaseId)'), 'firebase-client must pass explicit firestoreDatabaseId');
  assert.equal(/getFirestore\([^)]*['"]\(default\)['"]\)/.test(fbSrc), false, 'firebase-client must never use (default) DB');

  // Verify zero Firebase Storage / Admin SDK usage anywhere in app code
  for (const rel of ['js/cloud/firebase-client.js', 'js/cloud/schema.js', 'js/cloud/demo-store.js', 'js/ui/workspace.js', 'js/ui/app.js']) {
    const src = await readFile(`${ROOT}/${rel}`, 'utf8');
    assert.equal(/firebase\/storage|firebase-storage|firebase-admin/i.test(src), false, `forbidden Storage/Admin import in ${rel}`);
  }

  // PR #16 project-scoped security invariants + expression-budget guards
  assert.ok(rules.includes('existingData.assignedUserIds is list'), 'projects update must require existing assignedUserIds for non-owner editors');
  assert.ok(rules.includes('request.auth.uid in existingData.assignedUserIds'), 'projects update must verify requester is assigned');
  assert.ok(rules.includes('request.auth.uid in resource.data.assignedUserIds'), 'projects list must enforce assignedUserIds for non-owners');
  assert.ok(rules.includes('isTenantOwner(tenantId)\n            || request.auth.uid in resource.data.assignedUserIds'), 'projects list must preserve owner access including legacy records');
  assert.ok(rules.includes('function summaryMatchesReport(') && rules.includes('s.tenantId == tid') && rules.includes('s.projectId == pid') && rules.includes('s.subId == subId'), 'reportMetadata create must enforce same tenantId, projectId, and subId on summaryId');
  assert.ok(rules.includes('function canEditProject(tid, pid)'), 'write rules must use single-pass canEditProject helper to avoid 1000-expression limit');
  assert.equal(/match \/analysisSummaries\/\{id\}[\s\S]*?allow create:[\s\S]*?isTenantEditor\(/.test(rules), false, 'analysisSummaries create must not stack isTenantEditor on top of canEditProject');
  assert.equal(/match \/reportMetadata\/\{id\}[\s\S]*?allow create:[\s\S]*?isTenantEditor\(/.test(rules), false, 'reportMetadata create must not stack isTenantEditor on top of canEditProject');
  assert.equal(fbSrc.includes("where('projectId', 'in',"), false, 'firebase-client must use per-project equality queries instead of `in` for rules-provable history queries');
  assert.ok(/\bisValidId\b/.test(fbSrc.split('from \'./schema.js\'')[0]), 'firebase-client must import isValidId from schema.js');
});

await test('M3 integration: all ES module imports resolve to real exports and all UI element IDs exist', async () => {
  const { dirname } = await import('node:path');
  const m3Files = ['js/cloud/schema.js', 'js/cloud/auth-state.js', 'js/cloud/demo-store.js', 'js/cloud/firebase-client.js', 'js/ui/workspace.js', 'js/ui/app.js'];
  const exportMap = new Map();
  for (const rel of m3Files) {
    const src = await readFile(`${ROOT}/${rel}`, 'utf8');
    const ex = new Set();
    for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z0-9_]+)/g)) ex.add(m[1]);
    for (const m of src.matchAll(/export\s*\{([^}]+)\}/g)) {
      for (const part of m[1].split(',')) {
        const name = part.trim().split(/\s+as\s+/).pop()?.trim();
        if (name) ex.add(name);
      }
    }
    exportMap.set(resolve(ROOT, rel), ex);
  }
  for (const rel of m3Files) {
    const full = resolve(ROOT, rel);
    const src = await readFile(full, 'utf8');
    for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"](\.[^'"]+)['"]/g)) {
      const target = resolve(dirname(full), m[2]);
      if (!exportMap.has(target)) continue; // non-M3 module verified by browser/node
      const ex = exportMap.get(target);
      for (const item of m[1].split(',')) {
        const name = item.trim().split(/\s+as\s+/)[0]?.trim();
        assert.ok(ex.has(name), `broken import "${name}" in ${rel} from ${m[2]}`);
      }
    }
  }

  // Verify every static ID referenced by workspace.js exists in index.html
  const html = await readFile(`${ROOT}/index.html`, 'utf8');
  const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
  const wsSrc = await readFile(`${ROOT}/js/ui/workspace.js`, 'utf8');
  for (const m of wsSrc.matchAll(/\$\('([^']+)'\)/g)) {
    assert.ok(htmlIds.has(m[1]), `workspace.js references missing HTML element ID: #${m[1]}`);
  }

  // Confirm unused import residue removed
  assert.equal(/\bAUTH_STATUS\b/.test(wsSrc), false, 'unused AUTH_STATUS import should be removed from workspace.js');
});

await test('M3 history retrieval: cursor pagination returns every tenant record newest-first', async () => {
  const fbSrc = await readFile(`${ROOT}/js/cloud/firebase-client.js`, 'utf8');
  const demoSrc = await readFile(`${ROOT}/js/cloud/demo-store.js`, 'utf8');
  const workspaceSrc = await readFile(`${ROOT}/js/ui/workspace.js`, 'utf8');
  const firebaseConfig = JSON.parse(await readFile(`${ROOT}/firebase.json`, 'utf8'));
  const indexes = JSON.parse(await readFile(`${ROOT}/firestore.indexes.json`, 'utf8'));

  assert.ok(fbSrc.includes("orderBy(timeField, 'desc')") && fbSrc.includes("orderBy(documentId(), 'desc')"), 'Firebase history must have deterministic newest-first ordering');
  assert.ok(fbSrc.includes('startAfter(cursor)') && fbSrc.includes('limit(size + 1)'), 'Firebase history must fetch pages using a document cursor');
  assert.ok(fbSrc.includes('nextCursor: hasMore ? pageDocs[pageDocs.length - 1] : null'), 'Firebase must return the last page document as the next cursor');
  assert.ok(fbSrc.includes("listScopedHistoryCollection('analysisSummaries', 'createdAt'"), 'Firebase analysis history must use shared scoped helper');
  assert.ok(fbSrc.includes("listScopedHistoryCollection('reportMetadata', 'generatedAt'"), 'Firebase report history must use shared scoped helper');
  assert.ok(fbSrc.includes("handleFirestoreError(auth, err, OperationType.LIST, 'reportMetadata')") && fbSrc.includes('startAfter(cursor)'), 'Firebase report history must use cursor pagination');
  assert.ok(demoSrc.includes('nextCursor: hasMore && last') && demoSrc.includes('ordered.slice(Math.max(0, start)'), 'Local Demo must support the same cursor page contract');
  assert.ok(workspaceSrc.includes('data-load-more-summaries') && workspaceSrc.includes('pageSize: 20, cursor: summaryCursor'), 'Workspace must expose incremental analysis loading');
  assert.ok(workspaceSrc.includes('data-load-more-reports') && workspaceSrc.includes('pageSize: 12, cursor: reportCursor'), 'Workspace must expose incremental report loading');
  assert.ok(workspaceSrc.includes('.filter(r => !selectedProjectId || r.projectId === selectedProjectId)') && workspaceSrc.includes('.filter(r => !selectedSubId || r.subId === selectedSubId)'), 'Report history must follow the selected project and subcontractor filters');
  assert.ok(workspaceSrc.includes('Unknown project') && workspaceSrc.includes('Unknown subcontractor'), 'Report history must safely label records whose parent names are unavailable');
  assert.equal(firebaseConfig.firestore.indexes, 'firestore.indexes.json', 'Firebase CLI must know the composite index configuration');

  const analysisIndex = indexes.indexes.find(x => x.collectionGroup === 'analysisSummaries');
  const reportIndex = indexes.indexes.find(x => x.collectionGroup === 'reportMetadata');
  assert.deepEqual(analysisIndex?.fields, [
    { fieldPath: 'tenantId', order: 'ASCENDING' },
    { fieldPath: 'createdAt', order: 'DESCENDING' },
    { fieldPath: '__name__', order: 'DESCENDING' }
  ]);
  assert.deepEqual(reportIndex?.fields, [
    { fieldPath: 'tenantId', order: 'ASCENDING' },
    { fieldPath: 'generatedAt', order: 'DESCENDING' },
    { fieldPath: '__name__', order: 'DESCENDING' }
  ]);

  const user = { uid: 'pagination-owner', email: 'owner@example.test', displayName: 'Pagination Owner' };
  const demo = createDemoClient(user);
  const workspace = await demo.ensureDefaultWorkspace();
  const project = await demo.createProject(workspace.tenant.id, { name: 'Pagination Project', state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p' });
  const subcontractor = await demo.createSubcontractor(workspace.tenant.id, project.id, { name: 'Pagination Sub', trade: 'Roofing', tier: 'p' });
  for (let i = 0; i < 45; i++) {
    await demo.saveAnalysisSummary({
      tenantId: workspace.tenant.id, projectId: project.id, subId: subcontractor.id,
      result: { verdict: 'review', confidence: 0.9, metrics: {} },
      job: { state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' },
      pageCount: 1, pagesProcessed: 1, truncated: false, ocrUsed: false, ocrConfidence: null
    });
  }
  const collected = [];
  let cursor = null;
  let hasMore = true;
  while (hasMore) {
    const page = await demo.listAnalysisSummaries(workspace.tenant.id, { pageSize: 7, cursor });
    collected.push(...page.items);
    cursor = page.nextCursor;
    hasMore = page.hasMore;
  }
  assert.equal(collected.length, 45, 'all records must be reachable over multiple pages');
  assert.equal(new Set(collected.map(item => item.id)).size, 45, 'pagination must not duplicate records');
  assert.deepEqual(collected.map(item => item.createdAt), [...collected.map(item => item.createdAt)].sort().reverse(), 'all pages must stay newest-first');

  for (let i = 0; i < 31; i++) {
    await demo.saveReportMetadata({
      tenantId: workspace.tenant.id, projectId: project.id, subId: subcontractor.id,
      filename: `report-${i}.pdf`, reportSizeBytes: 2048, pageCount: 1,
      ocrUsed: false, verdict: 'review', summaryId: ''
    });
  }
  const collectedReports = [];
  let reportCursor = null;
  let reportsHaveMore = true;
  while (reportsHaveMore) {
    const page = await demo.listReportMetadata(workspace.tenant.id, { pageSize: 5, cursor: reportCursor });
    collectedReports.push(...page.items);
    reportCursor = page.nextCursor;
    reportsHaveMore = page.hasMore;
  }
  assert.equal(collectedReports.length, 31, 'all report metadata must be reachable over multiple pages');
  assert.equal(new Set(collectedReports.map(item => item.id)).size, 31, 'report pagination must not duplicate records');
  assert.deepEqual(collectedReports.map(item => item.generatedAt), [...collectedReports.map(item => item.generatedAt)].sort().reverse(), 'report pages must stay newest-first');
});

console.log(`\nM3 tests: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
