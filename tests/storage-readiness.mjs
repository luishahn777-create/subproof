import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  ALLOWED_AUDIT_KEYS,
  ALLOWED_DOCUMENT_KEYS,
  ALLOWED_INTENT_KEYS,
  CANONICAL_PDF_MIME,
  DEFAULT_RETENTION_POLICY,
  MAX_DOCUMENT_BYTES,
  MAX_DOWNLOAD_CAPABILITY_TTL_SECONDS,
  MAX_UPLOAD_INTENT_TTL_SECONDS,
  STORAGE_MODE,
  authorizeDocumentAction,
  buildDocumentAuditEvent,
  buildDocumentMetadataRecord,
  buildUploadIntentRecord,
  canTransitionDocumentStatus,
  canTransitionIntentStatus,
  evaluateStorageReadiness,
  generateOpaqueObjectKey,
  isValidOpaqueObjectKey,
  isValidSha256Hex,
  sanitizeStorageError,
  validateFinalizePayload,
  validateUploadIntentRequest
} from '../js/storage/document-policy.js';
import {
  REQUIRED_ADAPTER_METHODS,
  StorageNotConfiguredError,
  assertValidStorageAdapter,
  createDisabledStorageAdapter,
  defaultDocumentStorageAdapter,
  validateStorageProviderConfig
} from '../js/storage/document-store.js';
import { computeFileSha256 } from '../js/io/file-security.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);
const PDF_HEADER = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const TS = { _methodName: 'serverTimestamp' };

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('PASS ' + name);
  } catch (err) {
    failed++;
    console.log('FAIL ' + name + '\n      ' + (err?.stack || err?.message || err));
  }
}

await test('M4.2 disabled default adapter fails closed with no fake upload', async () => {
  assertValidStorageAdapter(defaultDocumentStorageAdapter);
  assert.equal(defaultDocumentStorageAdapter.providerId, 'none');
  assert.equal(defaultDocumentStorageAdapter.isConfigured, false);
  const readiness = defaultDocumentStorageAdapter.getReadiness();
  assert.equal(readiness.ready, false);
  assert.equal(readiness.mode, STORAGE_MODE.BROWSER_LOCAL_ONLY);
  assert.ok(readiness.blockers.length >= 8);

  const adapter = createDisabledStorageAdapter();
  for (const method of REQUIRED_ADAPTER_METHODS) {
    await assert.rejects(
      () => adapter[method]({ tenantId: 't1', projectId: 'p1', documentId: 'd1' }),
      err => err instanceof StorageNotConfiguredError && err.code === 'storage_not_configured' && err.httpStatus === 503
    );
  }
});

await test('M4.2 provider config validator rejects public buckets, secrets, wildcard CORS, and unapproved activation', () => {
  assert.equal(validateStorageProviderConfig({}).ok, true);
  assert.equal(validateStorageProviderConfig({ provider: 'none', corsOrigins: ['https://app.subproof.example'] }).ok, true);

  assert.equal(validateStorageProviderConfig({ secretAccessKey: 'x' }).ok, false);
  assert.equal(validateStorageProviderConfig({ r2ApiToken: 'x' }).ok, false);
  assert.equal(validateStorageProviderConfig({ serviceAccountKey: 'x' }).ok, false);
  assert.equal(validateStorageProviderConfig({ publicAccess: true }).ok, false);
  assert.equal(validateStorageProviderConfig({ publicUrl: 'https://cdn.example.com' }).ok, false);
  assert.equal(validateStorageProviderConfig({ allowPublicListing: true }).ok, false);
  assert.equal(validateStorageProviderConfig({ endpoint: 'http://example.com' }).ok, false);
  assert.equal(validateStorageProviderConfig({ endpoint: 'https://pub-1234.r2.dev' }).ok, false);
  assert.equal(validateStorageProviderConfig({ corsOrigins: ['*'] }).ok, false);
  assert.equal(validateStorageProviderConfig({ uploadIntentTtlSeconds: MAX_UPLOAD_INTENT_TTL_SECONDS + 1 }).ok, false);
  assert.equal(validateStorageProviderConfig({ downloadCapabilityTtlSeconds: MAX_DOWNLOAD_CAPABILITY_TTL_SECONDS + 1 }).ok, false);
  assert.equal(validateStorageProviderConfig({ provider: 'cloudflare_r2', billingGateApproved: false, privateBucketProvisioned: true, stagingSyntheticTestsPassed: true }).ok, false);
  assert.equal(validateStorageProviderConfig({ provider: 'cloudflare_r2', billingGateApproved: true, privateBucketProvisioned: false, stagingSyntheticTestsPassed: true }).ok, false);
  assert.equal(validateStorageProviderConfig({ provider: 'cloudflare_r2', billingGateApproved: true, privateBucketProvisioned: true, stagingSyntheticTestsPassed: false }).ok, false);

  const readyCheck = evaluateStorageReadiness({
    provider: 'cloudflare_r2',
    billingGateApproved: true,
    privateBucketProvisioned: true,
    serverAuthVerified: true,
    corsOrigins: ['https://app.subproof.example'],
    retentionPolicyDefined: true,
    malwareScanDecided: true,
    stagingSyntheticTestsPassed: true
  });
  assert.equal(readyCheck.ready, true);
  assert.equal(readyCheck.mode, STORAGE_MODE.PRIVATE_PROVIDER_ACTIVE);
});

await test('M4.2 opaque object keys are unique, tenant/project scoped, and reject traversal/URLs', () => {
  const k1 = generateOpaqueObjectKey({ tenantId: 'ws_t1', projectId: 'proj_1' });
  const k2 = generateOpaqueObjectKey({ tenantId: 'ws_t1', projectId: 'proj_1' });
  assert.notEqual(k1, k2);
  assert.equal(isValidOpaqueObjectKey(k1, { tenantId: 'ws_t1', projectId: 'proj_1' }), true);
  assert.equal(isValidOpaqueObjectKey(k1, { tenantId: 'ws_t2', projectId: 'proj_1' }), false);
  assert.equal(isValidOpaqueObjectKey(k1, { tenantId: 'ws_t1', projectId: 'proj_2' }), false);

  assert.throws(() => generateOpaqueObjectKey({ tenantId: '../evil', projectId: 'proj_1' }));
  for (const bad of [
    'tenants/ws_t1/projects/proj_1/docs/../../secret.pdf',
    'https://example.com/file.pdf',
    'r2://bucket/key.pdf',
    'public/tenants/ws_t1/projects/proj_1/docs/' + 'a'.repeat(32) + '.pdf',
    'tenants/ws_t1/projects/proj_1/docs/user-filename.pdf',
    'tenants/ws_t1/projects/proj_1/docs/' + 'a'.repeat(32) + '.pdf?sig=1'
  ]) {
    assert.equal(isValidOpaqueObjectKey(bad), false, `should reject key: ${bad}`);
  }
});

await test('M4.2 upload intent validation enforces canonical PDF MIME, size, extension, and IDs', () => {
  const valid = validateUploadIntentRequest({
    tenantId: 'ws_t1',
    projectId: 'proj_1',
    subId: 'sub_1',
    filename: '../../dir/ACORD 25.pdf',
    contentType: 'application/pdf',
    sizeBytes: 2048,
    expectedSha256: SHA_A
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.normalized.filename, 'ACORD 25.pdf');
  assert.equal(valid.normalized.contentType, CANONICAL_PDF_MIME);

  const cases = [
    [{ tenantId: '../bad', projectId: 'p1', subId: 's1', filename: 'a.pdf', contentType: 'application/pdf', sizeBytes: 100 }, 'invalid_id'],
    [{ tenantId: 't1', projectId: 'p1', subId: 's1', filename: 'a.txt', contentType: 'application/pdf', sizeBytes: 100 }, 'invalid_extension'],
    [{ tenantId: 't1', projectId: 'p1', subId: 's1', filename: 'a.pdf', contentType: 'application/x-pdf', sizeBytes: 100 }, 'invalid_mime_type'],
    [{ tenantId: 't1', projectId: 'p1', subId: 's1', filename: 'a.pdf', contentType: 'text/html', sizeBytes: 100 }, 'invalid_mime_type'],
    [{ tenantId: 't1', projectId: 'p1', subId: 's1', filename: 'a.pdf', contentType: 'application/pdf', sizeBytes: 0 }, 'empty_file'],
    [{ tenantId: 't1', projectId: 'p1', subId: 's1', filename: 'a.pdf', contentType: 'application/pdf', sizeBytes: -5 }, 'empty_file'],
    [{ tenantId: 't1', projectId: 'p1', subId: 's1', filename: 'a.pdf', contentType: 'application/pdf', sizeBytes: MAX_DOCUMENT_BYTES + 1 }, 'file_too_large'],
    [{ tenantId: 't1', projectId: 'p1', subId: 's1', filename: 'a.pdf', contentType: 'application/pdf', sizeBytes: 10.5 }, 'invalid_request'],
    [{ tenantId: 't1', projectId: 'p1', subId: 's1', filename: 'a.pdf', contentType: 'application/pdf', sizeBytes: 100, expectedSha256: 'not-a-hash' }, 'invalid_request']
  ];
  for (const [input, expectedCode] of cases) {
    assert.equal(validateUploadIntentRequest(input).code, expectedCode);
  }
});

await test('M4.2 finalize validation blocks replay, expiry, size/MIME/signature spoofing, and checksum mismatch', () => {
  const objectKey = generateOpaqueObjectKey({ tenantId: 'ws_t1', projectId: 'proj_1' });
  const nowMs = 1_700_000_000_000;
  const intent = buildUploadIntentRecord({
    intentId: 'int_1',
    documentId: 'doc_1',
    tenantId: 'ws_t1',
    projectId: 'proj_1',
    subId: 'sub_1',
    createdBy: 'owner_1',
    objectKey,
    filename: 'coi.pdf',
    expectedSizeBytes: 1024,
    expectedSha256: SHA_A,
    createdAtMs: nowMs,
    expiresAtMs: nowMs + MAX_UPLOAD_INTENT_TTL_SECONDS * 1000
  });
  assert.deepEqual(Object.keys(intent).sort(), [...ALLOWED_INTENT_KEYS].sort());

  assert.equal(validateFinalizePayload({
    intent, actualSizeBytes: 1024, actualContentType: 'application/pdf', headerBytes: PDF_HEADER, sha256: SHA_A, nowMs: nowMs + 1000
  }).ok, true);

  // Expired
  assert.equal(validateFinalizePayload({
    intent, actualSizeBytes: 1024, actualContentType: 'application/pdf', headerBytes: PDF_HEADER, sha256: SHA_A, nowMs: nowMs + MAX_UPLOAD_INTENT_TTL_SECONDS * 1000
  }).code, 'intent_expired');

  // Replayed / consumed
  assert.equal(validateFinalizePayload({
    intent: { ...intent, status: 'consumed' }, actualSizeBytes: 1024, actualContentType: 'application/pdf', headerBytes: PDF_HEADER, sha256: SHA_A, nowMs: nowMs + 1000
  }).code, 'intent_already_used');

  // Size mismatch
  assert.equal(validateFinalizePayload({
    intent, actualSizeBytes: 2048, actualContentType: 'application/pdf', headerBytes: PDF_HEADER, sha256: SHA_A, nowMs: nowMs + 1000
  }).code, 'size_mismatch');

  // MIME mismatch
  assert.equal(validateFinalizePayload({
    intent, actualSizeBytes: 1024, actualContentType: 'text/plain', headerBytes: PDF_HEADER, sha256: SHA_A, nowMs: nowMs + 1000
  }).code, 'invalid_mime_type');

  // Spoofed non-PDF magic bytes (ZIP signature)
  assert.equal(validateFinalizePayload({
    intent, actualSizeBytes: 1024, actualContentType: 'application/pdf', headerBytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14]), sha256: SHA_A, nowMs: nowMs + 1000
  }).code, 'invalid_pdf_signature');

  // Checksum mismatch
  assert.equal(validateFinalizePayload({
    intent, actualSizeBytes: 1024, actualContentType: 'application/pdf', headerBytes: PDF_HEADER, sha256: SHA_B, nowMs: nowMs + 1000
  }).code, 'checksum_mismatch');
});

await test('M4.2 authorization matrix enforces tenant, project, subcontractor, email verification, role, and creator-delete rules', () => {
  const tenant = { id: 'ws_t1', ownerId: 'owner_1', isActive: true };
  const project = { id: 'proj_1', tenantId: 'ws_t1', assignedUserIds: ['owner_1', 'member_1', 'viewer_1'] };
  const legacyProject = { id: 'proj_legacy', tenantId: 'ws_t1' }; // no assignedUserIds
  const sub = { id: 'sub_1', tenantId: 'ws_t1', projectId: 'proj_1' };
  const otherSub = { id: 'sub_other', tenantId: 'ws_t2', projectId: 'proj_1' };
  const key = generateOpaqueObjectKey({ tenantId: 'ws_t1', projectId: 'proj_1' });
  const docByMember = { tenantId: 'ws_t1', projectId: 'proj_1', subId: 'sub_1', createdBy: 'member_1', objectKey: key, status: 'available' };
  const docByOwner = { tenantId: 'ws_t1', projectId: 'proj_1', subId: 'sub_1', createdBy: 'owner_1', objectKey: key, status: 'available' };

  const owner = { uid: 'owner_1', emailVerified: true };
  const ownerMem = { userId: 'owner_1', tenantId: 'ws_t1', role: 'owner', isActive: true };
  const member = { uid: 'member_1', emailVerified: true };
  const memberMem = { userId: 'member_1', tenantId: 'ws_t1', role: 'member', isActive: true };
  const viewer = { uid: 'viewer_1', emailVerified: true };
  const viewerMem = { userId: 'viewer_1', tenantId: 'ws_t1', role: 'viewer', isActive: true };
  const outsider = { uid: 'outsider_9', emailVerified: true };
  const outsiderMem = { userId: 'outsider_9', tenantId: 'ws_t1', role: 'member', isActive: true };

  // Unauthenticated & unverified email denied
  assert.equal(authorizeDocumentAction({ actor: null, tenant, membership: ownerMem, project, subcontractor: sub, action: 'upload_intent' }).code, 'unauthenticated');
  assert.equal(authorizeDocumentAction({ actor: { uid: 'owner_1', emailVerified: false }, tenant, membership: ownerMem, project, document: docByOwner, action: 'download' }).code, 'email_unverified');

  // Inactive tenant & inactive member & admin role denied
  assert.equal(authorizeDocumentAction({ actor: owner, tenant: { ...tenant, isActive: false }, membership: ownerMem, project, action: 'list' }).code, 'tenant_inactive');
  assert.equal(authorizeDocumentAction({ actor: member, tenant, membership: { ...memberMem, isActive: false }, project, action: 'list' }).code, 'member_inactive');
  assert.equal(authorizeDocumentAction({ actor: owner, tenant, membership: { ...ownerMem, role: 'admin' }, project, action: 'list' }).code, 'permission_denied');

  // Cross-tenant project, sub, doc, or object key denied
  assert.equal(authorizeDocumentAction({ actor: owner, tenant, membership: ownerMem, project: { ...project, tenantId: 'ws_t2' }, action: 'list' }).code, 'permission_denied');
  assert.equal(authorizeDocumentAction({ actor: owner, tenant, membership: ownerMem, project, subcontractor: otherSub, action: 'upload_intent' }).code, 'permission_denied');
  assert.equal(authorizeDocumentAction({ actor: owner, tenant, membership: ownerMem, project, document: { ...docByOwner, tenantId: 'ws_t2' }, action: 'download' }).code, 'permission_denied');
  assert.equal(authorizeDocumentAction({ actor: owner, tenant, membership: ownerMem, project, document: { ...docByOwner, objectKey: generateOpaqueObjectKey({ tenantId: 'ws_t2', projectId: 'proj_1' }) }, action: 'download' }).code, 'permission_denied');
  assert.equal(authorizeDocumentAction({ actor: owner, tenant, membership: ownerMem, project, subcontractor: sub, document: { ...docByOwner, subId: 'sub_other' }, action: 'download' }).code, 'permission_denied');

  // Legacy project: owner allowed, non-owner denied
  assert.equal(authorizeDocumentAction({ actor: owner, tenant, membership: ownerMem, project: legacyProject, action: 'list' }).allowed, true);
  assert.equal(authorizeDocumentAction({ actor: member, tenant, membership: memberMem, project: legacyProject, action: 'list' }).allowed, false);

  // Unassigned member denied
  assert.equal(authorizeDocumentAction({ actor: outsider, tenant, membership: outsiderMem, project, subcontractor: sub, action: 'upload_intent' }).allowed, false);

  // Viewer read-only (available docs only)
  assert.equal(authorizeDocumentAction({ actor: viewer, tenant, membership: viewerMem, project, subcontractor: sub, document: docByOwner, action: 'download' }).allowed, true);
  assert.equal(authorizeDocumentAction({ actor: viewer, tenant, membership: viewerMem, project, subcontractor: sub, action: 'upload_intent' }).allowed, false);
  assert.equal(authorizeDocumentAction({ actor: viewer, tenant, membership: viewerMem, project, subcontractor: sub, action: 'finalize_upload' }).allowed, false);
  assert.equal(authorizeDocumentAction({ actor: viewer, tenant, membership: viewerMem, project, subcontractor: sub, document: docByOwner, action: 'delete' }).allowed, false);
  assert.equal(authorizeDocumentAction({ actor: viewer, tenant, membership: viewerMem, project, document: docByOwner, action: 'download' }).allowed, false, 'document access must fail closed when subcontractor lookup is omitted');

  // Assigned member: upload/download allowed; delete own allowed; delete other member's doc denied by default
  assert.equal(authorizeDocumentAction({ actor: member, tenant, membership: memberMem, project, subcontractor: sub, action: 'upload_intent' }).allowed, true);
  assert.equal(authorizeDocumentAction({ actor: member, tenant, membership: memberMem, project, subcontractor: sub, document: docByMember, action: 'download' }).allowed, true);
  assert.equal(authorizeDocumentAction({ actor: member, tenant, membership: memberMem, project, subcontractor: sub, document: docByMember, action: 'delete' }).allowed, true);
  assert.equal(authorizeDocumentAction({ actor: member, tenant, membership: memberMem, project, subcontractor: sub, document: docByOwner, action: 'delete' }).allowed, false);

  // Owner can delete any tenant document; deleting already-deleted doc is idempotent
  assert.equal(authorizeDocumentAction({ actor: owner, tenant, membership: ownerMem, project, subcontractor: sub, document: docByMember, action: 'delete' }).allowed, true);
  assert.equal(authorizeDocumentAction({ actor: owner, tenant, membership: ownerMem, project, subcontractor: sub, document: { ...docByMember, status: 'deleted' }, action: 'delete' }).idempotent, true);

  // Non-available documents cannot be downloaded
  for (const st of ['pending', 'deleting', 'deleted', 'rejected']) {
    assert.equal(authorizeDocumentAction({ actor: owner, tenant, membership: ownerMem, project, subcontractor: sub, document: { ...docByOwner, status: st }, action: 'download' }).code, 'document_unavailable');
  }
});

await test('M4.2 lifecycle state machines, minimization allowlists, retention default, and error sanitization', () => {
  assert.equal(canTransitionDocumentStatus('pending', 'available'), true);
  assert.equal(canTransitionDocumentStatus('available', 'deleting'), true);
  assert.equal(canTransitionDocumentStatus('deleting', 'deleted'), true);
  assert.equal(canTransitionDocumentStatus('deleted', 'available'), false);
  assert.equal(canTransitionDocumentStatus('rejected', 'available'), false);

  assert.equal(canTransitionIntentStatus('pending', 'consumed'), true);
  assert.equal(canTransitionIntentStatus('consumed', 'pending'), false);
  assert.equal(canTransitionIntentStatus('expired', 'consumed'), false);

  assert.equal(DEFAULT_RETENTION_POLICY.policyDefined, false);
  assert.equal(DEFAULT_RETENTION_POLICY.autoDeleteDays, null);
  assert.equal(DEFAULT_RETENTION_POLICY.mode, 'manual_owner_authorized_delete_only');

  const key = generateOpaqueObjectKey({ tenantId: 'ws_t1', projectId: 'proj_1' });
  const docMeta = buildDocumentMetadataRecord({
    tenantId: 'ws_t1', projectId: 'proj_1', subId: 'sub_1', createdBy: 'owner_1',
    objectKey: key, filename: '../../bad/file.pdf', sizeBytes: 1234, sha256: SHA_A,
    status: 'available', createdAt: TS, updatedAt: TS
  });
  assert.deepEqual(Object.keys(docMeta).sort(), [...ALLOWED_DOCUMENT_KEYS].sort());
  assert.equal(docMeta.filename, 'file.pdf');
  assert.throws(() => buildDocumentMetadataRecord({
    tenantId: 'ws_t1', projectId: 'proj_1', subId: 'sub_1', createdBy: 'owner_1',
    objectKey: 'https://public.example.com/file.pdf', filename: 'a.pdf', sizeBytes: 1234, sha256: SHA_A,
    status: 'available', createdAt: TS, updatedAt: TS
  }));

  const audit = buildDocumentAuditEvent({
    eventId: 'evt_1', tenantId: 'ws_t1', projectId: 'proj_1', subId: 'sub_1', documentId: 'doc_1',
    actorUid: 'owner_1', action: 'download', outcome: 'denied', reasonCode: 'member_inactive', occurredAt: TS
  });
  assert.deepEqual(Object.keys(audit).sort(), [...ALLOWED_AUDIT_KEYS].sort());
  assert.throws(() => buildDocumentAuditEvent({
    eventId: 'evt_2', tenantId: 'ws_t1', projectId: 'proj_1', actorUid: 'owner_1',
    action: 'download', outcome: 'denied', reasonCode: 'BAD-CODE!', occurredAt: TS
  }));

  // Intent TTL above 5 minutes rejected
  assert.throws(() => buildUploadIntentRecord({
    intentId: 'int_ttl', documentId: 'doc_1', tenantId: 'ws_t1', projectId: 'proj_1', subId: 'sub_1',
    createdBy: 'owner_1', objectKey: key, filename: 'a.pdf', expectedSizeBytes: 100,
    createdAtMs: 1000, expiresAtMs: 1000 + MAX_UPLOAD_INTENT_TTL_SECONDS * 1000 + 1
  }));

  // Error sanitization strips internal details
  const sanitized = sanitizeStorageError(new Error('R2 secret bucket subproof-prod-private key tenants/ws_1/docs/abc.pdf failed'));
  assert.equal(sanitized.code, 'internal_error');
  assert.equal(sanitized.httpStatus, 500);
  assert.equal(sanitized.message.includes('subproof-prod-private'), false);
  assert.equal(sanitized.message.includes('tenants/'), false);
  assert.equal(sanitizeStorageError('permission_denied').httpStatus, 403);
});

await test('M4.2 local SHA-256 helper produces valid lowercase hex digest', async () => {
  const bytes = new TextEncoder().encode('%PDF-1.7\nSubProof synthetic test');
  const fake = { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
  const digest = await computeFileSha256(fake);
  assert.equal(isValidSha256Hex(digest), true);
  assert.equal(digest, await computeFileSha256(fake));
});

await test('M4.2 repo invariants: rules locked closed, no provider SDKs/secrets, build manifests include file-security & storage', async () => {
  const rules = await readFile(`${ROOT}/firestore.rules`, 'utf8');
  for (const col of ['documents', 'documentUploadIntents', 'documentAuditEvents']) {
    const re = new RegExp(`match \\/${col}\\/\\{[^}]+\\}\\s*\\{\\s*allow read, write: if false;\\s*\\}`);
    assert.ok(re.test(rules), `firestore.rules must explicitly default-deny /${col}`);
  }

  for (const rel of [
    'js/storage/document-policy.js',
    'js/storage/document-store.js',
    'js/io/file-security.js',
    'js/cloud/firebase-client.js',
    'js/ui/app.js',
    'js/ui/workspace.js'
  ]) {
    const src = await readFile(`${ROOT}/${rel}`, 'utf8');
    const pattern = rel === 'js/storage/document-store.js'
      ? /firebase\/storage|firebase-storage|@aws-sdk|cloudflare:workers|wrangler|https?:\/\/[^\s'"`]*r2\.dev/i
      : /firebase\/storage|firebase-storage|@aws-sdk|cloudflare:workers|r2\.dev|wrangler/i;
    assert.equal(pattern.test(src), false, `unexpected provider SDK/ref in ${rel}`);
  }

  const buildStatic = await readFile(`${ROOT}/scripts/build-static.mjs`, 'utf8');
  const makeZip = await readFile(`${ROOT}/scripts/make-zip.mjs`, 'utf8');
  for (const req of ['js/io/file-security.js', 'js/storage/document-policy.js', 'js/storage/document-store.js']) {
    assert.ok(buildStatic.includes(req), `build-static.mjs missing ${req}`);
    assert.ok(makeZip.includes(req), `make-zip.mjs missing ${req}`);
  }
});

console.log(`\nStorage readiness tests: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
