// Clearly labeled Local Demo Mode store used ONLY as fallback when real Firebase
// cannot be reached or email/password auth is not yet enabled in Firebase Console.
// Uses the exact same schema & data-minimization serializers so PDFs/OCR text are NEVER stored.

import {
  ASSIGNABLE_MEMBER_ROLES,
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
  generateSafeId
} from './schema.js';

const STORAGE_KEY = 'subproof_m3_demo_v1';

function emptyStore() {
  return {
    tenants: {},
    users: {},          // key: `${tenantId}/${userId}`
    projects: {},       // key: `${tenantId}/${projectId}`
    subcontractors: {}, // key: `${tenantId}/${projectId}/${subId}`
    analysisSummaries: {},
    reportMetadata: {},
    reviewTasks: {}
  };
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k)
  };
}

function getStorage() {
  try {
    if (typeof globalThis.localStorage !== 'undefined') return globalThis.localStorage;
  } catch {
    // Ignore storage access restrictions
  }
  return fallbackMem;
}
const fallbackMem = createMemoryStorage();

function loadStore() {
  try {
    const raw = getStorage().getItem(STORAGE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return emptyStore();
    return { ...emptyStore(), ...parsed };
  } catch {
    return emptyStore();
  }
}

function saveStore(store) {
  try {
    getStorage().setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota errors in restricted environments
  }
}

function nowIso() {
  return new Date().toISOString();
}

export function createDemoClient(user) {
  const uid = user?.uid || 'demo_local_owner';

  async function ensureDefaultWorkspace(name = 'Demo Workspace') {
    const store = loadStore();
    const tenantId = deriveDefaultTenantId(uid);
    const ts = nowIso();
    if (!store.tenants[tenantId]) {
      store.tenants[tenantId] = buildTenantPayload({ name, ownerId: uid, isActive: true, createdAt: ts, updatedAt: ts });
      store.users[`${tenantId}/${uid}`] = buildTenantUserPayload({
        userId: uid,
        tenantId,
        displayName: user?.displayName || 'Local Demo Owner',
        email: user?.email || 'demo@local.invalid',
        role: 'owner',
        isActive: true,
        createdAt: ts,
        updatedAt: ts
      });
      saveStore(store);
    }
    return {
      tenant: { id: tenantId, ...store.tenants[tenantId] },
      membership: { id: uid, ...store.users[`${tenantId}/${uid}`] }
    };
  }

  async function loadWorkspace(tenantId) {
    const store = loadStore();
    const tenant = store.tenants[tenantId];
    const membership = store.users[`${tenantId}/${uid}`];
    if (!tenant || !membership || !membership.isActive) return null;
    return { tenant: { id: tenantId, ...tenant }, membership: { id: uid, ...membership } };
  }

  async function listMembers(tenantId) {
    const store = loadStore();
    const me = store.users[`${tenantId}/${uid}`];
    if (!me || !me.isActive || me.role !== 'owner') {
      throw new Error('Permission denied: only tenant owners can list members.');
    }
    return Object.entries(store.users)
      .filter(([, u]) => u.tenantId === tenantId)
      .map(([, u]) => ({ id: u.userId, ...u }));
  }

  async function addMember(tenantId, { userId, email, displayName, role }) {
    const store = loadStore();
    const me = store.users[`${tenantId}/${uid}`];
    if (!me || !me.isActive || me.role !== 'owner') throw new Error('Permission denied: owner only.');
    if (userId === uid) throw new Error('Permission denied: owner cannot overwrite own membership.');
    if (!ASSIGNABLE_MEMBER_ROLES.includes(role)) throw new Error('Cannot assign owner or admin role.');
    const ts = nowIso();
    const docData = buildTenantUserPayload({ userId, tenantId, displayName, email, role, isActive: true, createdAt: ts, updatedAt: ts });
    store.users[`${tenantId}/${userId}`] = docData;
    saveStore(store);
    return { id: userId, ...docData };
  }

  async function updateMember(tenantId, userId, { role, isActive, displayName }) {
    const store = loadStore();
    const me = store.users[`${tenantId}/${uid}`];
    if (!me || !me.isActive || me.role !== 'owner' || userId === uid) throw new Error('Permission denied.');
    const existing = store.users[`${tenantId}/${userId}`];
    if (!existing) throw new Error('Member not found.');
    const nextRole = role ?? existing.role;
    if (!ASSIGNABLE_MEMBER_ROLES.includes(nextRole)) throw new Error('Cannot assign owner or admin role.');
    const updated = buildTenantUserPayload({
      ...existing,
      role: nextRole,
      isActive: isActive ?? existing.isActive,
      displayName: displayName ?? existing.displayName,
      updatedAt: nowIso()
    });
    store.users[`${tenantId}/${userId}`] = updated;
    saveStore(store);
    return { id: userId, ...updated };
  }

  async function listProjects(tenantId) {
    const store = loadStore();
    const me = store.users[`${tenantId}/${uid}`];
    if (!me || !me.isActive) return [];
    return Object.entries(store.projects)
      .filter(([, p]) => p.tenantId === tenantId && (me.role === 'owner' || (Array.isArray(p.assignedUserIds) && p.assignedUserIds.includes(uid))))
      .map(([k, p]) => ({ id: k.split('/')[1], ...p }));
  }

  async function createProject(tenantId, input) {
    const store = loadStore();
    const me = store.users[`${tenantId}/${uid}`];
    if (!me || !me.isActive || !['owner', 'member'].includes(me.role)) throw new Error('Permission denied.');
    const id = generateSafeId('proj');
    const ts = nowIso();
    const data = buildProjectPayload({
      tenantId,
      name: input.name,
      state: input.state,
      trade: input.trade,
      valueBand: input.valueBand,
      tier: input.tier,
      contractProfile: input.contractProfile || null,
      assignedUserIds: [uid],
      status: 'active',
      createdBy: uid,
      createdAt: ts,
      updatedAt: ts
    });
    store.projects[`${tenantId}/${id}`] = data;
    saveStore(store);
    return { id, ...data };
  }

  async function updateProjectAccess(tenantId, projectId, userIds) {
    const store = loadStore();
    const me = store.users[`${tenantId}/${uid}`];
    if (!me || !me.isActive || me.role !== 'owner') throw new Error('Only the workspace owner can manage project access.');
    const project = store.projects[`${tenantId}/${projectId}`];
    if (!project) throw new Error('Project not found.');
    const ids = [...new Set(userIds || [])];
    if (ids.length < 1 || ids.length > 30 || !ids.includes(project.createdBy)) throw new Error('Project access must include its creator and contain 1–30 members.');
    for (const id of ids) { const member = store.users[`${tenantId}/${id}`]; if (!member || !member.isActive) throw new Error(`Only active workspace members can be assigned: ${id}`); }
    project.assignedUserIds = ids; project.updatedAt = nowIso(); saveStore(store);
    return { id: projectId, ...project };
  }

  async function saveProjectContractRequirements(tenantId, projectId, profile) {
    const store = loadStore();
    const me = store.users[`${tenantId}/${uid}`];
    if (!me || !me.isActive || !['owner', 'member'].includes(me.role)) throw new Error('Permission denied.');
    const key = `${tenantId}/${projectId}`;
    const project = store.projects[key];
    if (!project || project.tenantId !== tenantId) throw new Error('Project not found in this workspace.');
    if (me.role !== 'owner' && (!Array.isArray(project.assignedUserIds) || !project.assignedUserIds.includes(uid))) {
      throw new Error('Permission denied for this project.');
    }
    const contractProfile = buildContractProfilePayload(profile);
    project.contractProfile = contractProfile;
    project.updatedAt = nowIso();
    saveStore(store);
    return { id: projectId, ...project };
  }

  async function listSubcontractors(tenantId, projectId) {
    const store = loadStore();
    const me = store.users[`${tenantId}/${uid}`];
    if (!me || !me.isActive) return [];
    const project = store.projects[`${tenantId}/${projectId}`];
    if (!project || (me.role !== 'owner' && !project.assignedUserIds?.includes(uid))) return [];
    return Object.entries(store.subcontractors)
      .filter(([, s]) => s.tenantId === tenantId && s.projectId === projectId)
      .map(([k, s]) => ({ id: k.split('/')[2], ...s }));
  }

  async function createSubcontractor(tenantId, projectId, input) {
    const store = loadStore();
    const me = store.users[`${tenantId}/${uid}`];
    if (!me || !me.isActive || !['owner', 'member'].includes(me.role)) throw new Error('Permission denied.');
    const parentProject = store.projects[`${tenantId}/${projectId}`];
    if (!parentProject || (me.role !== 'owner' && !parentProject.assignedUserIds?.includes(uid))) throw new Error('Permission denied for this project.');
    const id = generateSafeId('sub');
    const ts = nowIso();
    const data = buildSubcontractorPayload({
      tenantId,
      projectId,
      name: input.name,
      trade: input.trade,
      tier: input.tier,
      status: 'active',
      latestVerdict: 'none',
      createdBy: uid,
      createdAt: ts,
      updatedAt: ts
    });
    store.subcontractors[`${tenantId}/${projectId}/${id}`] = data;
    saveStore(store);
    return { id, ...data };
  }

  async function listReviewTasks(tenantId, projectId, subId = '') {
    const store = loadStore();
    const me = store.users[`${tenantId}/${uid}`];
    const project = store.projects[`${tenantId}/${projectId}`];
    if (!me || !me.isActive || !project) return [];
    const canRead = me.role === 'owner' || (Array.isArray(project.assignedUserIds) && project.assignedUserIds.includes(uid));
    if (!canRead) return [];
    return Object.entries(store.reviewTasks)
      .filter(([key, task]) => key.startsWith(`${tenantId}/${projectId}/`)
        && (!subId || task.subId === subId))
      .map(([key, task]) => ({ id: key.split('/').pop(), ...task }))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || b.id.localeCompare(a.id));
  }

  async function createReviewTask(tenantId, projectId, subId, input) {
    const store = loadStore();
    const me = store.users[`${tenantId}/${uid}`];
    const project = store.projects[`${tenantId}/${projectId}`];
    const sub = store.subcontractors[`${tenantId}/${projectId}/${subId}`];
    const canWrite = me?.isActive && (me.role === 'owner' || (me.role === 'member' && Array.isArray(project?.assignedUserIds) && project.assignedUserIds.includes(uid)));
    if (!canWrite || !project || !sub) throw new Error('You do not have access to create a review task for this project and subcontractor.');
    const id = generateSafeId('task');
    const ts = nowIso();
    const payload = buildReviewTaskPayload({
      tenantId, projectId, subId,
      category: input?.category,
      title: input?.title,
      status: 'open',
      priority: input?.priority || 'normal',
      createdBy: uid,
      updatedBy: uid,
      createdAt: ts,
      updatedAt: ts
    });
    store.reviewTasks[`${tenantId}/${projectId}/${id}`] = payload;
    saveStore(store);
    return { id, ...payload };
  }

  async function updateReviewTask(tenantId, projectId, taskId, patch) {
    const store = loadStore();
    const me = store.users[`${tenantId}/${uid}`];
    const project = store.projects[`${tenantId}/${projectId}`];
    const key = `${tenantId}/${projectId}/${taskId}`;
    const existing = store.reviewTasks[key];
    const canWrite = me?.isActive && project && (me.role === 'owner' || (me.role === 'member' && Array.isArray(project.assignedUserIds) && project.assignedUserIds.includes(uid)));
    if (!canWrite || !existing) throw new Error('You do not have access to update this review task.');
    const safePatch = buildReviewTaskUpdatePayload(patch);
    const updated = { ...existing, ...safePatch, updatedBy: uid, updatedAt: nowIso() };
    store.reviewTasks[key] = updated;
    saveStore(store);
    return { id: taskId, ...updated };
  }

  async function saveAnalysisSummary(input) {
    const store = loadStore();
    const me = store.users[`${input.tenantId}/${uid}`];
    if (!me || !me.isActive || !['owner', 'member'].includes(me.role)) throw new Error('Permission denied.');
    const project = store.projects[`${input.tenantId}/${input.projectId}`];
    if (!project || (me.role !== 'owner' && !project.assignedUserIds?.includes(uid))) throw new Error('Permission denied for this project.');
    const id = generateSafeId('sum');
    const data = buildAnalysisSummaryPayload({ ...input, createdBy: uid, createdAt: nowIso() });
    const subKey = `${data.tenantId}/${data.projectId}/${data.subId}`;
    if (!store.subcontractors[subKey]) throw new Error('Parent subcontractor not found.');
    store.analysisSummaries[id] = data;
    store.subcontractors[subKey].latestVerdict = data.verdict;
    store.subcontractors[subKey].updatedAt = nowIso();
    saveStore(store);
    return { id, ...data };
  }

  async function listAnalysisSummaries(tenantId, { pageSize = 20, cursor = null, projectIds = null } = {}) {
    const store = loadStore();
    const me = store.users[`${tenantId}/${uid}`];
    if (!me || !me.isActive) return { items: [], nextCursor: null, hasMore: false };
    const size = Math.max(1, Math.min(50, Math.floor(Number(pageSize) || 20)));
    const allowedProjectSet = me.role === 'owner'
      ? null
      : new Set(
          Object.entries(store.projects)
            .filter(([, p]) => p.tenantId === tenantId && Array.isArray(p.assignedUserIds) && p.assignedUserIds.includes(uid))
            .map(([k]) => k.split('/')[1])
        );
    const ordered = Object.entries(store.analysisSummaries)
      .filter(([, s]) => s.tenantId === tenantId
        && (!allowedProjectSet || allowedProjectSet.has(s.projectId))
        && (!Array.isArray(projectIds) || projectIds.includes(s.projectId)))
      .map(([id, s]) => ({ id, ...s }))
      .sort((a, b) => {
        const byDate = String(b.createdAt).localeCompare(String(a.createdAt));
        return byDate || b.id.localeCompare(a.id);
      });
    const start = cursor
      ? ordered.findIndex(item => String(item.createdAt) === String(cursor.createdAt) && item.id === cursor.id) + 1
      : 0;
    const page = ordered.slice(Math.max(0, start), Math.max(0, start) + size + 1);
    const hasMore = page.length > size;
    const items = page.slice(0, size);
    const last = items[items.length - 1];
    return {
      items,
      nextCursor: hasMore && last ? { id: last.id, createdAt: last.createdAt } : null,
      hasMore
    };
  }

  async function saveReportMetadata(input) {
    const store = loadStore();
    const me = store.users[`${input.tenantId}/${uid}`];
    if (!me || !me.isActive || !['owner', 'member'].includes(me.role)) throw new Error('Permission denied.');
    const project = store.projects[`${input.tenantId}/${input.projectId}`];
    if (!project || (me.role !== 'owner' && !project.assignedUserIds?.includes(uid))) throw new Error('Permission denied for this project.');
    const id = generateSafeId('rpt');
    const data = buildReportMetadataPayload({ ...input, createdBy: uid, generatedAt: nowIso() });
    const subKey = `${data.tenantId}/${data.projectId}/${data.subId}`;
    if (!store.subcontractors[subKey]) throw new Error('Parent subcontractor not found.');
    if (data.summaryId) {
      const refSummary = store.analysisSummaries[data.summaryId];
      if (!refSummary || refSummary.tenantId !== data.tenantId || refSummary.projectId !== data.projectId || refSummary.subId !== data.subId) {
        throw new Error('Permission denied: referenced summary does not belong to this tenant, project, and subcontractor.');
      }
    }
    store.reportMetadata[id] = data;
    saveStore(store);
    return { id, ...data };
  }

  async function listReportMetadata(tenantId, { pageSize = 12, cursor = null, projectIds = null } = {}) {
    const store = loadStore();
    const me = store.users[`${tenantId}/${uid}`];
    if (!me || !me.isActive) return { items: [], nextCursor: null, hasMore: false };
    const size = Math.max(1, Math.min(50, Math.floor(Number(pageSize) || 12)));
    const allowedProjectSet = me.role === 'owner'
      ? null
      : new Set(
          Object.entries(store.projects)
            .filter(([, p]) => p.tenantId === tenantId && Array.isArray(p.assignedUserIds) && p.assignedUserIds.includes(uid))
            .map(([k]) => k.split('/')[1])
        );
    const ordered = Object.entries(store.reportMetadata)
      .filter(([, r]) => r.tenantId === tenantId
        && (!allowedProjectSet || allowedProjectSet.has(r.projectId))
        && (!Array.isArray(projectIds) || projectIds.includes(r.projectId)))
      .map(([id, r]) => ({ id, ...r }))
      .sort((a, b) => {
        const byDate = String(b.generatedAt).localeCompare(String(a.generatedAt));
        return byDate || b.id.localeCompare(a.id);
      });
    const start = cursor
      ? ordered.findIndex(item => String(item.generatedAt) === String(cursor.generatedAt) && item.id === cursor.id) + 1
      : 0;
    const page = ordered.slice(Math.max(0, start), Math.max(0, start) + size + 1);
    const hasMore = page.length > size;
    const items = page.slice(0, size);
    const last = items[items.length - 1];
    return {
      items,
      nextCursor: hasMore && last ? { id: last.id, generatedAt: last.generatedAt } : null,
      hasMore
    };
  }

  return {
    mode: 'demo',
    ensureDefaultWorkspace,
    loadWorkspace,
    listMembers,
    addMember,
    updateMember,
    listProjects,
    createProject,
    saveProjectContractRequirements,
    updateProjectAccess,
    listSubcontractors,
    createSubcontractor,
    createReviewTask,
    listReviewTasks,
    updateReviewTask,
    saveAnalysisSummary,
    listAnalysisSummaries,
    saveReportMetadata,
    listReportMetadata
  };
}
