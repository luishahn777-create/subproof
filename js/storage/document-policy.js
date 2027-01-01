// M4.2 — Private Document Storage Readiness Policy & Pure Validation Module.
// Pure, zero-network module shared across browser, Node tests, and a future authenticated API worker.
// DOES NOT connect to any storage provider, issue real signed URLs, or store PDFs in Firestore.

import { MAX_PDF_BYTES, validatePdfSize, hasPdfSignature } from '../io/pdf-core.js';
import {
  ALLOWED_ROLES,
  assertNoForbiddenDocumentContent,
  isValidId,
  sanitizeFilenameForMeta
} from '../cloud/schema.js';

export const STORAGE_POLICY_VERSION = 'm4.2-readiness-v1';

export const STORAGE_MODE = Object.freeze({
  BROWSER_LOCAL_ONLY: 'browser_local_only',
  PRIVATE_PROVIDER_ACTIVE: 'private_provider_active'
});

export const CANONICAL_PDF_MIME = 'application/pdf';
export const ALLOWED_DOCUMENT_MIME_TYPES = Object.freeze([CANONICAL_PDF_MIME]);
export const MAX_DOCUMENT_BYTES = MAX_PDF_BYTES; // 15 MiB (15,728,640 bytes)
export const MAX_UPLOAD_INTENT_TTL_SECONDS = 300; // 5 minutes max
export const MAX_DOWNLOAD_CAPABILITY_TTL_SECONDS = 60; // 1 minute max
export const MAX_SHA256_LEN = 64;

export const DOCUMENT_STATUSES = Object.freeze([
  'pending',
  'available',
  'deleting',
  'deleted',
  'rejected'
]);

export const INTENT_STATUSES = Object.freeze([
  'pending',
  'consumed',
  'expired',
  'rejected'
]);

export const DOCUMENT_ACTIONS = Object.freeze([
  'upload_intent',
  'finalize_upload',
  'download',
  'delete',
  'list'
]);

export const AUDIT_OUTCOMES = Object.freeze(['allowed', 'denied', 'succeeded', 'failed']);

export const ALLOWED_DOCUMENT_KEYS = Object.freeze([
  'tenantId',
  'projectId',
  'subId',
  'createdBy',
  'objectKey',
  'filename',
  'contentType',
  'sizeBytes',
  'sha256',
  'status',
  'createdAt',
  'updatedAt',
  'deletedAt',
  'deletedBy'
]);

export const ALLOWED_INTENT_KEYS = Object.freeze([
  'intentId',
  'documentId',
  'tenantId',
  'projectId',
  'subId',
  'createdBy',
  'objectKey',
  'filename',
  'expectedContentType',
  'expectedSizeBytes',
  'expectedSha256',
  'status',
  'createdAtMs',
  'expiresAtMs',
  'consumedAtMs'
]);

export const ALLOWED_AUDIT_KEYS = Object.freeze([
  'eventId',
  'tenantId',
  'projectId',
  'subId',
  'documentId',
  'actorUid',
  'action',
  'outcome',
  'reasonCode',
  'occurredAt'
]);

// Explicit retention default: no automatic retention window is invented prior to product/legal sign-off.
export const DEFAULT_RETENTION_POLICY = Object.freeze({
  policyDefined: false,
  mode: 'manual_owner_authorized_delete_only',
  autoDeleteDays: null,
  backupErasureWindowDays: null,
  legalHoldSupported: false
});

const DOCUMENT_TRANSITIONS = Object.freeze({
  pending: new Set(['available', 'rejected', 'deleting', 'deleted']),
  available: new Set(['deleting']),
  deleting: new Set(['deleted', 'deleting']),
  deleted: new Set([]),
  rejected: new Set(['deleting', 'deleted'])
});

const INTENT_TRANSITIONS = Object.freeze({
  pending: new Set(['consumed', 'expired', 'rejected']),
  consumed: new Set([]),
  expired: new Set([]),
  rejected: new Set([])
});

const OPAQUE_KEY_RE = /^tenants\/([a-zA-Z0-9_-]{1,128})\/projects\/([a-zA-Z0-9_-]{1,128})\/docs\/([a-f0-9]{32})\.pdf$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
const URL_SCHEME_RE = /^(?:https?|ftp|s3|gs|r2|data|javascript):/i;
const FORBIDDEN_AUDIT_KEYS = new Set([
  'email', 'displayname', 'filename', 'objectkey', 'token', 'idtoken',
  'authorization', 'signedurl', 'uploadurl', 'downloadurl', 'url',
  'pdf', 'pdfbytes', 'pdfbase64', 'ocrtext', 'rawtext', 'extractedtext',
  'findings', 'ipaddress', 'useragent', 'stack', 'error'
]);

const SAFE_ERROR_MAP = Object.freeze({
  storage_not_configured: {
    httpStatus: 503,
    message: 'Private cloud document storage is not enabled. Original PDFs remain local to your browser.'
  },
  unauthenticated: {
    httpStatus: 401,
    message: 'Sign in to access private documents.'
  },
  email_unverified: {
    httpStatus: 403,
    message: 'Verify your email address before accessing private documents.'
  },
  permission_denied: {
    httpStatus: 403,
    message: 'You do not have permission to perform this document action.'
  },
  tenant_inactive: {
    httpStatus: 403,
    message: 'This workspace is inactive.'
  },
  member_inactive: {
    httpStatus: 403,
    message: 'Active workspace membership is required.'
  },
  invalid_request: {
    httpStatus: 400,
    message: 'The document request is invalid.'
  },
  invalid_id: {
    httpStatus: 400,
    message: 'Invalid document identifier.'
  },
  invalid_extension: {
    httpStatus: 400,
    message: 'Only PDF files are accepted.'
  },
  invalid_mime_type: {
    httpStatus: 415,
    message: 'Only application/pdf documents are accepted.'
  },
  empty_file: {
    httpStatus: 400,
    message: 'The selected file is empty.'
  },
  file_too_large: {
    httpStatus: 413,
    message: 'The file exceeds the 15 MB upload limit.'
  },
  invalid_pdf_signature: {
    httpStatus: 400,
    message: 'The uploaded file does not contain a valid PDF header.'
  },
  size_mismatch: {
    httpStatus: 400,
    message: 'Uploaded file size does not match the upload intent.'
  },
  checksum_mismatch: {
    httpStatus: 400,
    message: 'Uploaded file integrity check failed.'
  },
  intent_expired: {
    httpStatus: 410,
    message: 'Upload intent has expired. Request a new upload.'
  },
  intent_already_used: {
    httpStatus: 409,
    message: 'Upload intent has already been processed.'
  },
  document_not_found: {
    httpStatus: 404,
    message: 'Document not found.'
  },
  document_unavailable: {
    httpStatus: 409,
    message: 'Document is not currently available.'
  },
  invalid_state_transition: {
    httpStatus: 409,
    message: 'Invalid document state transition.'
  },
  rate_limited: {
    httpStatus: 429,
    message: 'Too many document requests. Please try again shortly.'
  },
  internal_error: {
    httpStatus: 500,
    message: 'Document operation could not be completed.'
  }
});

function randomHex32() {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj) {
    throw new Error('Cryptographically secure random generator is unavailable.');
  }
  if (typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }
  if (typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID().replace(/-/g, '').toLowerCase();
  }
  throw new Error('Cryptographically secure random generator is unavailable.');
}

function assertExactKeys(obj, allowed, label) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error(`${label} must be a plain object.`);
  }
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(obj)) {
    if (!allowedSet.has(key)) {
      throw new Error(`Disallowed field "${key}" in ${label}`);
    }
  }
  for (const key of allowed) {
    if (!(key in obj)) {
      throw new Error(`Missing required field "${key}" in ${label}`);
    }
  }
}

export function isValidSha256Hex(value) {
  return typeof value === 'string' && value.length === MAX_SHA256_LEN && SHA256_HEX_RE.test(value);
}

export function generateOpaqueObjectKey({ tenantId, projectId }) {
  if (!isValidId(tenantId) || !isValidId(projectId)) {
    throw new Error('Valid tenantId and projectId are required to generate an opaque object key.');
  }
  const token = randomHex32();
  return `tenants/${tenantId}/projects/${projectId}/docs/${token}.pdf`;
}

export function isValidOpaqueObjectKey(key, { tenantId = null, projectId = null } = {}) {
  if (typeof key !== 'string' || key.length === 0 || key.length > 320) return false;
  if (URL_SCHEME_RE.test(key) || key.includes('..') || key.includes('\\') || key.includes('?') || key.includes('#')) {
    return false;
  }
  const match = key.match(OPAQUE_KEY_RE);
  if (!match) return false;
  if (tenantId !== null && match[1] !== tenantId) return false;
  if (projectId !== null && match[2] !== projectId) return false;
  return true;
}

export function canTransitionDocumentStatus(fromStatus, toStatus) {
  if (!DOCUMENT_STATUSES.includes(fromStatus) || !DOCUMENT_STATUSES.includes(toStatus)) {
    return false;
  }
  return DOCUMENT_TRANSITIONS[fromStatus].has(toStatus);
}

export function canTransitionIntentStatus(fromStatus, toStatus) {
  if (!INTENT_STATUSES.includes(fromStatus) || !INTENT_STATUSES.includes(toStatus)) {
    return false;
  }
  return INTENT_TRANSITIONS[fromStatus].has(toStatus);
}

export function validateUploadIntentRequest(input, { maxBytes = MAX_DOCUMENT_BYTES } = {}) {
  if (!input || typeof input !== 'object') {
    return { ok: false, code: 'invalid_request', error: SAFE_ERROR_MAP.invalid_request.message };
  }
  if (!isValidId(input.tenantId) || !isValidId(input.projectId) || !isValidId(input.subId)) {
    return { ok: false, code: 'invalid_id', error: SAFE_ERROR_MAP.invalid_id.message };
  }
  const rawName = typeof input.filename === 'string' ? input.filename : '';
  const leaf = rawName.split(/[\\/]/).pop() || '';
  if (!leaf || !/\.pdf$/i.test(leaf.replace(/[\u0000-\u001f\u007f]/g, '').trim())) {
    return { ok: false, code: 'invalid_extension', error: SAFE_ERROR_MAP.invalid_extension.message };
  }
  const filename = sanitizeFilenameForMeta(leaf);
  if (!/\.pdf$/i.test(filename)) {
    return { ok: false, code: 'invalid_extension', error: SAFE_ERROR_MAP.invalid_extension.message };
  }
  const contentType = typeof input.contentType === 'string' ? input.contentType.trim().toLowerCase() : '';
  if (contentType !== CANONICAL_PDF_MIME) {
    return { ok: false, code: 'invalid_mime_type', error: SAFE_ERROR_MAP.invalid_mime_type.message };
  }
  const rawSize = Number(input.sizeBytes);
  if (!Number.isSafeInteger(rawSize)) {
    const check = validatePdfSize(rawSize, maxBytes);
    return { ok: false, code: check.ok ? 'invalid_request' : check.code, error: check.ok ? SAFE_ERROR_MAP.invalid_request.message : check.error };
  }
  const sizeCheck = validatePdfSize(rawSize, maxBytes);
  if (!sizeCheck.ok) {
    return sizeCheck;
  }
  let expectedSha256 = null;
  if (input.expectedSha256 !== undefined && input.expectedSha256 !== null && input.expectedSha256 !== '') {
    if (!isValidSha256Hex(input.expectedSha256)) {
      return { ok: false, code: 'invalid_request', error: 'Invalid SHA-256 digest format.' };
    }
    expectedSha256 = input.expectedSha256;
  }
  return {
    ok: true,
    code: null,
    error: null,
    normalized: {
      tenantId: input.tenantId,
      projectId: input.projectId,
      subId: input.subId,
      filename,
      contentType: CANONICAL_PDF_MIME,
      sizeBytes: rawSize,
      expectedSha256
    }
  };
}

export function validateFinalizePayload({
  intent,
  actualSizeBytes,
  actualContentType,
  headerBytes,
  sha256,
  nowMs = Date.now(),
  maxBytes = MAX_DOCUMENT_BYTES
} = {}) {
  if (!intent || typeof intent !== 'object') {
    return { ok: false, code: 'invalid_request', error: SAFE_ERROR_MAP.invalid_request.message };
  }
  if (!isValidOpaqueObjectKey(intent.objectKey, { tenantId: intent.tenantId, projectId: intent.projectId })) {
    return { ok: false, code: 'invalid_request', error: SAFE_ERROR_MAP.invalid_request.message };
  }
  if (intent.status !== 'pending') {
    return { ok: false, code: 'intent_already_used', error: SAFE_ERROR_MAP.intent_already_used.message };
  }
  if (!Number.isFinite(intent.expiresAtMs) || nowMs >= intent.expiresAtMs) {
    return { ok: false, code: 'intent_expired', error: SAFE_ERROR_MAP.intent_expired.message };
  }
  const actualSize = Number(actualSizeBytes);
  if (!Number.isSafeInteger(actualSize) || actualSize <= 0) {
    return { ok: false, code: 'empty_file', error: SAFE_ERROR_MAP.empty_file.message };
  }
  if (actualSize > maxBytes) {
    return { ok: false, code: 'file_too_large', error: SAFE_ERROR_MAP.file_too_large.message };
  }
  if (actualSize !== intent.expectedSizeBytes) {
    return { ok: false, code: 'size_mismatch', error: SAFE_ERROR_MAP.size_mismatch.message };
  }
  const mime = typeof actualContentType === 'string' ? actualContentType.trim().toLowerCase() : '';
  if (mime !== CANONICAL_PDF_MIME) {
    return { ok: false, code: 'invalid_mime_type', error: SAFE_ERROR_MAP.invalid_mime_type.message };
  }
  const header = headerBytes instanceof Uint8Array
    ? headerBytes
    : headerBytes instanceof ArrayBuffer
      ? new Uint8Array(headerBytes)
      : null;
  if (!header || !hasPdfSignature(header)) {
    return { ok: false, code: 'invalid_pdf_signature', error: SAFE_ERROR_MAP.invalid_pdf_signature.message };
  }
  if (!isValidSha256Hex(sha256)) {
    return { ok: false, code: 'checksum_mismatch', error: SAFE_ERROR_MAP.checksum_mismatch.message };
  }
  if (intent.expectedSha256 && intent.expectedSha256 !== sha256) {
    return { ok: false, code: 'checksum_mismatch', error: SAFE_ERROR_MAP.checksum_mismatch.message };
  }
  return { ok: true, code: null, error: null };
}

export function authorizeDocumentAction({
  actor,
  tenant,
  membership,
  project = null,
  subcontractor = null,
  document = null,
  action,
  allowAssignedMemberDeleteAny = false
} = {}) {
  if (!DOCUMENT_ACTIONS.includes(action)) {
    return { allowed: false, code: 'invalid_request' };
  }
  if (!actor || !isValidId(actor.uid)) {
    return { allowed: false, code: 'unauthenticated' };
  }
  if (actor.emailVerified !== true) {
    return { allowed: false, code: 'email_unverified' };
  }
  if (!tenant || !isValidId(tenant.id)) {
    return { allowed: false, code: 'permission_denied' };
  }
  if (tenant.isActive !== true) {
    return { allowed: false, code: 'tenant_inactive' };
  }
  if (!membership || membership.userId !== actor.uid || membership.tenantId !== tenant.id) {
    return { allowed: false, code: 'permission_denied' };
  }
  if (membership.isActive !== true) {
    return { allowed: false, code: 'member_inactive' };
  }
  if (!ALLOWED_ROLES.includes(membership.role)) {
    return { allowed: false, code: 'permission_denied' };
  }

  const isOwner = membership.role === 'owner' && tenant.ownerId === actor.uid;
  const isMember = membership.role === 'member';
  const isViewer = membership.role === 'viewer';

  if (action === 'list' && !project) {
    // Owners may list across the tenant; non-owners must scope list queries to an assigned project.
    return isOwner ? { allowed: true, code: null, scope: 'tenant' } : { allowed: true, code: null, scope: 'assigned_projects' };
  }

  if (!project || !isValidId(project.id) || project.tenantId !== tenant.id) {
    return { allowed: false, code: 'permission_denied' };
  }

  const assigned = Array.isArray(project.assignedUserIds) && project.assignedUserIds.includes(actor.uid);
  if (!isOwner && !assigned) {
    return { allowed: false, code: 'permission_denied' };
  }

  if (subcontractor !== null) {
    if (!isValidId(subcontractor.id) || subcontractor.tenantId !== tenant.id || subcontractor.projectId !== project.id) {
      return { allowed: false, code: 'permission_denied' };
    }
  }

  if (document !== null) {
    // Every document operation must prove the live subcontractor relationship;
    // never let callers omit this lookup and silently skip the association check.
    if (!subcontractor
      || !isValidId(subcontractor.id)
      || subcontractor.tenantId !== tenant.id
      || subcontractor.projectId !== project.id
      || document.subId !== subcontractor.id
      || document.tenantId !== tenant.id
      || document.projectId !== project.id) {
      return { allowed: false, code: 'permission_denied' };
    }
    if (!isValidOpaqueObjectKey(document.objectKey, { tenantId: tenant.id, projectId: project.id })) {
      return { allowed: false, code: 'permission_denied' };
    }
  }

  switch (action) {
    case 'list':
      return { allowed: true, code: null, scope: isOwner ? 'tenant' : 'project' };
    case 'upload_intent':
    case 'finalize_upload':
      if (!subcontractor) return { allowed: false, code: 'invalid_request' };
      return (isOwner || isMember) ? { allowed: true, code: null } : { allowed: false, code: 'permission_denied' };
    case 'download':
      if (!document) return { allowed: false, code: 'document_not_found' };
      if (document.status !== 'available') return { allowed: false, code: 'document_unavailable' };
      return (isOwner || isMember || isViewer) ? { allowed: true, code: null } : { allowed: false, code: 'permission_denied' };
    case 'delete':
      if (!document) return { allowed: false, code: 'document_not_found' };
      if (document.status === 'deleted') return { allowed: true, code: null, idempotent: true };
      if (isOwner) return { allowed: true, code: null };
      if (isMember && (allowAssignedMemberDeleteAny || document.createdBy === actor.uid)) {
        return { allowed: true, code: null };
      }
      return { allowed: false, code: 'permission_denied' };
    default:
      return { allowed: false, code: 'permission_denied' };
  }
}

export function buildUploadIntentRecord({
  intentId,
  documentId,
  tenantId,
  projectId,
  subId,
  createdBy,
  objectKey,
  filename,
  expectedContentType = CANONICAL_PDF_MIME,
  expectedSizeBytes,
  expectedSha256 = null,
  status = 'pending',
  createdAtMs,
  expiresAtMs,
  consumedAtMs = null
}) {
  if (!isValidId(intentId) || !isValidId(documentId) || !isValidId(tenantId) || !isValidId(projectId) || !isValidId(subId) || !isValidId(createdBy)) {
    throw new Error('Invalid identifier in upload intent.');
  }
  if (!isValidOpaqueObjectKey(objectKey, { tenantId, projectId })) {
    throw new Error('Upload intent objectKey must be a valid tenant/project-scoped opaque key.');
  }
  if (expectedContentType !== CANONICAL_PDF_MIME) {
    throw new Error('Upload intent expectedContentType must be application/pdf.');
  }
  if (!Number.isSafeInteger(expectedSizeBytes) || expectedSizeBytes <= 0 || expectedSizeBytes > MAX_DOCUMENT_BYTES) {
    throw new Error('Upload intent expectedSizeBytes out of bounds.');
  }
  if (expectedSha256 !== null && !isValidSha256Hex(expectedSha256)) {
    throw new Error('Upload intent expectedSha256 must be a 64-char lowercase hex SHA-256 digest.');
  }
  if (!INTENT_STATUSES.includes(status)) {
    throw new Error(`Invalid upload intent status: ${status}`);
  }
  if (!Number.isFinite(createdAtMs) || !Number.isFinite(expiresAtMs) || expiresAtMs <= createdAtMs) {
    throw new Error('Upload intent expiry must be after creation time.');
  }
  if (expiresAtMs - createdAtMs > MAX_UPLOAD_INTENT_TTL_SECONDS * 1000) {
    throw new Error(`Upload intent TTL exceeds ${MAX_UPLOAD_INTENT_TTL_SECONDS}s maximum.`);
  }
  if (consumedAtMs !== null && !Number.isFinite(consumedAtMs)) {
    throw new Error('Upload intent consumedAtMs must be null or a finite timestamp.');
  }
  const record = {
    intentId,
    documentId,
    tenantId,
    projectId,
    subId,
    createdBy,
    objectKey,
    filename: sanitizeFilenameForMeta(filename),
    expectedContentType: CANONICAL_PDF_MIME,
    expectedSizeBytes,
    expectedSha256,
    status,
    createdAtMs,
    expiresAtMs,
    consumedAtMs
  };
  assertExactKeys(record, ALLOWED_INTENT_KEYS, 'DocumentUploadIntent');
  assertNoForbiddenDocumentContent(record);
  return record;
}

export function buildDocumentMetadataRecord({
  tenantId,
  projectId,
  subId,
  createdBy,
  objectKey,
  filename,
  contentType = CANONICAL_PDF_MIME,
  sizeBytes,
  sha256,
  status = 'available',
  createdAt,
  updatedAt,
  deletedAt = null,
  deletedBy = null
}) {
  if (!isValidId(tenantId) || !isValidId(projectId) || !isValidId(subId) || !isValidId(createdBy)) {
    throw new Error('Invalid identifier in document metadata.');
  }
  if (!isValidOpaqueObjectKey(objectKey, { tenantId, projectId })) {
    throw new Error('Document objectKey must be a valid tenant/project-scoped opaque key.');
  }
  if (contentType !== CANONICAL_PDF_MIME) {
    throw new Error('Document contentType must be application/pdf.');
  }
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_DOCUMENT_BYTES) {
    throw new Error('Document sizeBytes out of bounds.');
  }
  if (!isValidSha256Hex(sha256)) {
    throw new Error('Document sha256 must be a 64-char lowercase hex digest.');
  }
  if (!DOCUMENT_STATUSES.includes(status)) {
    throw new Error(`Invalid document status: ${status}`);
  }
  if (deletedBy !== null && !isValidId(deletedBy)) {
    throw new Error('Document deletedBy must be null or a valid user ID.');
  }
  const record = {
    tenantId,
    projectId,
    subId,
    createdBy,
    objectKey,
    filename: sanitizeFilenameForMeta(filename),
    contentType: CANONICAL_PDF_MIME,
    sizeBytes,
    sha256,
    status,
    createdAt,
    updatedAt,
    deletedAt,
    deletedBy
  };
  assertExactKeys(record, ALLOWED_DOCUMENT_KEYS, 'DocumentMetadata');
  assertNoForbiddenDocumentContent(record);
  return record;
}

export function buildDocumentAuditEvent({
  eventId,
  tenantId,
  projectId,
  subId = '',
  documentId = '',
  actorUid,
  action,
  outcome,
  reasonCode = '',
  occurredAt
}) {
  if (!isValidId(eventId) || !isValidId(tenantId) || !isValidId(actorUid)) {
    throw new Error('Invalid identifier in document audit event.');
  }
  if (projectId !== '' && !isValidId(projectId)) {
    throw new Error('Invalid projectId in document audit event.');
  }
  if (subId !== '' && !isValidId(subId)) {
    throw new Error('Invalid subId in document audit event.');
  }
  if (documentId !== '' && !isValidId(documentId)) {
    throw new Error('Invalid documentId in document audit event.');
  }
  if (!DOCUMENT_ACTIONS.includes(action)) {
    throw new Error(`Invalid audit action: ${action}`);
  }
  if (!AUDIT_OUTCOMES.includes(outcome)) {
    throw new Error(`Invalid audit outcome: ${outcome}`);
  }
  if (reasonCode !== '' && !/^[a-z0-9_]{1,64}$/.test(reasonCode)) {
    throw new Error('Invalid audit reasonCode.');
  }
  const event = {
    eventId,
    tenantId,
    projectId,
    subId,
    documentId,
    actorUid,
    action,
    outcome,
    reasonCode,
    occurredAt
  };
  assertExactKeys(event, ALLOWED_AUDIT_KEYS, 'DocumentAuditEvent');
  for (const k of Object.keys(event)) {
    if (FORBIDDEN_AUDIT_KEYS.has(k.toLowerCase())) {
      throw new Error(`Forbidden audit field "${k}".`);
    }
  }
  assertNoForbiddenDocumentContent(event);
  return event;
}

export function sanitizeStorageError(err) {
  const rawCode = typeof err === 'string' ? err : err?.code;
  const entry = rawCode && Object.hasOwn(SAFE_ERROR_MAP, rawCode)
    ? SAFE_ERROR_MAP[rawCode]
    : SAFE_ERROR_MAP.internal_error;
  const code = rawCode && Object.hasOwn(SAFE_ERROR_MAP, rawCode) ? rawCode : 'internal_error';
  return {
    ok: false,
    code,
    httpStatus: entry.httpStatus,
    message: entry.message
  };
}

export function evaluateStorageReadiness(cfg = {}) {
  const checks = [
    { id: 'provider_selected', passed: Boolean(cfg.provider && cfg.provider !== 'none'), label: 'Storage provider explicitly selected' },
    { id: 'billing_gate_approved', passed: cfg.billingGateApproved === true, label: 'Account billing/subscription gate confirmed by owner' },
    { id: 'private_bucket_provisioned', passed: cfg.privateBucketProvisioned === true, label: 'Private non-public bucket provisioned (non-production first)' },
    { id: 'server_auth_verified', passed: cfg.serverAuthVerified === true, label: 'Server-side Firebase ID token & Firestore membership checks deployed' },
    { id: 'cors_allowlist_configured', passed: Array.isArray(cfg.corsOrigins) && cfg.corsOrigins.length > 0 && !cfg.corsOrigins.includes('*'), label: 'Strict production origin CORS allowlist configured' },
    { id: 'retention_policy_approved', passed: cfg.retentionPolicyDefined === true, label: 'Retention, legal-hold, and backup-erasure policy approved' },
    { id: 'malware_scan_decided', passed: cfg.malwareScanDecided === true, label: 'Malware scanning decision recorded (no unsupported claims)' },
    { id: 'staging_synthetic_tests_passed', passed: cfg.stagingSyntheticTestsPassed === true, label: 'Synthetic-only staging integration tests passed' }
  ];
  const blockers = checks.filter(c => !c.passed).map(c => c.label);
  const ready = blockers.length === 0;
  return {
    policyVersion: STORAGE_POLICY_VERSION,
    ready,
    mode: ready ? STORAGE_MODE.PRIVATE_PROVIDER_ACTIVE : STORAGE_MODE.BROWSER_LOCAL_ONLY,
    checks,
    blockers
  };
}
