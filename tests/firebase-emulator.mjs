import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore';

const PROJECT_ID = 'demo-subproof';
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const API_KEY = 'fake-api-key';
const PASSWORD = 'Initial-pass-123!';
const RESET_PASSWORD = 'Reset-pass-456!';

let env;
let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('PASS ' + name);
  } catch (error) {
    failed++;
    console.error('FAIL ' + name + '\n  ' + (error?.stack || error));
  }
}

async function authRequest(path, body) {
  const response = await fetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/${path}?key=${API_KEY}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  assert.equal(response.ok, true, `${path} failed: ${JSON.stringify(data)}`);
  return data;
}

async function authOobCodes() {
  const response = await fetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT_ID}/oobCodes`);
  assert.equal(response.ok, true, 'Could not read Auth Emulator OOB codes');
  return (await response.json()).oobCodes || [];
}

function ownerDb() {
  return env.authenticatedContext('owner_1', {
    email: 'owner@example.test',
    email_verified: true
  }).firestore();
}

function userDb(uid, email, verified = true) {
  return env.authenticatedContext(uid, {
    email,
    email_verified: verified
  }).firestore();
}

async function seedTenant({ tenantId = 'ws_owner_1', ownerId = 'owner_1', extraUsers = [] } = {}) {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const batch = writeBatch(db);
    batch.set(doc(db, 'tenants', tenantId), {
      name: 'Acme Builders',
      ownerId,
      isActive: true,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z')
    });
    batch.set(doc(db, 'tenants', tenantId, 'users', ownerId), {
      userId: ownerId, tenantId, displayName: 'Owner', email: 'owner@example.test',
      role: 'owner', isActive: true,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z')
    });
    for (const member of extraUsers) {
      batch.set(doc(db, 'tenants', tenantId, 'users', member.uid), {
        userId: member.uid, tenantId, displayName: member.uid, email: member.email,
        role: member.role, isActive: member.active !== false,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z')
      });
    }
    batch.set(doc(db, 'tenants', tenantId, 'projects', 'proj_1'), {
      tenantId, name: 'Tower A', state: 'TX', trade: 'Roofing', valueBand: 'b',
      tier: 'p', status: 'active', assignedUserIds: [ownerId], createdBy: ownerId,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z')
    });
    batch.set(doc(db, 'tenants', tenantId, 'projects', 'proj_1', 'subcontractors', 'sub_1'), {
      tenantId, projectId: 'proj_1', name: 'Roofing Co', trade: 'Roofing',
      tier: 'p', status: 'active', latestVerdict: 'none', createdBy: ownerId,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z')
    });
    await batch.commit();
  });
}

function validSummary() {
  return {
    tenantId: 'ws_owner_1',
    projectId: 'proj_1',
    subId: 'sub_1',
    createdBy: 'owner_1',
    verdict: 'needs_review',
    confidence: 'high',
    ocrUsed: false,
    ocrMeanConfidence: null,
    pageCount: 2,
    pagesProcessed: 2,
    truncated: false,
    metrics: {
      verifiedCount: 2, needsReviewCount: 1, gapCount: 0,
      missingCount: 0, totalFindings: 3
    },
    jobSummary: { state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p' },
    contractProfileSnapshot: null,
    createdAt: serverTimestamp()
  };
}

function validReport() {
  return {
    tenantId: 'ws_owner_1',
    projectId: 'proj_1',
    subId: 'sub_1',
    summaryId: '',
    createdBy: 'owner_1',
    filename: 'subproof-report.pdf',
    reportSizeBytes: 12000,
    pageCount: 2,
    ocrUsed: false,
    verdict: 'needs_review',
    generatedAt: serverTimestamp()
  };
}

async function runAuthEmulatorTests() {
  const email = `m31-${Date.now()}@example.test`;
  const created = await authRequest('accounts:signUp', {
    email, password: PASSWORD, returnSecureToken: true
  });
  assert.ok(created.localId, 'Auth Emulator did not create a user');
  assert.ok(created.idToken, 'Auth Emulator did not return an ID token');

  const signedIn = await authRequest('accounts:signInWithPassword', {
    email, password: PASSWORD, returnSecureToken: true
  });
  assert.equal(signedIn.localId, created.localId, 'Sign-in returned a different user');

  await authRequest('accounts:sendOobCode', {
    requestType: 'VERIFY_EMAIL', idToken: signedIn.idToken
  });
  const verifyCode = (await authOobCodes()).filter(x => x.email === email && x.requestType === 'VERIFY_EMAIL').at(-1)?.oobCode;
  assert.ok(verifyCode, 'Verification OOB code was not created');
  await authRequest('accounts:update', { oobCode: verifyCode, returnSecureToken: true });
  const verified = await authRequest('accounts:lookup', { idToken: signedIn.idToken });
  assert.equal(verified.users?.[0]?.emailVerified, true, 'Email verification did not persist');

  await authRequest('accounts:sendOobCode', {
    requestType: 'PASSWORD_RESET', email
  });
  const resetCode = (await authOobCodes()).filter(x => x.email === email && x.requestType === 'PASSWORD_RESET').at(-1)?.oobCode;
  assert.ok(resetCode, 'Password-reset OOB code was not created');
  await authRequest('accounts:resetPassword', { oobCode: resetCode, newPassword: RESET_PASSWORD });

  const signedInWithNewPassword = await authRequest('accounts:signInWithPassword', {
    email, password: RESET_PASSWORD, returnSecureToken: true
  });
  assert.equal(signedInWithNewPassword.localId, created.localId, 'Password reset changed user identity');

  await authRequest('accounts:delete', { idToken: signedInWithNewPassword.idToken });
}

async function runFirestoreRulesTests() {
  await test('verified user can atomically create tenant and initial owner membership', async () => {
    const db = userDb('bootstrap_1', 'bootstrap@example.test');
    const batch = writeBatch(db);
    const tenantId = 'ws_bootstrap_1';
    batch.set(doc(db, 'tenants', tenantId), {
      name: 'Bootstrap Workspace', ownerId: 'bootstrap_1', isActive: true,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    batch.set(doc(db, 'tenants', tenantId, 'users', 'bootstrap_1'), {
      userId: 'bootstrap_1', tenantId, displayName: 'Bootstrap', email: 'bootstrap@example.test',
      role: 'owner', isActive: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    await assertSucceeds(batch.commit());
  });

  await test('unverified user cannot bootstrap a cloud workspace', async () => {
    const db = userDb('unverified_1', 'unverified@example.test', false);
    const batch = writeBatch(db);
    const tenantId = 'ws_unverified_1';
    batch.set(doc(db, 'tenants', tenantId), {
      name: 'Unverified Workspace', ownerId: 'unverified_1', isActive: true,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    batch.set(doc(db, 'tenants', tenantId, 'users', 'unverified_1'), {
      userId: 'unverified_1', tenantId, displayName: 'Unverified', email: 'unverified@example.test',
      role: 'owner', isActive: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    await assertFails(batch.commit());
  });

  await test('owner can create projects; viewer can read but cannot write', async () => {
    await seedTenant({ extraUsers: [{ uid: 'viewer_1', email: 'viewer@example.test', role: 'viewer' }] });
    const owner = ownerDb();
    await assertSucceeds(setDoc(doc(owner, 'tenants/ws_owner_1/projects/proj_2'), {
      tenantId: 'ws_owner_1', name: 'Annex', state: 'AZ', trade: 'Concrete',
      valueBand: 'b', tier: 'p', status: 'active', assignedUserIds: ['owner_1'], createdBy: 'owner_1',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    }));
    await assertFails(setDoc(doc(owner, 'tenants/ws_owner_1/projects/proj_xx'), {
      tenantId: 'ws_owner_1', name: 'Unsupported State', state: 'XX', trade: 'Concrete',
      valueBand: 'b', tier: 'p', status: 'active', assignedUserIds: ['owner_1'], createdBy: 'owner_1',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    }));
    const summaryUnsupported = { ...validSummary(), jobSummary: { ...validSummary().jobSummary, state: 'XX' } };
    await assertFails(setDoc(doc(owner, 'analysisSummaries/summary_xx'), summaryUnsupported));
    const viewer = userDb('viewer_1', 'viewer@example.test');
    await assertFails(getDoc(doc(viewer, 'tenants/ws_owner_1/projects/proj_1')));
    await assertFails(setDoc(doc(viewer, 'tenants/ws_owner_1/projects/proj_3'), {
      tenantId: 'ws_owner_1', name: 'Blocked', state: 'TX', trade: 'Concrete',
      valueBand: 'b', tier: 'p', status: 'active', createdBy: 'viewer_1',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    }));
  });

  await test('project access is enforced for project, subcontractor, summary, report reads, revocation, and legacy records', async () => {
    await seedTenant({ extraUsers: [
      { uid: 'member_1', email: 'member@example.test', role: 'member' },
      { uid: 'viewer_1', email: 'viewer@example.test', role: 'viewer' },
      { uid: 'inactive_1', email: 'inactive@example.test', role: 'member', active: false }
    ] });
    // Seed a legacy project without assignedUserIds + a second assigned project for cross-project checks
    await env.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'tenants/ws_owner_1/projects/proj_legacy'), {
        tenantId: 'ws_owner_1', name: 'Legacy Tower', state: 'TX', trade: 'Roofing',
        valueBand: 'b', tier: 'p', status: 'active', createdBy: 'owner_1',
        createdAt: new Date('2025-12-01T00:00:00Z'),
        updatedAt: new Date('2025-12-01T00:00:00Z')
      });
      await setDoc(doc(db, 'tenants/ws_owner_1/projects/proj_2'), {
        tenantId: 'ws_owner_1', name: 'Other Project', state: 'TX', trade: 'Concrete',
        valueBand: 'b', tier: 'p', status: 'active', assignedUserIds: ['owner_1'], createdBy: 'owner_1',
        createdAt: new Date('2026-01-02T00:00:00Z'),
        updatedAt: new Date('2026-01-02T00:00:00Z')
      });
      await setDoc(doc(db, 'tenants/ws_owner_1/projects/proj_2/subcontractors/sub_2'), {
        tenantId: 'ws_owner_1', projectId: 'proj_2', name: 'Concrete Co',
        trade: 'Concrete', tier: 'p', status: 'active', latestVerdict: 'none', createdBy: 'owner_1',
        createdAt: new Date('2026-01-02T00:00:00Z'),
        updatedAt: new Date('2026-01-02T00:00:00Z')
      });
    });

    const owner = ownerDb();
    const member = userDb('member_1', 'member@example.test');
    const viewer = userDb('viewer_1', 'viewer@example.test');
    const inactive = userDb('inactive_1', 'inactive@example.test');
    const projectRef = doc(owner, 'tenants/ws_owner_1/projects/proj_1');

    // Owner can list all tenant projects including legacy project without assignedUserIds
    const ownerProjects = await assertSucceeds(getDocs(query(collection(owner, 'tenants/ws_owner_1/projects'), where('tenantId', '==', 'ws_owner_1'), limit(50))));
    assert.ok(ownerProjects.docs.some(d => d.id === 'proj_legacy'));
    await assertSucceeds(getDoc(doc(owner, 'tenants/ws_owner_1/projects/proj_legacy')));

    // Unassigned member and viewer cannot read legacy or unassigned projects, nor run unscoped/spoofed list queries
    await assertFails(getDoc(doc(member, 'tenants/ws_owner_1/projects/proj_legacy')));
    await assertFails(getDoc(doc(member, 'tenants/ws_owner_1/projects/proj_1')));
    await assertFails(getDoc(doc(member, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_1')));
    await assertFails(getDocs(query(collection(member, 'tenants/ws_owner_1/projects'), where('tenantId', '==', 'ws_owner_1'), limit(50))));
    await assertFails(getDocs(query(collection(member, 'tenants/ws_owner_1/projects'), where('tenantId', '==', 'ws_owner_1'), where('assignedUserIds', 'array-contains', 'owner_1'))));

    // Seed summary & report on proj_1 and summary on proj_2
    const summaryVirginia = { ...validSummary(), jobSummary: { ...validSummary().jobSummary, state: 'VA' } };
    await assertSucceeds(setDoc(doc(owner, 'analysisSummaries/sum_scoped'), summaryVirginia));
    await assertSucceeds(setDoc(doc(owner, 'analysisSummaries/sum_proj2'), { ...validSummary(), projectId: 'proj_2', subId: 'sub_2' }));
    await assertSucceeds(setDoc(doc(owner, 'reportMetadata/rpt_scoped'), validReport()));

    // Owner tenant-wide history queries succeed with deterministic orderBy
    const ownerSummaries = await assertSucceeds(getDocs(query(collection(owner, 'analysisSummaries'), where('tenantId', '==', 'ws_owner_1'), orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20))));
    assert.equal(ownerSummaries.size, 2);
    const ownerReports = await assertSucceeds(getDocs(query(collection(owner, 'reportMetadata'), where('tenantId', '==', 'ws_owner_1'), orderBy('generatedAt', 'desc'), orderBy(documentId(), 'desc'), limit(12))));
    assert.equal(ownerReports.size, 1);

    // Unassigned member cannot read or list analysisSummaries/reportMetadata
    await assertFails(getDoc(doc(member, 'analysisSummaries/sum_scoped')));
    await assertFails(getDocs(query(collection(member, 'analysisSummaries'), where('tenantId', '==', 'ws_owner_1'), orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20))));
    await assertFails(getDocs(query(collection(member, 'analysisSummaries'), where('tenantId', '==', 'ws_owner_1'), where('projectId', '==', 'proj_1'), orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20))));
    await assertFails(getDocs(query(collection(member, 'reportMetadata'), where('tenantId', '==', 'ws_owner_1'), where('projectId', '==', 'proj_1'), orderBy('generatedAt', 'desc'), orderBy(documentId(), 'desc'), limit(12))));

    // Owner assigns member_1, viewer_1, and inactive_1 to proj_1
    await assertSucceeds(updateDoc(projectRef, { assignedUserIds: ['owner_1', 'member_1', 'viewer_1', 'inactive_1'], updatedAt: serverTimestamp() }));

    // Assigned member & viewer can read proj_1, sub_1, and per-project history with orderBy
    await assertSucceeds(getDoc(doc(member, 'tenants/ws_owner_1/projects/proj_1')));
    await assertSucceeds(getDoc(doc(member, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_1')));
    const memberProjects = await assertSucceeds(getDocs(query(collection(member, 'tenants/ws_owner_1/projects'), where('tenantId', '==', 'ws_owner_1'), where('assignedUserIds', 'array-contains', 'member_1'), limit(50))));
    assert.equal(memberProjects.size, 1);
    assert.equal(memberProjects.docs[0].id, 'proj_1');
    const scopedSummaries = await assertSucceeds(getDocs(query(collection(member, 'analysisSummaries'), where('tenantId', '==', 'ws_owner_1'), where('projectId', '==', 'proj_1'), orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20))));
    const scopedReports = await assertSucceeds(getDocs(query(collection(member, 'reportMetadata'), where('tenantId', '==', 'ws_owner_1'), where('projectId', '==', 'proj_1'), orderBy('generatedAt', 'desc'), orderBy(documentId(), 'desc'), limit(12))));
    assert.equal(scopedSummaries.size, 1);
    assert.equal(scopedReports.size, 1);

    // Assigned viewer can read proj_1 history but cannot create summary/report
    await assertSucceeds(getDocs(query(collection(viewer, 'analysisSummaries'), where('tenantId', '==', 'ws_owner_1'), where('projectId', '==', 'proj_1'), orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20))));
    await assertFails(setDoc(doc(viewer, 'analysisSummaries/sum_viewer_bad'), { ...validSummary(), createdBy: 'viewer_1' }));
    await assertFails(setDoc(doc(viewer, 'reportMetadata/rpt_viewer_bad'), { ...validReport(), createdBy: 'viewer_1' }));

    // Assigned member still cannot access unassigned proj_2 or spoof proj_2's summaryId inside proj_1 reportMetadata
    await assertFails(getDoc(doc(member, 'tenants/ws_owner_1/projects/proj_2')));
    await assertFails(getDocs(query(collection(member, 'analysisSummaries'), where('tenantId', '==', 'ws_owner_1'), where('projectId', '==', 'proj_2'), orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20))));
    await assertFails(setDoc(doc(member, 'reportMetadata/rpt_cross_proj'), { ...validReport(), createdBy: 'member_1', summaryId: 'sum_proj2' }));

    // Inactive user loses access even while listed in assignedUserIds
    await assertFails(getDoc(doc(inactive, 'tenants/ws_owner_1/projects/proj_1')));
    await assertFails(getDocs(query(collection(inactive, 'tenants/ws_owner_1/projects'), where('tenantId', '==', 'ws_owner_1'), where('assignedUserIds', 'array-contains', 'inactive_1'))));
    await assertFails(getDocs(query(collection(inactive, 'analysisSummaries'), where('tenantId', '==', 'ws_owner_1'), where('projectId', '==', 'proj_1'), orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20))));

    // Assignment validation: non-owner cannot alter assignedUserIds; owner cannot empty it, drop creator, or exceed 30 entries
    await assertFails(updateDoc(doc(member, 'tenants/ws_owner_1/projects/proj_1'), { assignedUserIds: ['owner_1'], updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(projectRef, { assignedUserIds: [], updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(projectRef, { assignedUserIds: ['member_1'], updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(projectRef, { assignedUserIds: ['owner_1', ...Array.from({ length: 30 }, (_, i) => `u_${i}`)], updatedAt: serverTimestamp() }));

    // Revoking member_1 immediately removes project, subcontractor, summary, and report access
    await assertSucceeds(updateDoc(projectRef, { assignedUserIds: ['owner_1', 'viewer_1'], updatedAt: serverTimestamp() }));
    await assertFails(getDoc(doc(member, 'tenants/ws_owner_1/projects/proj_1')));
    await assertFails(getDoc(doc(member, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_1')));
    await assertFails(getDocs(query(collection(member, 'analysisSummaries'), where('tenantId', '==', 'ws_owner_1'), where('projectId', '==', 'proj_1'), orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20))));
    await assertFails(getDocs(query(collection(member, 'reportMetadata'), where('tenantId', '==', 'ws_owner_1'), where('projectId', '==', 'proj_1'), orderBy('generatedAt', 'desc'), orderBy(documentId(), 'desc'), limit(12))));
  });

  await test('project contract requirements persist for assigned editors and reject unassigned editors, viewers, outsiders, and malformed data', async () => {
    await seedTenant({ extraUsers: [
      { uid: 'member_1', email: 'member@example.test', role: 'member' },
      { uid: 'viewer_1', email: 'viewer@example.test', role: 'viewer' }
    ] });
    const profile = {
      enabled: true, source: 'Agreement Section 12.4', effectiveDate: '2026-11-01',
      limits: { glEach: 1000000, glAgg: 2000000, umb: 3000000 },
      endorsements: ['ai', 'wos', 'pnc']
    };
    const owner = ownerDb();
    const projectRef = doc(owner, 'tenants/ws_owner_1/projects/proj_1');
    await assertSucceeds(updateDoc(projectRef, { contractProfile: profile, updatedAt: serverTimestamp() }));
    const stored = await getDoc(projectRef);
    assert.deepEqual(stored.data().contractProfile, profile);

    // Unassigned member MUST be rejected from updating proj_1 contractProfile
    const member = userDb('member_1', 'member@example.test');
    await assertFails(updateDoc(doc(member, 'tenants/ws_owner_1/projects/proj_1'), {
      contractProfile: { ...profile, source: 'Unassigned edit' }, updatedAt: serverTimestamp()
    }));

    // Once assigned, member can update contractProfile (but still not assignedUserIds)
    await assertSucceeds(updateDoc(projectRef, { assignedUserIds: ['owner_1', 'member_1', 'viewer_1'], updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(member, 'tenants/ws_owner_1/projects/proj_1'), {
      contractProfile: { ...profile, source: 'Updated contract section' }, updatedAt: serverTimestamp()
    }));
    await assertFails(updateDoc(doc(member, 'tenants/ws_owner_1/projects/proj_1'), {
      assignedUserIds: ['owner_1'], updatedAt: serverTimestamp()
    }));

    // Assigned viewer and outsider remain rejected
    const viewer = userDb('viewer_1', 'viewer@example.test');
    await assertFails(updateDoc(doc(viewer, 'tenants/ws_owner_1/projects/proj_1'), {
      contractProfile: profile, updatedAt: serverTimestamp()
    }));
    await assertFails(updateDoc(doc(userDb('outsider_1', 'outsider@example.test'), 'tenants/ws_owner_1/projects/proj_1'), {
      contractProfile: profile, updatedAt: serverTimestamp()
    }));
    await assertFails(updateDoc(projectRef, {
      contractProfile: { ...profile, source: '', unexpected: 'nope' }, updatedAt: serverTimestamp()
    }));
    await assertFails(updateDoc(projectRef, {
      contractProfile: { ...profile, endorsements: ['admin'] }, updatedAt: serverTimestamp()
    }));
  });
  await test('users cannot read or write another tenant workspace', async () => {
    await seedTenant();
    await seedTenant({ tenantId: 'ws_other_2', ownerId: 'owner_2' });
    const owner = ownerDb();
    await assertFails(getDoc(doc(owner, 'tenants/ws_other_2')));
    await assertFails(getDoc(doc(owner, 'tenants/ws_other_2/projects/proj_1')));
    await assertFails(getDoc(doc(owner, 'tenants/ws_other_2/users/owner_2')));
  });

  await test('inactive membership loses project access', async () => {
    await seedTenant({ extraUsers: [{ uid: 'inactive_1', email: 'inactive@example.test', role: 'member', active: false }] });
    const inactive = userDb('inactive_1', 'inactive@example.test');
    await assertFails(getDoc(doc(inactive, 'tenants/ws_owner_1/projects/proj_1')));
  });

  await test('member can create subcontractor; viewer cannot create one', async () => {
    await seedTenant({ extraUsers: [
      { uid: 'member_1', email: 'member@example.test', role: 'member' },
      { uid: 'viewer_1', email: 'viewer@example.test', role: 'viewer' }
    ] });
    const member = userDb('member_1', 'member@example.test');
    await assertSucceeds(updateDoc(doc(ownerDb(), 'tenants/ws_owner_1/projects/proj_1'), { assignedUserIds: ['owner_1', 'member_1'], updatedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(member, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_2'), {
      tenantId: 'ws_owner_1', projectId: 'proj_1', name: 'Electrical Co',
      trade: 'Electrical', tier: 'p', status: 'active', latestVerdict: 'none',
      createdBy: 'member_1', createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    }));
    const viewer = userDb('viewer_1', 'viewer@example.test');
    await assertFails(setDoc(doc(viewer, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_3'), {
      tenantId: 'ws_owner_1', projectId: 'proj_1', name: 'Blocked Co',
      trade: 'Electrical', tier: 'p', status: 'active', latestVerdict: 'none',
      createdBy: 'viewer_1', createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    }));
  });

  await test('analysis summaries and report metadata are tenant-scoped, minimized, and immutable', async () => {
    await seedTenant({ extraUsers: [
      { uid: 'member_1', email: 'member@example.test', role: 'member' },
      { uid: 'member_unassigned', email: 'unassigned@example.test', role: 'member' },
      { uid: 'viewer_1', email: 'viewer@example.test', role: 'viewer' }
    ] });
    const owner = ownerDb();
    const projectRef = doc(owner, 'tenants/ws_owner_1/projects/proj_1');
    await assertSucceeds(updateDoc(projectRef, { assignedUserIds: ['owner_1', 'member_1', 'viewer_1'], updatedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(owner, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_other'), {
      tenantId: 'ws_owner_1', projectId: 'proj_1', name: 'Other Sub',
      trade: 'HVAC', tier: 'p', status: 'active', latestVerdict: 'none',
      createdBy: 'owner_1', createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    }));

    const summaryRef = doc(owner, 'analysisSummaries', 'sum_1');
    await assertSucceeds(setDoc(summaryRef, validSummary()));
    await assertFails(updateDoc(summaryRef, { verdict: 'verified' }));
    await assertFails(getDoc(doc(userDb('outsider_1', 'outsider@example.test'), 'analysisSummaries/sum_1')));
    await assertFails(getDoc(doc(userDb('member_unassigned', 'unassigned@example.test'), 'analysisSummaries/sum_1')));

    // Missing required key and same-size swapped unknown key must both be rejected
    const dirty = { ...validSummary(), rawText: 'PRIVATE OCR CONTENT' };
    await assertFails(setDoc(doc(owner, 'analysisSummaries', 'sum_dirty'), dirty));
    const missingKey = { ...validSummary() };
    delete missingKey.contractProfileSnapshot;
    await assertFails(setDoc(doc(owner, 'analysisSummaries', 'sum_missing_key'), missingKey));
    const swappedKey = { ...missingKey, extraEvil: 'nope' };
    await assertFails(setDoc(doc(owner, 'analysisSummaries', 'sum_swapped_key'), swappedKey));

    const invalidSnapshot = { ...validSummary(), contractProfileSnapshot: { enabled: true, source: 'Agreement', effectiveDate: null, limits: { glEach: -1, glAgg: 2000000, umb: 0 }, endorsements: ['ai'] } };
    await assertFails(setDoc(doc(owner, 'analysisSummaries', 'sum_bad_snapshot'), invalidSnapshot));

    // Exact previously-failing case: owner creating analysisSummary with full contractProfileSnapshot
    const validSnapshot = { ...validSummary(), contractProfileSnapshot: { enabled: true, source: 'Agreement Section 12.4', effectiveDate: '2026-11-01', limits: { glEach: 1000000, glAgg: 2000000, umb: 3000000 }, endorsements: ['ai', 'wos'] } };
    await assertSucceeds(setDoc(doc(owner, 'analysisSummaries', 'sum_snapshot'), validSnapshot));

    // Heavier branch: assigned member creating analysisSummary with full contractProfileSnapshot
    const member = userDb('member_1', 'member@example.test');
    const unassigned = userDb('member_unassigned', 'unassigned@example.test');
    const viewer = userDb('viewer_1', 'viewer@example.test');
    await assertSucceeds(setDoc(doc(member, 'analysisSummaries', 'sum_member_snapshot'), { ...validSnapshot, createdBy: 'member_1' }));
    await assertFails(setDoc(doc(unassigned, 'analysisSummaries', 'sum_unassigned_snapshot'), { ...validSnapshot, createdBy: 'member_unassigned' }));
    await assertFails(setDoc(doc(viewer, 'analysisSummaries', 'sum_viewer_snapshot'), { ...validSnapshot, createdBy: 'viewer_1' }));

    // reportMetadata create (empty summaryId + valid linked summaryId + denied cases)
    await assertSucceeds(setDoc(doc(owner, 'reportMetadata', 'rpt_1'), validReport()));
    await assertSucceeds(setDoc(doc(member, 'reportMetadata', 'rpt_linked'), { ...validReport(), createdBy: 'member_1', summaryId: 'sum_member_snapshot' }));
    await assertFails(setDoc(doc(member, 'reportMetadata', 'rpt_missing_sum'), { ...validReport(), createdBy: 'member_1', summaryId: 'sum_does_not_exist' }));
    await assertFails(setDoc(doc(member, 'reportMetadata', 'rpt_wrong_sub'), { ...validReport(), createdBy: 'member_1', subId: 'sub_other', summaryId: 'sum_member_snapshot' }));
    const missingRptKey = { ...validReport(), createdBy: 'member_1' };
    delete missingRptKey.verdict;
    await assertFails(setDoc(doc(member, 'reportMetadata', 'rpt_missing_key'), missingRptKey));
    await assertFails(setDoc(doc(unassigned, 'reportMetadata', 'rpt_unassigned'), { ...validReport(), createdBy: 'member_unassigned' }));
    await assertFails(setDoc(doc(viewer, 'reportMetadata', 'rpt_viewer'), { ...validReport(), createdBy: 'viewer_1' }));

    await assertFails(updateDoc(doc(owner, 'reportMetadata', 'rpt_1'), { filename: 'changed.pdf' }));
    await assertFails(getDoc(doc(userDb('outsider_1', 'outsider@example.test'), 'reportMetadata/rpt_1')));
    await assertFails(getDoc(doc(unassigned, 'reportMetadata/rpt_1')));
  });

  await test('email and role management does not allow self-promotion to owner', async () => {
    await seedTenant({ extraUsers: [{ uid: 'member_1', email: 'member@example.test', role: 'member' }] });
    const member = userDb('member_1', 'member@example.test');
    await assertFails(updateDoc(doc(member, 'tenants/ws_owner_1/users/member_1'), {
      role: 'owner', updatedAt: serverTimestamp()
    }));
    const owner = ownerDb();
    await assertFails(setDoc(doc(owner, 'tenants/ws_owner_1/users/attacker_1'), {
      userId: 'attacker_1', tenantId: 'ws_owner_1', displayName: 'Attacker',
      email: 'attacker@example.test', role: 'owner', isActive: true,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    }));
  });

  await test('tenant collection listing is denied; member listing is owner-scoped', async () => {
    await seedTenant({ extraUsers: [{ uid: 'member_1', email: 'member@example.test', role: 'member' }] });
    const owner = ownerDb();
    await assertFails(getDocs(collection(owner, 'tenants')));
    await assertSucceeds(getDocs(query(collection(owner, 'tenants/ws_owner_1/users'), limit(50))));
    const member = userDb('member_1', 'member@example.test');
    await assertFails(getDocs(query(collection(member, 'tenants/ws_owner_1/users'), where('role', '==', 'owner'))));
  });

  await test('reportMetadata rejects cross-tenant summaryId linkage even for dual-tenant members', async () => {
    await env.clearFirestore();
    await seedTenant({
      tenantId: 'ws_owner_1', ownerId: 'owner_1',
      extraUsers: [
        { uid: 'member_1', email: 'member@example.test', role: 'member' },
        { uid: 'member_dual', email: 'dual@example.test', role: 'member' }
      ]
    });
    await seedTenant({
      tenantId: 'ws_other_2', ownerId: 'owner_2',
      extraUsers: [
        { uid: 'member_dual', email: 'dual@example.test', role: 'member' }
      ]
    });
    const owner1 = ownerDb();
    const owner2 = userDb('owner_2', 'owner2@example.test');
    const member1 = userDb('member_1', 'member@example.test');
    const dual = userDb('member_dual', 'dual@example.test');

    await assertSucceeds(updateDoc(doc(owner1, 'tenants/ws_owner_1/projects/proj_1'), {
      assignedUserIds: ['owner_1', 'member_1', 'member_dual'], updatedAt: serverTimestamp()
    }));
    await assertSucceeds(updateDoc(doc(owner2, 'tenants/ws_other_2/projects/proj_1'), {
      assignedUserIds: ['owner_2', 'member_dual'], updatedAt: serverTimestamp()
    }));

    // Both tenants intentionally share projectId='proj_1' and subId='sub_1'
    await assertSucceeds(setDoc(doc(owner1, 'analysisSummaries/sum_pr17_t1'), {
      ...validSummary(), tenantId: 'ws_owner_1', projectId: 'proj_1', subId: 'sub_1', createdBy: 'owner_1'
    }));
    await assertSucceeds(setDoc(doc(owner2, 'analysisSummaries/sum_pr17_t2'), {
      ...validSummary(), tenantId: 'ws_other_2', projectId: 'proj_1', subId: 'sub_1', createdBy: 'owner_2'
    }));

    // Cross-tenant summaryId references must fail for owner, assigned member, and dual-tenant member
    await assertFails(setDoc(doc(owner1, 'reportMetadata/rpt_pr17_xtenant_owner'), {
      ...validReport(), tenantId: 'ws_owner_1', projectId: 'proj_1', subId: 'sub_1', createdBy: 'owner_1', summaryId: 'sum_pr17_t2'
    }));
    await assertFails(setDoc(doc(member1, 'reportMetadata/rpt_pr17_xtenant_member'), {
      ...validReport(), tenantId: 'ws_owner_1', projectId: 'proj_1', subId: 'sub_1', createdBy: 'member_1', summaryId: 'sum_pr17_t2'
    }));
    await assertFails(setDoc(doc(dual, 'reportMetadata/rpt_pr17_xtenant_dual'), {
      ...validReport(), tenantId: 'ws_owner_1', projectId: 'proj_1', subId: 'sub_1', createdBy: 'member_dual', summaryId: 'sum_pr17_t2'
    }));

    // Same-tenant linkage succeeds for owner and dual-tenant member in each respective workspace
    await assertSucceeds(setDoc(doc(owner1, 'reportMetadata/rpt_pr17_own_owner'), {
      ...validReport(), tenantId: 'ws_owner_1', projectId: 'proj_1', subId: 'sub_1', createdBy: 'owner_1', summaryId: 'sum_pr17_t1'
    }));
    await assertSucceeds(setDoc(doc(dual, 'reportMetadata/rpt_pr17_own_dual_t1'), {
      ...validReport(), tenantId: 'ws_owner_1', projectId: 'proj_1', subId: 'sub_1', createdBy: 'member_dual', summaryId: 'sum_pr17_t1'
    }));
    await assertSucceeds(setDoc(doc(dual, 'reportMetadata/rpt_pr17_own_dual_t2'), {
      ...validReport(), tenantId: 'ws_other_2', projectId: 'proj_1', subId: 'sub_1', createdBy: 'member_dual', summaryId: 'sum_pr17_t2'
    }));
  });

  await test('unassigned members cannot update or claim legacy projects without assignedUserIds', async () => {
    await env.clearFirestore();
    await seedTenant({
      extraUsers: [
        { uid: 'member_1', email: 'member@example.test', role: 'member' },
        { uid: 'member_unassigned', email: 'unassigned@example.test', role: 'member' },
        { uid: 'viewer_1', email: 'viewer@example.test', role: 'viewer' },
        { uid: 'inactive_1', email: 'inactive@example.test', role: 'member', active: false }
      ]
    });
    await env.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'tenants/ws_owner_1/projects/proj_pr17_legacy'), {
        tenantId: 'ws_owner_1', name: 'Legacy No List', state: 'TX', trade: 'Roofing',
        valueBand: 'b', tier: 'p', status: 'active', createdBy: 'owner_1',
        createdAt: new Date('2025-11-01T00:00:00Z'),
        updatedAt: new Date('2025-11-01T00:00:00Z')
      });
      await setDoc(doc(db, 'tenants/ws_owner_1/projects/proj_pr17_legacy_null'), {
        tenantId: 'ws_owner_1', name: 'Legacy Null List', state: 'TX', trade: 'Roofing',
        valueBand: 'b', tier: 'p', status: 'active', assignedUserIds: null, createdBy: 'owner_1',
        createdAt: new Date('2025-11-01T00:00:00Z'),
        updatedAt: new Date('2025-11-01T00:00:00Z')
      });
    });

    const owner = ownerDb();
    const member1 = userDb('member_1', 'member@example.test');
    const unassigned = userDb('member_unassigned', 'unassigned@example.test');
    const viewer = userDb('viewer_1', 'viewer@example.test');
    const inactive = userDb('inactive_1', 'inactive@example.test');
    const outsider = userDb('outsider_1', 'outsider@example.test');
    const profile = {
      enabled: true, source: 'Agreement Section 4.1', effectiveDate: '2026-11-01',
      limits: { glEach: 1000000, glAgg: 2000000, umb: 1000000 },
      endorsements: ['ai', 'wos']
    };

    const legacyRefFor = db => doc(db, 'tenants/ws_owner_1/projects/proj_pr17_legacy');
    const nullLegacyRefFor = db => doc(db, 'tenants/ws_owner_1/projects/proj_pr17_legacy_null');

    // Non-owners cannot edit metadata, contractProfile, or self-add assignedUserIds
    await assertFails(updateDoc(legacyRefFor(unassigned), { name: 'Hijacked', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(legacyRefFor(unassigned), { contractProfile: profile, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(legacyRefFor(unassigned), { assignedUserIds: ['owner_1', 'member_unassigned'], updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(legacyRefFor(member1), { name: 'Blocked Member', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(legacyRefFor(viewer), { name: 'Blocked Viewer', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(legacyRefFor(inactive), { name: 'Blocked Inactive', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(legacyRefFor(outsider), { name: 'Blocked Outsider', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(nullLegacyRefFor(member1), { name: 'Blocked Null Legacy', updatedAt: serverTimestamp() }));

    // Owner can update legacy project metadata and explicitly migrate assignedUserIds
    await assertSucceeds(updateDoc(legacyRefFor(owner), { name: 'Legacy Renamed By Owner', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(legacyRefFor(owner), { assignedUserIds: ['owner_1', 'member_1'], updatedAt: serverTimestamp() }));

    // Post-migration: assigned member can update metadata (not assignedUserIds); unassigned remains denied
    await assertSucceeds(updateDoc(legacyRefFor(member1), { name: 'Legacy Edited By Assigned', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(legacyRefFor(member1), { assignedUserIds: ['owner_1'], updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(legacyRefFor(unassigned), { name: 'Still Blocked', updatedAt: serverTimestamp() }));
  });

  await test('analysisSummaries and reportMetadata list queries remain isolated across tenants sharing the same projectId', async () => {
    await env.clearFirestore();
    await seedTenant({
      tenantId: 'ws_owner_1', ownerId: 'owner_1',
      extraUsers: [
        { uid: 'member_1', email: 'member@example.test', role: 'member' },
        { uid: 'member_dual', email: 'dual@example.test', role: 'member' }
      ]
    });
    await seedTenant({
      tenantId: 'ws_other_2', ownerId: 'owner_2',
      extraUsers: [
        { uid: 'member_dual', email: 'dual@example.test', role: 'member' }
      ]
    });
    const owner1 = ownerDb();
    const owner2 = userDb('owner_2', 'owner2@example.test');
    const member1 = userDb('member_1', 'member@example.test');
    const dual = userDb('member_dual', 'dual@example.test');

    // Assign member_1 and member_dual to ws_owner_1/proj_1; leave member_dual UNASSIGNED in ws_other_2/proj_1
    await assertSucceeds(updateDoc(doc(owner1, 'tenants/ws_owner_1/projects/proj_1'), {
      assignedUserIds: ['owner_1', 'member_1', 'member_dual'], updatedAt: serverTimestamp()
    }));

    await assertSucceeds(setDoc(doc(owner1, 'analysisSummaries/sum_pr17_iso_t1'), {
      ...validSummary(), tenantId: 'ws_owner_1', projectId: 'proj_1', subId: 'sub_1', createdBy: 'owner_1'
    }));
    await assertSucceeds(setDoc(doc(owner2, 'analysisSummaries/sum_pr17_iso_t2'), {
      ...validSummary(), tenantId: 'ws_other_2', projectId: 'proj_1', subId: 'sub_1', createdBy: 'owner_2'
    }));
    await assertSucceeds(setDoc(doc(owner1, 'reportMetadata/rpt_pr17_iso_t1'), {
      ...validReport(), tenantId: 'ws_owner_1', projectId: 'proj_1', subId: 'sub_1', createdBy: 'owner_1'
    }));
    await assertSucceeds(setDoc(doc(owner2, 'reportMetadata/rpt_pr17_iso_t2'), {
      ...validReport(), tenantId: 'ws_other_2', projectId: 'proj_1', subId: 'sub_1', createdBy: 'owner_2'
    }));

    // Own-tenant queries return strictly own-tenant docs
    const owner1Sums = await assertSucceeds(getDocs(query(
      collection(owner1, 'analysisSummaries'),
      where('tenantId', '==', 'ws_owner_1'),
      orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20)
    )));
    assert.deepEqual(owner1Sums.docs.map(d => d.id), ['sum_pr17_iso_t1']);

    const member1Sums = await assertSucceeds(getDocs(query(
      collection(member1, 'analysisSummaries'),
      where('tenantId', '==', 'ws_owner_1'), where('projectId', '==', 'proj_1'),
      orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20)
    )));
    assert.deepEqual(member1Sums.docs.map(d => d.id), ['sum_pr17_iso_t1']);

    const member1Rpts = await assertSucceeds(getDocs(query(
      collection(member1, 'reportMetadata'),
      where('tenantId', '==', 'ws_owner_1'), where('projectId', '==', 'proj_1'),
      orderBy('generatedAt', 'desc'), orderBy(documentId(), 'desc'), limit(12)
    )));
    assert.deepEqual(member1Rpts.docs.map(d => d.id), ['rpt_pr17_iso_t1']);

    // Cross-tenant queries and unscoped projectId-only queries must fail
    await assertFails(getDoc(doc(owner1, 'analysisSummaries/sum_pr17_iso_t2')));
    await assertFails(getDoc(doc(member1, 'analysisSummaries/sum_pr17_iso_t2')));
    await assertFails(getDoc(doc(owner1, 'reportMetadata/rpt_pr17_iso_t2')));
    await assertFails(getDoc(doc(member1, 'reportMetadata/rpt_pr17_iso_t2')));

    await assertFails(getDocs(query(
      collection(owner1, 'analysisSummaries'),
      where('tenantId', '==', 'ws_other_2'),
      orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20)
    )));
    await assertFails(getDocs(query(
      collection(owner1, 'analysisSummaries'),
      where('projectId', '==', 'proj_1'),
      orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20)
    )));
    await assertFails(getDocs(query(
      collection(member1, 'analysisSummaries'),
      where('tenantId', '==', 'ws_other_2'), where('projectId', '==', 'proj_1'),
      orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20)
    )));
    await assertFails(getDocs(query(
      collection(member1, 'analysisSummaries'),
      where('projectId', '==', 'proj_1'),
      orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20)
    )));
    await assertFails(getDocs(query(
      collection(member1, 'reportMetadata'),
      where('tenantId', '==', 'ws_other_2'), where('projectId', '==', 'proj_1'),
      orderBy('generatedAt', 'desc'), orderBy(documentId(), 'desc'), limit(12)
    )));
    await assertFails(getDocs(query(
      collection(member1, 'reportMetadata'),
      where('projectId', '==', 'proj_1'),
      orderBy('generatedAt', 'desc'), orderBy(documentId(), 'desc'), limit(12)
    )));

    // Dual-tenant member assigned ONLY in ws_owner_1/proj_1 cannot read ws_other_2/proj_1 despite matching projectId
    const dualSumsT1 = await assertSucceeds(getDocs(query(
      collection(dual, 'analysisSummaries'),
      where('tenantId', '==', 'ws_owner_1'), where('projectId', '==', 'proj_1'),
      orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20)
    )));
    assert.deepEqual(dualSumsT1.docs.map(d => d.id), ['sum_pr17_iso_t1']);
    await assertFails(getDocs(query(
      collection(dual, 'analysisSummaries'),
      where('tenantId', '==', 'ws_other_2'), where('projectId', '==', 'proj_1'),
      orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20)
    )));
    await assertFails(getDocs(query(
      collection(dual, 'analysisSummaries'),
      where('projectId', '==', 'proj_1'),
      orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'), limit(20)
    )));
  });

  await test('unassigned members cannot list, create, or update subcontractors; revocation applies immediately', async () => {
    await env.clearFirestore();
    await seedTenant({
      tenantId: 'ws_owner_1', ownerId: 'owner_1',
      extraUsers: [
        { uid: 'member_1', email: 'member@example.test', role: 'member' },
        { uid: 'member_unassigned', email: 'unassigned@example.test', role: 'member' },
        { uid: 'viewer_1', email: 'viewer@example.test', role: 'viewer' },
        { uid: 'inactive_1', email: 'inactive@example.test', role: 'member', active: false }
      ]
    });
    await seedTenant({ tenantId: 'ws_other_2', ownerId: 'owner_2' });
    const owner = ownerDb();
    const member1 = userDb('member_1', 'member@example.test');
    const unassigned = userDb('member_unassigned', 'unassigned@example.test');
    const viewer = userDb('viewer_1', 'viewer@example.test');
    const inactive = userDb('inactive_1', 'inactive@example.test');
    const outsider = userDb('outsider_1', 'outsider@example.test');
    const owner2 = userDb('owner_2', 'owner2@example.test');

    await assertSucceeds(setDoc(doc(owner, 'tenants/ws_owner_1/projects/proj_2'), {
      tenantId: 'ws_owner_1', name: 'Owner Only Project', state: 'TX', trade: 'Concrete',
      valueBand: 'b', tier: 'p', status: 'active', assignedUserIds: ['owner_1'], createdBy: 'owner_1',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    }));
    await assertSucceeds(setDoc(doc(owner, 'tenants/ws_owner_1/projects/proj_2/subcontractors/sub_2'), {
      tenantId: 'ws_owner_1', projectId: 'proj_2', name: 'Concrete Co',
      trade: 'Concrete', tier: 'p', status: 'active', latestVerdict: 'none',
      createdBy: 'owner_1', createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    }));
    await assertSucceeds(updateDoc(doc(owner, 'tenants/ws_owner_1/projects/proj_1'), {
      assignedUserIds: ['owner_1', 'member_1', 'viewer_1', 'inactive_1'], updatedAt: serverTimestamp()
    }));

    const makeSub = (uid, projId = 'proj_1') => ({
      tenantId: 'ws_owner_1', projectId: projId, name: 'Sub Co',
      trade: 'Electrical', tier: 'p', status: 'active', latestVerdict: 'none',
      createdBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    const listSubs = (db, projId = 'proj_1') => getDocs(query(
      collection(db, `tenants/ws_owner_1/projects/${projId}/subcontractors`),
      where('tenantId', '==', 'ws_owner_1'), where('projectId', '==', projId), limit(50)
    ));

    // Unassigned member, inactive member, outsider, and cross-tenant owner cannot list/create/update
    await assertFails(listSubs(unassigned));
    await assertFails(listSubs(inactive));
    await assertFails(listSubs(outsider));
    await assertFails(listSubs(owner2));
    await assertFails(setDoc(doc(unassigned, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_pr17_unassigned'), makeSub('member_unassigned')));
    await assertFails(setDoc(doc(viewer, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_pr17_viewer'), makeSub('viewer_1')));
    await assertFails(setDoc(doc(inactive, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_pr17_inactive'), makeSub('inactive_1')));
    await assertFails(setDoc(doc(outsider, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_pr17_outsider'), makeSub('outsider_1')));
    await assertFails(setDoc(doc(owner2, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_pr17_owner2'), makeSub('owner_2')));

    await assertFails(updateDoc(doc(unassigned, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_1'), { name: 'Blocked', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(viewer, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_1'), { name: 'Blocked', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(inactive, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_1'), { latestVerdict: 'verified', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(outsider, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_1'), { name: 'Blocked', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(owner2, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_1'), { name: 'Blocked', updatedAt: serverTimestamp() }));

    // Assigned viewer can list only; assigned member can list/create/update on proj_1 but not immutable fields or proj_2
    assert.equal((await assertSucceeds(listSubs(viewer))).size, 1);
    assert.equal((await assertSucceeds(listSubs(member1))).size, 1);
    await assertSucceeds(setDoc(doc(member1, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_pr17_ok'), makeSub('member_1')));
    await assertSucceeds(updateDoc(doc(member1, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_1'), { name: 'Roofing Co Updated', latestVerdict: 'needs_review', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(member1, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_1'), { createdBy: 'member_1', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(member1, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_1'), { projectId: 'proj_2', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(member1, 'tenants/ws_owner_1/projects/proj_2/subcontractors/sub_pr17_p2'), makeSub('member_1', 'proj_2')));
    await assertFails(updateDoc(doc(member1, 'tenants/ws_owner_1/projects/proj_2/subcontractors/sub_2'), { name: 'Blocked P2', updatedAt: serverTimestamp() }));

    // Revoking member_1 immediately removes subcontractor list/create/update access
    await assertSucceeds(updateDoc(doc(owner, 'tenants/ws_owner_1/projects/proj_1'), {
      assignedUserIds: ['owner_1', 'viewer_1'], updatedAt: serverTimestamp()
    }));
    await assertFails(listSubs(member1));
    await assertFails(setDoc(doc(member1, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_pr17_revoked'), makeSub('member_1')));
    await assertFails(updateDoc(doc(member1, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_1'), { name: 'After Revoke', updatedAt: serverTimestamp() }));
  });

  await test('reportMetadata rejects same-size swapped/invalid keys and malformed fields', async () => {
    await env.clearFirestore();
    await seedTenant({
      extraUsers: [
        { uid: 'member_1', email: 'member@example.test', role: 'member' }
      ]
    });
    const owner = ownerDb();
    const member1 = userDb('member_1', 'member@example.test');
    await assertSucceeds(updateDoc(doc(owner, 'tenants/ws_owner_1/projects/proj_1'), {
      assignedUserIds: ['owner_1', 'member_1'], updatedAt: serverTimestamp()
    }));

    const baseOwner = validReport();
    const baseMember = { ...validReport(), createdBy: 'member_1' };
    assert.equal(Object.keys(baseOwner).length, 11);

    // Same-size (11-key) swapped unknown keys must fail for both owner and assigned member
    const swappedRawText = { ...baseOwner, rawText: 'PRIVATE OCR CONTENT' };
    delete swappedRawText.verdict;
    assert.equal(Object.keys(swappedRawText).length, 11);
    await assertFails(setDoc(doc(owner, 'reportMetadata/rpt_pr17_swap_raw'), swappedRawText));

    const swappedPdf = { ...baseMember, pdfBase64: 'JVBERi0xLjY=' };
    delete swappedPdf.ocrUsed;
    assert.equal(Object.keys(swappedPdf).length, 11);
    await assertFails(setDoc(doc(member1, 'reportMetadata/rpt_pr17_swap_pdf'), swappedPdf));

    const swappedCase = { ...baseMember, summaryID: '' };
    delete swappedCase.summaryId;
    assert.equal(Object.keys(swappedCase).length, 11);
    await assertFails(setDoc(doc(member1, 'reportMetadata/rpt_pr17_swap_case'), swappedCase));

    // Missing-key (10) and extra-key (12) payloads must fail
    const missingKey = { ...baseOwner };
    delete missingKey.verdict;
    await assertFails(setDoc(doc(owner, 'reportMetadata/rpt_pr17_missing'), missingKey));
    await assertFails(setDoc(doc(owner, 'reportMetadata/rpt_pr17_extra'), { ...baseOwner, rawText: 'PRIVATE' }));

    // Exact-11-key invalid values and createdBy spoofing must fail
    await assertFails(setDoc(doc(member1, 'reportMetadata/rpt_pr17_bad_path'), { ...baseMember, filename: '../escape.pdf' }));
    await assertFails(setDoc(doc(member1, 'reportMetadata/rpt_pr17_bad_dotdot'), { ...baseMember, filename: 'bad..name.pdf' }));
    await assertFails(setDoc(doc(member1, 'reportMetadata/rpt_pr17_bad_sumid'), { ...baseMember, summaryId: 'bad/id' }));
    await assertFails(setDoc(doc(member1, 'reportMetadata/rpt_pr17_bad_size'), { ...baseMember, reportSizeBytes: 0 }));
    await assertFails(setDoc(doc(member1, 'reportMetadata/rpt_pr17_bad_pages'), { ...baseMember, pageCount: 0 }));
    await assertFails(setDoc(doc(member1, 'reportMetadata/rpt_pr17_bad_verdict'), { ...baseMember, verdict: 'admin' }));
    await assertFails(setDoc(doc(member1, 'reportMetadata/rpt_pr17_spoof_creator'), { ...baseMember, createdBy: 'owner_1' }));

    // Positive control: assigned member can create valid 11-key reportMetadata with empty summaryId
    await assertSucceeds(setDoc(doc(member1, 'reportMetadata/rpt_pr17_valid_member'), baseMember));
  });

  await test('delete authorization is owner-only across projects and tenants (and never for tenants or self)', async () => {
    await env.clearFirestore();
    await seedTenant({
      tenantId: 'ws_owner_1', ownerId: 'owner_1',
      extraUsers: [
        { uid: 'member_1', email: 'member@example.test', role: 'member' },
        { uid: 'member_unassigned', email: 'unassigned@example.test', role: 'member' },
        { uid: 'member_temp', email: 'temp@example.test', role: 'member' },
        { uid: 'viewer_1', email: 'viewer@example.test', role: 'viewer' },
        { uid: 'inactive_1', email: 'inactive@example.test', role: 'member', active: false }
      ]
    });
    await seedTenant({ tenantId: 'ws_other_2', ownerId: 'owner_2' });

    const owner1 = ownerDb();
    const owner1Unverified = userDb('owner_1', 'owner@example.test', false);
    const owner2 = userDb('owner_2', 'owner2@example.test');
    const member1 = userDb('member_1', 'member@example.test');
    const unassigned = userDb('member_unassigned', 'unassigned@example.test');
    const viewer = userDb('viewer_1', 'viewer@example.test');
    const inactive = userDb('inactive_1', 'inactive@example.test');
    const outsider = userDb('outsider_1', 'outsider@example.test');

    await assertSucceeds(updateDoc(doc(owner1, 'tenants/ws_owner_1/projects/proj_1'), {
      assignedUserIds: ['owner_1', 'member_1', 'viewer_1', 'inactive_1'], updatedAt: serverTimestamp()
    }));
    await assertSucceeds(setDoc(doc(owner1, 'tenants/ws_owner_1/projects/proj_pr17_del'), {
      tenantId: 'ws_owner_1', name: 'Deletable Project', state: 'TX', trade: 'Roofing',
      valueBand: 'b', tier: 'p', status: 'active', assignedUserIds: ['owner_1'], createdBy: 'owner_1',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    }));
    await assertSucceeds(setDoc(doc(owner1, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_pr17_del'), {
      tenantId: 'ws_owner_1', projectId: 'proj_1', name: 'Deletable Sub',
      trade: 'Roofing', tier: 'p', status: 'active', latestVerdict: 'none',
      createdBy: 'owner_1', createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    }));
    // Summaries and reports created by member_1 prove creator cannot self-delete
    await assertSucceeds(setDoc(doc(member1, 'analysisSummaries/sum_pr17_del_t1'), {
      ...validSummary(), tenantId: 'ws_owner_1', projectId: 'proj_1', subId: 'sub_1', createdBy: 'member_1'
    }));
    await assertSucceeds(setDoc(doc(owner2, 'analysisSummaries/sum_pr17_del_t2'), {
      ...validSummary(), tenantId: 'ws_other_2', projectId: 'proj_1', subId: 'sub_1', createdBy: 'owner_2'
    }));
    await assertSucceeds(setDoc(doc(member1, 'reportMetadata/rpt_pr17_del_t1'), {
      ...validReport(), tenantId: 'ws_owner_1', projectId: 'proj_1', subId: 'sub_1', createdBy: 'member_1'
    }));
    await assertSucceeds(setDoc(doc(owner2, 'reportMetadata/rpt_pr17_del_t2'), {
      ...validReport(), tenantId: 'ws_other_2', projectId: 'proj_1', subId: 'sub_1', createdBy: 'owner_2'
    }));

    const nonOwners = [member1, unassigned, viewer, inactive, outsider, owner2];

    // Tenants can never be deleted (even by owner)
    for (const db of [owner1, owner1Unverified, ...nonOwners]) {
      await assertFails(deleteDoc(doc(db, 'tenants/ws_owner_1')));
    }

    // Membership deletion: owner cannot delete self; non-owners/unverified/cross-tenant owner denied
    await assertFails(deleteDoc(doc(owner1, 'tenants/ws_owner_1/users/owner_1')));
    await assertFails(deleteDoc(doc(owner1Unverified, 'tenants/ws_owner_1/users/member_temp')));
    for (const db of nonOwners) {
      await assertFails(deleteDoc(doc(db, 'tenants/ws_owner_1/users/member_temp')));
    }
    await assertSucceeds(deleteDoc(doc(owner1, 'tenants/ws_owner_1/users/member_temp')));

    // Project deletion: owner-only within own tenant and verified email
    for (const db of nonOwners) {
      await assertFails(deleteDoc(doc(db, 'tenants/ws_owner_1/projects/proj_1')));
    }
    await assertFails(deleteDoc(doc(owner1, 'tenants/ws_other_2/projects/proj_1')));
    await assertFails(deleteDoc(doc(owner1Unverified, 'tenants/ws_owner_1/projects/proj_pr17_del')));
    await assertSucceeds(deleteDoc(doc(owner1, 'tenants/ws_owner_1/projects/proj_pr17_del')));

    // Subcontractor deletion: owner-only within own tenant and verified email
    for (const db of nonOwners) {
      await assertFails(deleteDoc(doc(db, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_1')));
    }
    await assertFails(deleteDoc(doc(owner1, 'tenants/ws_other_2/projects/proj_1/subcontractors/sub_1')));
    await assertFails(deleteDoc(doc(owner1Unverified, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_pr17_del')));
    await assertSucceeds(deleteDoc(doc(owner1, 'tenants/ws_owner_1/projects/proj_1/subcontractors/sub_pr17_del')));

    // Analysis summary deletion: owner-only (even creator member_1 cannot delete)
    for (const db of nonOwners) {
      await assertFails(deleteDoc(doc(db, 'analysisSummaries/sum_pr17_del_t1')));
    }
    await assertFails(deleteDoc(doc(owner1, 'analysisSummaries/sum_pr17_del_t2')));
    await assertFails(deleteDoc(doc(owner1Unverified, 'analysisSummaries/sum_pr17_del_t1')));
    await assertSucceeds(deleteDoc(doc(owner1, 'analysisSummaries/sum_pr17_del_t1')));

    // Report metadata deletion: owner-only (even creator member_1 cannot delete)
    for (const db of nonOwners) {
      await assertFails(deleteDoc(doc(db, 'reportMetadata/rpt_pr17_del_t1')));
    }
    await assertFails(deleteDoc(doc(owner1, 'reportMetadata/rpt_pr17_del_t2')));
    await assertFails(deleteDoc(doc(owner1Unverified, 'reportMetadata/rpt_pr17_del_t1')));
    await assertSucceeds(deleteDoc(doc(owner1, 'reportMetadata/rpt_pr17_del_t1')));
  });
  await test('M7 manual review tasks are project-scoped, metadata-only, and retained as an audit trail', async () => {
    await seedTenant({
      tenantId: 'ws_review',
      ownerId: 'review_owner',
      extraUsers: [
        { uid: 'review_member', email: 'review-member@example.test', role: 'member' },
        { uid: 'review_viewer', email: 'review-viewer@example.test', role: 'viewer' },
        { uid: 'review_unassigned', email: 'review-unassigned@example.test', role: 'member' }
      ]
    });
    const owner = userDb('review_owner', 'owner@example.test');
    await assertSucceeds(updateDoc(doc(owner, 'tenants/ws_review/projects/proj_1'), {
      assignedUserIds: ['review_owner', 'review_member', 'review_viewer'],
      updatedAt: serverTimestamp()
    }));
    const taskPath = 'tenants/ws_review/projects/proj_1/reviewTasks/task_1';
    const ownerTaskRef = doc(owner, taskPath);
    const task = {
      tenantId: 'ws_review', projectId: 'proj_1', subId: 'sub_1',
      category: 'endorsement_review', title: 'Confirm AI endorsement copy',
      status: 'open', priority: 'high',
      createdBy: 'review_owner', updatedBy: 'review_owner',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    };
    await assertSucceeds(setDoc(ownerTaskRef, task));

    const member = userDb('review_member', 'review-member@example.test');
    const memberTaskRef = doc(member, taskPath);
    await assertSucceeds(getDoc(memberTaskRef));
    const memberTasks = await assertSucceeds(getDocs(query(
      collection(member, 'tenants/ws_review/projects/proj_1/reviewTasks'),
      orderBy('createdAt', 'desc'), limit(50)
    )));
    assert.equal(memberTasks.size, 1);
    await assertSucceeds(updateDoc(memberTaskRef, {
      status: 'in_review', updatedBy: 'review_member', updatedAt: serverTimestamp()
    }));

    const viewer = userDb('review_viewer', 'review-viewer@example.test');
    const viewerTaskRef = doc(viewer, taskPath);
    await assertSucceeds(getDoc(viewerTaskRef));
    await assertFails(updateDoc(viewerTaskRef, {
      status: 'resolved', updatedBy: 'review_viewer', updatedAt: serverTimestamp()
    }));

    const unassigned = userDb('review_unassigned', 'review-unassigned@example.test');
    const unassignedTaskRef = doc(unassigned, taskPath);
    await assertFails(getDoc(unassignedTaskRef));
    await assertFails(getDocs(query(
      collection(unassigned, 'tenants/ws_review/projects/proj_1/reviewTasks'),
      orderBy('createdAt', 'desc'), limit(50)
    )));

    await assertFails(setDoc(doc(owner, 'tenants/ws_review/projects/proj_1/reviewTasks/task_missing_sub'), {
      ...task, subId: 'missing_sub'
    }));
    await assertFails(setDoc(doc(owner, 'tenants/ws_review/projects/proj_1/reviewTasks/task_bad_category'), {
      ...task, category: 'unsupported'
    }));
    await assertFails(setDoc(doc(owner, 'tenants/ws_review/projects/proj_1/reviewTasks/task_extra_content'), {
      ...task, ocrText: 'must never be stored'
    }));
    await assertFails(deleteDoc(ownerTaskRef));
  });


}

try {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { host: FIRESTORE_HOST.split(':')[0], port: Number(FIRESTORE_HOST.split(':')[1]), rules }
  });
  await test('Firebase Auth Emulator: sign-up, sign-in, email verification, and password reset', runAuthEmulatorTests);
  await runFirestoreRulesTests();
} finally {
  if (env) await env.cleanup();
}

console.log(`\\nFirebase emulator tests: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
