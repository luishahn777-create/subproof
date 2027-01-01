// Shared M3 Firestore schema constants, validators, and data-minimization serializers.
// Synchronized verbatim with firebase-blueprint.json and firestore.rules.
// Pure module (no DOM or network imports) so it runs identically in browser and Node tests.

export const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
export const FILENAME_RE = /^[a-zA-Z0-9._\- ]+$/;

export const MAX_ID_LEN = 128;
export const MAX_NAME_LEN = 120;
export const MAX_DISPLAY_NAME_LEN = 100;
export const MAX_EMAIL_LEN = 254;
export const MAX_TRADE_LEN = 60;
export const MAX_FILENAME_LEN = 160;
export const MAX_REPORT_BYTES = 52428800;
export const MAX_PAGES = 500;
export const MAX_COUNT = 500;

export const ALLOWED_ROLES = Object.freeze(['owner', 'member', 'viewer']);
export const ASSIGNABLE_MEMBER_ROLES = Object.freeze(['member', 'viewer']);
export const ALLOWED_STATES = Object.freeze(['AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY']);
export const ALLOWED_VALUE_BANDS = Object.freeze(['a', 'b', 'c', 'd']);
export const ALLOWED_TIERS = Object.freeze(['p', 's']);
export const ALLOWED_PROJECT_STATUSES = Object.freeze(['active', 'archived']);
export const ALLOWED_SUB_STATUSES = Object.freeze(['active', 'inactive']);
export const ALLOWED_VERDICTS = Object.freeze(['verified', 'needs_review', 'non_compliant', 'not_a_certificate']);
export const ALLOWED_SUB_VERDICTS = Object.freeze(['none', ...ALLOWED_VERDICTS]);
export const ALLOWED_CONFIDENCES = Object.freeze(['high', 'medium', 'low', 'none']);

// Engine compare.js emits 'not_compliant', while Firestore rules and stored records use 'non_compliant'.
export function normalizeVerdictForStorage(verdict) {
  if (verdict === 'not_compliant') return 'non_compliant';
  return ALLOWED_VERDICTS.includes(verdict) ? verdict : 'needs_review';
}

export const TENANT_KEYS = Object.freeze(['name', 'ownerId', 'isActive', 'createdAt', 'updatedAt']);
export const TENANT_USER_KEYS = Object.freeze(['userId', 'tenantId', 'displayName', 'email', 'role', 'isActive', 'createdAt', 'updatedAt']);
export const PROJECT_KEYS = Object.freeze(['tenantId', 'name', 'state', 'trade', 'valueBand', 'tier', 'status', 'contractProfile', 'assignedUserIds', 'createdBy', 'createdAt', 'updatedAt']);
export const ALLOWED_CONTRACT_ENDORSEMENTS = Object.freeze(['ai', 'ai_umb', 'wos', 'pnc', 'notice', 'wc', 'co', 'ppa']);
export const SUB_KEYS = Object.freeze(['tenantId', 'projectId', 'name', 'trade', 'tier', 'status', 'latestVerdict', 'createdBy', 'createdAt', 'updatedAt']);
export const SUMMARY_KEYS = Object.freeze([
  'tenantId', 'projectId', 'subId', 'createdBy',
  'verdict', 'confidence', 'ocrUsed', 'ocrMeanConfidence',
  'pageCount', 'pagesProcessed', 'truncated',
  'metrics', 'jobSummary', 'contractProfileSnapshot', 'createdAt'
]);
export const METRICS_KEYS = Object.freeze(['verifiedCount', 'needsReviewCount', 'gapCount', 'missingCount', 'totalFindings']);
export const JOB_SUMMARY_KEYS = Object.freeze(['state', 'trade', 'valueBand', 'tier']);
export const REPORT_META_KEYS = Object.freeze([
  'tenantId', 'projectId', 'subId', 'summaryId', 'createdBy',
  'filename', 'reportSizeBytes', 'pageCount', 'ocrUsed', 'verdict', 'generatedAt'
]);
export const ALLOWED_REVIEW_TASK_CATEGORIES = Object.freeze([
  'missing_document', 'endorsement_review', 'policy_dates', 'limits', 'workers_compensation', 'other'
]);
export const ALLOWED_REVIEW_TASK_STATUSES = Object.freeze(['open', 'in_review', 'blocked', 'resolved']);
export const ALLOWED_REVIEW_TASK_PRIORITIES = Object.freeze(['low', 'normal', 'high']);
export const REVIEW_TASK_KEYS = Object.freeze([
  'tenantId', 'projectId', 'subId', 'category', 'title', 'status', 'priority',
  'createdBy', 'updatedBy', 'createdAt', 'updatedAt'
]);

const FORBIDDEN_DOC_KEYS = new Set([
  'pdf', 'pdfbytes', 'pdfbase64', 'pdfdata', 'file', 'filedata', 'filebytes',
  'blob', 'buffer', 'base64', 'rawtext', 'extractedtext', 'ocrtext', 'text',
  'content', 'document', 'documenttext', 'findings', 'evidence', 'raw', 'cert',
  'bytes', 'arraybuffer', 'dataurl'
]);

export function isValidId(id) {
  return typeof id === 'string' && id.length >= 1 && id.length <= MAX_ID_LEN && VALID_ID_RE.test(id);
}

export function assertValidId(id, label = 'id') {
  if (!isValidId(id)) {
    throw new Error(`Invalid ${label}: must match ^[a-zA-Z0-9_-]{1,${MAX_ID_LEN}}$`);
  }
  return id;
}

export function deriveDefaultTenantId(uid) {
  const clean = String(uid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, MAX_ID_LEN - 3);
  if (!clean) throw new Error('Cannot derive workspace ID without a valid user ID.');
  return `ws_${clean}`;
}

export function generateSafeId(prefix = 'id') {
  const cleanPrefix = String(prefix).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'id';
  let rand = '';
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    rand = globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  } else {
    rand = Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }
  return `${cleanPrefix}_${rand}`;
}

export function sanitizeBoundedString(val, maxLen, { fallback = '', trim = true } = {}) {
  let s = typeof val === 'string' ? val : String(val ?? '');
  s = s.replace(/[\u0000-\u001F\u007F]/g, ' ');
  if (trim) s = s.trim();
  if (!s) s = fallback;
  return s.slice(0, maxLen);
}

export function sanitizeFilenameForMeta(raw) {
  const base = String(raw || 'subproof-report.pdf')
    .replace(/^.*[/\\]/, '')
    .replace(/\.{2,}/g, '-')
    .replace(/[^a-zA-Z0-9._\- ]+/g, '_')
    .replace(/^[.\s-]+/, '')
    .trim()
    .slice(0, MAX_FILENAME_LEN);
  if (!base || !FILENAME_RE.test(base) || base.includes('..')) {
    return 'subproof-report.pdf';
  }
  return base;
}

function clampInt(val, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function assertOnlyKeys(obj, allowed, label) {
  const allowedSet = new Set(allowed);
  for (const k of Object.keys(obj)) {
    if (!allowedSet.has(k)) {
      throw new Error(`Disallowed field "${k}" in ${label}`);
    }
  }
  for (const k of allowed) {
    if (!(k in obj)) {
      throw new Error(`Missing required field "${k}" in ${label}`);
    }
  }
}

export function assertNoForbiddenDocumentContent(obj, path = '') {
  if (obj === null || obj === undefined) return;
  if (typeof obj === 'string') {
    const lead = obj.trimStart();
    if (lead.startsWith('%PDF-') || lead.startsWith('data:application/pdf')) {
      throw new Error(`Forbidden PDF content detected at ${path || 'root'}`);
    }
    return;
  }
  if (obj instanceof Uint8Array || obj instanceof ArrayBuffer) {
    throw new Error(`Forbidden binary payload detected at ${path || 'root'}`);
  }
  if (typeof Blob !== 'undefined' && obj instanceof Blob) {
    throw new Error(`Forbidden Blob payload detected at ${path || 'root'}`);
  }
  if (Array.isArray(obj)) {
    throw new Error(`Forbidden array payload detected at ${path || 'root'}`);
  }
  if (typeof obj === 'object') {
    // Allow Date, Firestore Timestamp (toMillis), or genuine serverTimestamp sentinel with no forbidden fields
    if (obj instanceof Date || typeof obj.toMillis === 'function') {
      return;
    }
    if (obj._methodName === 'serverTimestamp' && Object.keys(obj).every(k => !FORBIDDEN_DOC_KEYS.has(k.toLowerCase()))) {
      return;
    }
    for (const [k, v] of Object.entries(obj)) {
      if (FORBIDDEN_DOC_KEYS.has(k.toLowerCase())) {
        throw new Error(`Forbidden document content field "${k}" detected`);
      }
      assertNoForbiddenDocumentContent(v, path ? `${path}.${k}` : k);
    }
  }
}

export function computeSummaryMetrics(result) {
  const findings = Array.isArray(result?.findings) ? result.findings : [];
  let verifiedCount = 0;
  let needsReviewCount = 0;
  let gapCount = 0;
  let missingCount = 0;
  for (const f of findings) {
    if (f?.status === 'verified') verifiedCount++;
    else if (f?.status === 'needs_review') needsReviewCount++;
    else if (f?.status === 'gap') gapCount++;
    else if (f?.status === 'missing') missingCount++;
  }
  return {
    verifiedCount: clampInt(verifiedCount, 0, MAX_COUNT),
    needsReviewCount: clampInt(needsReviewCount, 0, MAX_COUNT),
    gapCount: clampInt(gapCount, 0, MAX_COUNT),
    missingCount: clampInt(missingCount, 0, MAX_COUNT),
    totalFindings: clampInt(findings.length, 0, MAX_COUNT)
  };
}

export function deriveSummaryConfidence(result, { ocrUsed = false, ocrConfidence = null } = {}) {
  const verdict = result?.verdict;
  if (verdict === 'not_a_certificate') return 'none';
  if (ocrUsed) {
    const n = Number(ocrConfidence);
    if (Number.isFinite(n) && n >= 70) return 'medium';
    return 'low';
  }
  const findings = Array.isArray(result?.findings) ? result.findings : [];
  if (findings.length === 0) return 'none';
  if (findings.some(f => f?.confidence === 'low' || f?.provenance === 'inferred')) return 'medium';
  if (findings.every(f => f?.confidence === 'high' && f?.provenance === 'extracted')) return 'high';
  return 'medium';
}

export function buildTenantPayload({ name, ownerId, isActive = true, createdAt, updatedAt }) {
  const payload = {
    name: sanitizeBoundedString(name, MAX_NAME_LEN, { fallback: 'My Workspace' }),
    ownerId: assertValidId(ownerId, 'ownerId'),
    isActive: Boolean(isActive),
    createdAt,
    updatedAt
  };
  assertOnlyKeys(payload, TENANT_KEYS, 'Tenant');
  assertNoForbiddenDocumentContent(payload);
  return payload;
}

export function buildTenantUserPayload({ userId, tenantId, displayName = '', email = '', role, isActive = true, createdAt, updatedAt }) {
  if (!ALLOWED_ROLES.includes(role)) {
    throw new Error(`Invalid role "${role}". Allowed: ${ALLOWED_ROLES.join(', ')}`);
  }
  const payload = {
    userId: assertValidId(userId, 'userId'),
    tenantId: assertValidId(tenantId, 'tenantId'),
    displayName: sanitizeBoundedString(displayName, MAX_DISPLAY_NAME_LEN),
    email: sanitizeBoundedString(email, MAX_EMAIL_LEN),
    role,
    isActive: Boolean(isActive),
    createdAt,
    updatedAt
  };
  assertOnlyKeys(payload, TENANT_USER_KEYS, 'TenantUser');
  assertNoForbiddenDocumentContent(payload);
  return payload;
}

export function buildContractProfilePayload(profile) {
  if (!profile || profile.enabled !== true) return null;
  const allowedProfileKeys = ['enabled', 'source', 'effectiveDate', 'limits', 'endorsements'];
  if (Object.keys(profile).some(key => !allowedProfileKeys.includes(key))) throw new Error('Unexpected contract profile field.');
  const source = sanitizeBoundedString(profile.source, 180);
  if (!source) throw new Error('Contract reference is required.');
  const effectiveDate = profile.effectiveDate || null;
  if (effectiveDate !== null && typeof effectiveDate !== 'string') throw new Error('Contract effective date must be a string.');
  if (effectiveDate !== null) {
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) ? new Date(`${effectiveDate}T00:00:00Z`) : null;
    if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== effectiveDate) {
      throw new Error('Contract effective date must be a real YYYY-MM-DD date.');
    }
  }
  const limits = profile.limits || {};
  if (Object.keys(limits).some(key => !['glEach', 'glAgg', 'umb'].includes(key))) throw new Error('Unexpected contract limit field.');
  if (!Array.isArray(profile.endorsements)) throw new Error('Contract endorsements must be a list.');
  const glEach = Number(limits.glEach);
  const glAgg = Number(limits.glAgg);
  const umb = limits.umb === '' || limits.umb === null || limits.umb === undefined ? 0 : Number(limits.umb);
  if (!Number.isSafeInteger(glEach) || glEach <= 0 || glEach > 1000000000) throw new Error('GL each-occurrence limit must be a positive whole-dollar amount.');
  if (!Number.isSafeInteger(glAgg) || glAgg <= 0 || glAgg > 1000000000) throw new Error('GL aggregate limit must be a positive whole-dollar amount.');
  if (!Number.isSafeInteger(umb) || umb < 0 || umb > 1000000000) throw new Error('Umbrella limit must be zero or a positive whole-dollar amount.');
  const endorsements = Array.isArray(profile.endorsements) ? [...new Set(profile.endorsements)] : [];
  if (endorsements.some(id => !ALLOWED_CONTRACT_ENDORSEMENTS.includes(id))) throw new Error('Unknown contract endorsement requirement.');
  const payload = { enabled: true, source, effectiveDate, limits: { glEach, glAgg, umb }, endorsements };
  // Endorsements are a validated, bounded enum list; the generic guard rejects all arrays.
  assertNoForbiddenDocumentContent({ ...payload, endorsements: null });
  return payload;
}

export function buildProjectPayload({ tenantId, name, state, trade, valueBand, tier, status = 'active', contractProfile = null, assignedUserIds = null, createdBy, createdAt, updatedAt }) {
  if (!ALLOWED_STATES.includes(state)) throw new Error(`Invalid state: ${state}`);
  if (!ALLOWED_VALUE_BANDS.includes(valueBand)) throw new Error(`Invalid valueBand: ${valueBand}`);
  if (!ALLOWED_TIERS.includes(tier)) throw new Error(`Invalid tier: ${tier}`);
  if (!ALLOWED_PROJECT_STATUSES.includes(status)) throw new Error(`Invalid project status: ${status}`);
  const cleanName = sanitizeBoundedString(name, MAX_NAME_LEN);
  const cleanTrade = sanitizeBoundedString(trade, MAX_TRADE_LEN);
  if (!cleanName) throw new Error('Project name is required.');
  if (!cleanTrade) throw new Error('Project trade is required.');
  const creatorId = assertValidId(createdBy, 'createdBy');
  if (assignedUserIds !== null && assignedUserIds !== undefined && !Array.isArray(assignedUserIds)) throw new Error('Project access must be a list of member IDs.');
  const assignees = assignedUserIds == null ? [creatorId] : [...new Set(assignedUserIds)];
  if (assignees.length < 1 || assignees.length > 30 || assignees.some(id => !isValidId(id)) || !assignees.includes(creatorId)) throw new Error('Project access must include its creator and contain 1–30 valid member IDs.');
  const payload = {
    tenantId: assertValidId(tenantId, 'tenantId'),
    name: cleanName,
    state,
    trade: cleanTrade,
    valueBand,
    tier,
    status,
    contractProfile: buildContractProfilePayload(contractProfile),
    assignedUserIds: assignees,
    createdBy: creatorId,
    createdAt,
    updatedAt
  };
  assertOnlyKeys(payload, PROJECT_KEYS, 'Project');
  // Contract endorsements are a validated, bounded enum list; exclude only that list from the generic no-array guard.
  const guardPayload = { ...payload, assignedUserIds: null };
  if (payload.contractProfile) guardPayload.contractProfile = { ...payload.contractProfile, endorsements: null };
  assertNoForbiddenDocumentContent(guardPayload);
  return payload;
}

export function buildSubcontractorPayload({ tenantId, projectId, name, trade, tier, status = 'active', latestVerdict = 'none', createdBy, createdAt, updatedAt }) {
  if (!ALLOWED_TIERS.includes(tier)) throw new Error(`Invalid tier: ${tier}`);
  if (!ALLOWED_SUB_STATUSES.includes(status)) throw new Error(`Invalid subcontractor status: ${status}`);
  if (!ALLOWED_SUB_VERDICTS.includes(latestVerdict)) throw new Error(`Invalid verdict: ${latestVerdict}`);
  const cleanName = sanitizeBoundedString(name, MAX_NAME_LEN);
  const cleanTrade = sanitizeBoundedString(trade, MAX_TRADE_LEN);
  if (!cleanName) throw new Error('Subcontractor name is required.');
  if (!cleanTrade) throw new Error('Subcontractor trade is required.');
  const payload = {
    tenantId: assertValidId(tenantId, 'tenantId'),
    projectId: assertValidId(projectId, 'projectId'),
    name: cleanName,
    trade: cleanTrade,
    tier,
    status,
    latestVerdict,
    createdBy: assertValidId(createdBy, 'createdBy'),
    createdAt,
    updatedAt
  };
  assertOnlyKeys(payload, SUB_KEYS, 'Subcontractor');
  assertNoForbiddenDocumentContent(payload);
  return payload;
}

// Strictly minimized compliance analysis summary — NEVER includes PDFs, OCR text, or extracted content.
export function buildAnalysisSummaryPayload({
  tenantId,
  projectId,
  subId,
  createdBy,
  result,
  job,
  pageCount = 0,
  pagesProcessed = 0,
  truncated = false,
  ocrUsed = false,
  ocrConfidence = null,
  createdAt
}) {
  const verdict = normalizeVerdictForStorage(result?.verdict);
  const confidence = deriveSummaryConfidence(result, { ocrUsed, ocrConfidence });
  const ocrNum = ocrUsed && ocrConfidence !== null && ocrConfidence !== undefined && Number.isFinite(Number(ocrConfidence))
    ? Math.max(0, Math.min(100, Number(ocrConfidence)))
    : null;
  const state = ALLOWED_STATES.includes(job?.state) ? job.state : 'TX';
  const valueBand = ALLOWED_VALUE_BANDS.includes(job?.value || job?.valueBand) ? (job.value || job.valueBand) : 'b';
  const tier = ALLOWED_TIERS.includes(job?.tier) ? job.tier : 'p';
  const trade = sanitizeBoundedString(job?.trade, MAX_TRADE_LEN, { fallback: 'Roofing' });
  const payload = {
    tenantId: assertValidId(tenantId, 'tenantId'),
    projectId: assertValidId(projectId, 'projectId'),
    subId: assertValidId(subId, 'subId'),
    createdBy: assertValidId(createdBy, 'createdBy'),
    verdict,
    confidence,
    ocrUsed: Boolean(ocrUsed),
    ocrMeanConfidence: ocrNum,
    pageCount: clampInt(pageCount, 0, MAX_PAGES),
    pagesProcessed: clampInt(pagesProcessed, 0, MAX_PAGES),
    truncated: Boolean(truncated),
    metrics: computeSummaryMetrics(result),
    jobSummary: { state, trade, valueBand, tier },
    contractProfileSnapshot: buildContractProfilePayload(job?.contractProfile || null),
    createdAt
  };
  assertOnlyKeys(payload, SUMMARY_KEYS, 'AnalysisSummary');
  assertOnlyKeys(payload.metrics, METRICS_KEYS, 'AnalysisSummary.metrics');
  assertOnlyKeys(payload.jobSummary, JOB_SUMMARY_KEYS, 'AnalysisSummary.jobSummary');
  const guardPayload = payload.contractProfileSnapshot
    ? { ...payload, contractProfileSnapshot: { ...payload.contractProfileSnapshot, endorsements: null } }
    : payload;
  assertNoForbiddenDocumentContent(guardPayload);
  return payload;
}

// Strictly minimized PDF report metadata — NEVER includes PDF bytes or document content.
export function buildReportMetadataPayload({
  tenantId,
  projectId,
  subId,
  summaryId = '',
  createdBy,
  filename,
  reportSizeBytes,
  pageCount,
  ocrUsed = false,
  verdict,
  generatedAt
}) {
  if (summaryId !== '' && !isValidId(summaryId)) {
    throw new Error('Invalid summaryId');
  }
  const safeVerdict = normalizeVerdictForStorage(verdict);
  const payload = {
    tenantId: assertValidId(tenantId, 'tenantId'),
    projectId: assertValidId(projectId, 'projectId'),
    subId: assertValidId(subId, 'subId'),
    summaryId,
    createdBy: assertValidId(createdBy, 'createdBy'),
    filename: sanitizeFilenameForMeta(filename),
    reportSizeBytes: clampInt(reportSizeBytes, 1, MAX_REPORT_BYTES),
    pageCount: clampInt(pageCount, 1, MAX_PAGES),
    ocrUsed: Boolean(ocrUsed),
    verdict: safeVerdict,
    generatedAt
  };
  assertOnlyKeys(payload, REPORT_META_KEYS, 'ReportMetadata');
  assertNoForbiddenDocumentContent(payload);
  return payload;
}

// Manual follow-up metadata only. Never store PDFs, OCR text, policy text, or extracted findings here.
export function buildReviewTaskPayload({
  tenantId, projectId, subId, category, title, status = 'open', priority = 'normal',
  createdBy, updatedBy = createdBy, createdAt, updatedAt
}) {
  if (!ALLOWED_REVIEW_TASK_CATEGORIES.includes(category)) throw new Error(`Invalid review task category: ${category}`);
  if (!ALLOWED_REVIEW_TASK_STATUSES.includes(status)) throw new Error(`Invalid review task status: ${status}`);
  if (!ALLOWED_REVIEW_TASK_PRIORITIES.includes(priority)) throw new Error(`Invalid review task priority: ${priority}`);
  const cleanTitle = sanitizeBoundedString(title, MAX_NAME_LEN);
  if (!cleanTitle) throw new Error('Review task title is required.');
  const payload = {
    tenantId: assertValidId(tenantId, 'tenantId'),
    projectId: assertValidId(projectId, 'projectId'),
    subId: assertValidId(subId, 'subId'),
    category,
    title: cleanTitle,
    status,
    priority,
    createdBy: assertValidId(createdBy, 'createdBy'),
    updatedBy: assertValidId(updatedBy, 'updatedBy'),
    createdAt,
    updatedAt
  };
  assertOnlyKeys(payload, REVIEW_TASK_KEYS, 'ReviewTask');
  assertNoForbiddenDocumentContent(payload);
  return payload;
}

export function buildReviewTaskUpdatePayload(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Review task update must be an object.');
  const allowed = ['title', 'category', 'status', 'priority'];
  const keys = Object.keys(patch);
  if (!keys.length || keys.some(key => !allowed.includes(key))) throw new Error('Review task update contains unsupported fields.');
  const payload = {};
  if (Object.hasOwn(patch, 'title')) {
    payload.title = sanitizeBoundedString(patch.title, MAX_NAME_LEN);
    if (!payload.title) throw new Error('Review task title is required.');
  }
  if (Object.hasOwn(patch, 'category')) {
    if (!ALLOWED_REVIEW_TASK_CATEGORIES.includes(patch.category)) throw new Error('Invalid review task category.');
    payload.category = patch.category;
  }
  if (Object.hasOwn(patch, 'status')) {
    if (!ALLOWED_REVIEW_TASK_STATUSES.includes(patch.status)) throw new Error('Invalid review task status.');
    payload.status = patch.status;
  }
  if (Object.hasOwn(patch, 'priority')) {
    if (!ALLOWED_REVIEW_TASK_PRIORITIES.includes(patch.priority)) throw new Error('Invalid review task priority.');
    payload.priority = patch.priority;
  }
  for (const key of keys) {
    if (!allowed.includes(key)) throw new Error(`Review task update contains unsupported field: ${key}`);
  }
  assertNoForbiddenDocumentContent(payload);
  return payload;
}


export function isRealFirebaseConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') return false;
  const required = ['projectId', 'appId', 'apiKey', 'authDomain', 'firestoreDatabaseId'];
  for (const key of required) {
    const val = cfg[key];
    if (typeof val !== 'string' || val.trim().length < 5) return false;
    if (/your[_-]|placeholder|example|changeme|remixed-project-id|TODO/i.test(val)) return false;
  }
  return true;
}
