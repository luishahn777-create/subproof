// Browser-side Firebase Auth & Firestore client (modular Web SDK v13.5.1 via gstatic ESM).
// Loads ONLY real config from /firebase-applet-config.json (never fabricated keys/placeholders).
// Explicitly initializes Firestore with cfg.firestoreDatabaseId (never defaults to '(default)').
// NO Firebase Storage or paid/Blaze services are imported or used.

import {
  ASSIGNABLE_MEMBER_ROLES,
  assertValidId,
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
  generateSafeId,
  isRealFirebaseConfig,
  isValidId,
  sanitizeBoundedString,
  MAX_DISPLAY_NAME_LEN
} from './schema.js';

const SDK_BASE = 'https://www.gstatic.com/firebasejs/13.5.1';

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
});

let initPromise = null;
let cached = null;

export function handleFirestoreError(_auth, error, operationType, _path) {
  const code = typeof error?.code === 'string' ? error.code : '';
  const messages = {
    'permission-denied': 'Permission denied for this workspace action.',
    'unauthenticated': 'Please sign in again to continue.',
    'failed-precondition': 'A required database index or condition is not ready yet. Try again later or verify Firebase Console indexes.',
    'unavailable': 'Cloud workspace service is temporarily unavailable. Check your connection or use Local Demo Mode.',
    'deadline-exceeded': 'Cloud workspace request timed out. Please try again.',
    'resource-exhausted': 'Cloud workspace quota limit reached. Please try again later.',
    'not-found': 'The requested workspace record was not found.'
  };
  const safeOp = typeof operationType === 'string' ? operationType : 'unknown';
  console.error('Firestore Error:', code || 'unknown', safeOp);
  const friendly = messages[code] || 'Could not complete the cloud workspace request. Please try again.';
  const wrapped = new Error(friendly);
  if (code) wrapped.code = code;
  throw wrapped;
}

export function formatAuthError(err) {
  const code = err?.code || '';
  switch (code) {
    case 'auth/invalid-email': return 'Enter a valid email address.';
    case 'auth/missing-password': return 'Enter a password.';
    case 'auth/weak-password': return 'Password must be at least 6 characters.';
    case 'auth/email-already-in-use': return 'An account with this email already exists.';
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password': return 'Incorrect email or password.';
    case 'auth/too-many-requests': return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password). You can enable it there or use Local Demo Mode below.';
    case 'auth/network-request-failed':
      return 'Network error contacting Firebase Authentication. Check your connection or use Local Demo Mode.';
    default:
      return err?.message || 'Authentication request failed.';
  }
}

async function loadFirebaseModules() {
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${SDK_BASE}/firebase-app.js`),
    import(`${SDK_BASE}/firebase-auth.js`),
    import(`${SDK_BASE}/firebase-firestore.js`)
  ]);
  return { appMod, authMod, fsMod };
}

async function testConnection(fsMod, db) {
  try {
    await fsMod.getDocFromServer(fsMod.doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      throw error;
    }
    // Expected permission-denied against default-deny rules proves live connectivity.
  }
}

export async function initFirebase() {
  if (cached) return cached;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const res = await fetch('/firebase-applet-config.json', { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`Firebase config unavailable (HTTP ${res.status}).`);
    }
    const cfg = await res.json();
    if (!isRealFirebaseConfig(cfg)) {
      throw new Error('Firebase configuration is missing or incomplete.');
    }

    const { appMod, authMod, fsMod } = await loadFirebaseModules();
    const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(cfg);
    const auth = authMod.getAuth(app);
    // CRITICAL: Always pass cfg.firestoreDatabaseId explicitly
    const db = fsMod.getFirestore(app, cfg.firestoreDatabaseId);

    // Non-fatal startup probe per error-handling-and-sdk.md
    let offline = false;
    try {
      await testConnection(fsMod, db);
    } catch {
      offline = true;
    }

    const client = buildClient(cfg, auth, db, authMod, fsMod, offline);
    cached = client;
    return client;
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

function buildClient(cfg, auth, db, authMod, fsMod, initialOffline) {
  const {
    collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
    query, where, orderBy, documentId, startAfter, limit, serverTimestamp, writeBatch
  } = fsMod;

  function requireUid() {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('You must be signed in.');
    return uid;
  }

  function mapSnap(snap) {
    return { id: snap.id, ...snap.data() };
  }

  function toMillis(val) {
    if (!val) return 0;
    if (typeof val.toMillis === 'function') return val.toMillis();
    if (val instanceof Date) return val.getTime();
    if (typeof val === 'number') return val;
    const ms = Date.parse(String(val));
    return Number.isFinite(ms) ? ms : 0;
  }

  async function listScopedHistoryCollection(collectionName, timeField, tid, { size, cursor = null, projectIds = null }) {
    if (Array.isArray(projectIds)) {
      const uniqueIds = [...new Set(projectIds)];
      if (uniqueIds.length === 0) return { items: [], nextCursor: null, hasMore: false };
      if (uniqueIds.length > 30) throw new Error('A member can access at most 30 projects in one history query.');
      for (const pid of uniqueIds) assertValidId(pid, 'projectId');

      if (uniqueIds.length === 1) {
        const constraints = [
          where('tenantId', '==', tid),
          where('projectId', '==', uniqueIds[0]),
          orderBy(timeField, 'desc'),
          orderBy(documentId(), 'desc')
        ];
        if (cursor) constraints.push(startAfter(cursor));
        constraints.push(limit(size + 1));
        const q = query(collection(db, collectionName), ...constraints);
        const snap = await getDocs(q);
        const hasMore = snap.docs.length > size;
        const pageDocs = snap.docs.slice(0, size);
        return {
          items: pageDocs.map(mapSnap),
          nextCursor: hasMore ? pageDocs[pageDocs.length - 1] : null,
          hasMore
        };
      }

      // Multi-project non-owner history: run per-project equality queries so Firestore Rules
      // can statically verify project assignment with 2 doc lookups per query (no fragile `in` limit).
      const prevByProject = cursor && cursor.mode === 'multi' && cursor.byProject ? cursor.byProject : {};
      const snaps = await Promise.all(uniqueIds.map(pid => {
        const constraints = [
          where('tenantId', '==', tid),
          where('projectId', '==', pid),
          orderBy(timeField, 'desc'),
          orderBy(documentId(), 'desc')
        ];
        if (prevByProject[pid]) constraints.push(startAfter(prevByProject[pid]));
        constraints.push(limit(size + 1));
        return getDocs(query(collection(db, collectionName), ...constraints)).then(snap => ({ pid, snap }));
      }));

      const merged = [];
      for (const { pid, snap } of snaps) {
        for (const docSnap of snap.docs) {
          const item = mapSnap(docSnap);
          merged.push({ pid, docSnap, item, ms: toMillis(item[timeField]) });
        }
      }
      merged.sort((a, b) => (b.ms - a.ms) || String(b.item.id).localeCompare(String(a.item.id)));
      const hasMore = merged.length > size;
      const pageEntries = merged.slice(0, size);
      const nextByProject = { ...prevByProject };
      for (const entry of pageEntries) {
        nextByProject[entry.pid] = entry.docSnap;
      }
      return {
        items: pageEntries.map(e => e.item),
        nextCursor: hasMore ? { mode: 'multi', byProject: nextByProject } : null,
        hasMore
      };
    }

    const constraints = [
      where('tenantId', '==', tid),
      orderBy(timeField, 'desc'),
      orderBy(documentId(), 'desc')
    ];
    if (cursor) constraints.push(startAfter(cursor));
    constraints.push(limit(size + 1));
    const q = query(collection(db, collectionName), ...constraints);
    const snap = await getDocs(q);
    const hasMore = snap.docs.length > size;
    const pageDocs = snap.docs.slice(0, size);
    return {
      items: pageDocs.map(mapSnap),
      nextCursor: hasMore ? pageDocs[pageDocs.length - 1] : null,
      hasMore
    };
  }

  return {
    mode: 'firebase',
    projectId: cfg.projectId,
    databaseId: cfg.firestoreDatabaseId,
    offline: initialOffline,

    subscribeAuth(callback) {
      return authMod.onAuthStateChanged(auth, callback);
    },

    getCurrentUser() {
      return auth.currentUser;
    },

    async signUp(email, password, displayName = '') {
      const cred = await authMod.createUserWithEmailAndPassword(auth, email.trim(), password);
      const cleanName = sanitizeBoundedString(displayName, MAX_DISPLAY_NAME_LEN);
      if (cleanName) {
        try {
          await authMod.updateProfile(cred.user, { displayName: cleanName });
        } catch {
          // Non-fatal profile name update failure
        }
      }
      try {
        await authMod.sendEmailVerification(cred.user);
      } catch {
        // User can resend verification from dashboard banner
      }
      return cred.user;
    },

    async signIn(email, password) {
      const cred = await authMod.signInWithEmailAndPassword(auth, email.trim(), password);
      return cred.user;
    },

    async signOut() {
      await authMod.signOut(auth);
    },

    async resetPassword(email) {
      await authMod.sendPasswordResetEmail(auth, email.trim());
    },

    async resendVerification() {
      if (!auth.currentUser) throw new Error('Not signed in.');
      await authMod.sendEmailVerification(auth.currentUser);
    },

    async refreshUser() {
      if (!auth.currentUser) return null;
      await authMod.reload(auth.currentUser);
      await auth.currentUser.getIdToken(true);
      return auth.currentUser;
    },

    // Atomic tenant + initial-owner bootstrap matching firestore.rules getAfter/existsAfter
    async ensureDefaultWorkspace(workspaceName = 'My Workspace') {
      const user = auth.currentUser;
      if (!user) throw new Error('Not signed in.');
      const tenantId = deriveDefaultTenantId(user.uid);
      const existing = await this.loadWorkspace(tenantId);
      if (existing) return existing;
      if (!user.emailVerified) {
        const err = new Error('Please verify your email address before creating your cloud workspace.');
        err.code = 'email_unverified';
        throw err;
      }

      const tenantRef = doc(db, 'tenants', tenantId);
      const memberRef = doc(db, 'tenants', tenantId, 'users', user.uid);
      const tenantData = buildTenantPayload({
        name: workspaceName,
        ownerId: user.uid,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      const memberData = buildTenantUserPayload({
        userId: user.uid,
        tenantId,
        displayName: user.displayName || user.email?.split('@')[0] || 'Owner',
        email: user.email || '',
        role: 'owner',
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      const batch = writeBatch(db);
      batch.set(tenantRef, tenantData);
      batch.set(memberRef, memberData);
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.CREATE, `tenants/${tenantId}`);
      }
      return this.loadWorkspace(tenantId);
    },

    async loadWorkspace(tenantId) {
      const uid = requireUid();
      const tid = assertValidId(tenantId, 'tenantId');
      const memberPath = `tenants/${tid}/users/${uid}`;
      let memSnap;
      try {
        memSnap = await getDoc(doc(db, 'tenants', tid, 'users', uid));
      } catch (err) {
        const code = err?.code || '';
        if (code === 'permission-denied') return null;
        handleFirestoreError(auth, err, OperationType.GET, memberPath);
      }
      if (!memSnap.exists()) return null;
      const membership = mapSnap(memSnap);
      if (!membership.isActive) return null;

      const tPath = `tenants/${tid}`;
      try {
        const tSnap = await getDoc(doc(db, 'tenants', tid));
        if (!tSnap.exists()) return null;
        return { tenant: mapSnap(tSnap), membership };
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.GET, tPath);
      }
    },

    async listMembers(tenantId) {
      requireUid();
      const tid = assertValidId(tenantId, 'tenantId');
      const path = `tenants/${tid}/users`;
      try {
        const snap = await getDocs(query(collection(db, 'tenants', tid, 'users'), limit(50)));
        return snap.docs.map(mapSnap);
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.LIST, path);
      }
    },

    async addMember(tenantId, { userId, email = '', displayName = '', role = 'member' }) {
      const uid = requireUid();
      const tid = assertValidId(tenantId, 'tenantId');
      const targetUid = assertValidId(userId, 'userId');
      if (targetUid === uid) {
        throw new Error('Cannot overwrite your own membership record.');
      }
      if (!ASSIGNABLE_MEMBER_ROLES.includes(role)) {
        throw new Error('Only "member" or "viewer" roles may be assigned.');
      }
      const path = `tenants/${tid}/users/${targetUid}`;
      const payload = buildTenantUserPayload({
        userId: targetUid,
        tenantId: tid,
        displayName,
        email,
        role,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      try {
        await setDoc(doc(db, 'tenants', tid, 'users', targetUid), payload);
        return { id: targetUid, ...payload };
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.CREATE, path);
      }
    },

    async updateMember(tenantId, userId, { role, isActive, displayName }) {
      const uid = requireUid();
      const tid = assertValidId(tenantId, 'tenantId');
      const targetUid = assertValidId(userId, 'userId');
      if (targetUid === uid && (role !== undefined || isActive !== undefined)) {
        throw new Error('Cannot change your own role or active status.');
      }
      if (role !== undefined && !ASSIGNABLE_MEMBER_ROLES.includes(role)) {
        throw new Error('Only "member" or "viewer" roles may be assigned.');
      }
      const patch = { updatedAt: serverTimestamp() };
      if (role !== undefined) patch.role = role;
      if (isActive !== undefined) patch.isActive = Boolean(isActive);
      if (displayName !== undefined) patch.displayName = sanitizeBoundedString(displayName, MAX_DISPLAY_NAME_LEN);
      const path = `tenants/${tid}/users/${targetUid}`;
      try {
        await updateDoc(doc(db, 'tenants', tid, 'users', targetUid), patch);
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.UPDATE, path);
      }
    },

    async listProjects(tenantId) {
      requireUid();
      const tid = assertValidId(tenantId, 'tenantId');
      const path = `tenants/${tid}/projects`;
      try {
        const memberSnap = await getDoc(doc(db, 'tenants', tid, 'users', auth.currentUser.uid));
        if (!memberSnap.exists() || memberSnap.data().isActive !== true) return [];
        const constraints = [where('tenantId', '==', tid)];
        if (memberSnap.data().role !== 'owner') constraints.push(where('assignedUserIds', 'array-contains', auth.currentUser.uid));
        constraints.push(limit(50));
        const q = query(collection(db, 'tenants', tid, 'projects'), ...constraints);
        const snap = await getDocs(q);
        return snap.docs.map(mapSnap);
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.LIST, path);
      }
    },

    async createProject(tenantId, input) {
      const uid = requireUid();
      const tid = assertValidId(tenantId, 'tenantId');
      const pid = generateSafeId('proj');
      const path = `tenants/${tid}/projects/${pid}`;
      const payload = buildProjectPayload({
        tenantId: tid,
        name: input.name,
        state: input.state,
        trade: input.trade,
        valueBand: input.valueBand,
        tier: input.tier,
        contractProfile: input.contractProfile || null,
        assignedUserIds: [uid],
        status: 'active',
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      try {
        await setDoc(doc(db, 'tenants', tid, 'projects', pid), payload);
        return { id: pid, ...payload };
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.CREATE, path);
      }
    },

    async updateProjectAccess(tenantId, projectId, userIds) {
      requireUid();
      const tid = assertValidId(tenantId, 'tenantId');
      const pid = assertValidId(projectId, 'projectId');
      const ids = [...new Set(userIds || [])];
      if (ids.length < 1 || ids.length > 30 || ids.some(id => !isValidId(id))) throw new Error('Choose 1–30 valid workspace members.');
      const memberDocs = await Promise.all(ids.map(id => getDoc(doc(db, 'tenants', tid, 'users', id))));
      if (memberDocs.some(snap => !snap.exists() || snap.data().isActive !== true)) throw new Error('Only active workspace members can be assigned.');
      const projectRef = doc(db, 'tenants', tid, 'projects', pid);
      const projectSnap = await getDoc(projectRef);
      if (!projectSnap.exists() || !ids.includes(projectSnap.data().createdBy)) throw new Error('Project access must include its creator.');
      try { await updateDoc(projectRef, { assignedUserIds: ids, updatedAt: serverTimestamp() }); return { id: pid, ...projectSnap.data(), assignedUserIds: ids }; }
      catch (err) { handleFirestoreError(auth, err, OperationType.UPDATE, `tenants/${tid}/projects/${pid}`); }
    },

    async saveProjectContractRequirements(tenantId, projectId, profile) {
      const tid = assertValidId(tenantId, 'tenantId');
      const pid = assertValidId(projectId, 'projectId');
      requireUid();
      const contractProfile = buildContractProfilePayload(profile);
      const path = `tenants/${tid}/projects/${pid}`;
      try {
        await updateDoc(doc(db, 'tenants', tid, 'projects', pid), {
          contractProfile,
          updatedAt: serverTimestamp()
        });
        const snap = await getDoc(doc(db, 'tenants', tid, 'projects', pid));
        if (!snap.exists() || snap.data().tenantId !== tid) throw new Error('Project not found in this workspace.');
        return { id: pid, ...snap.data() };
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.UPDATE, path);
      }
    },

    async listSubcontractors(tenantId, projectId) {
      requireUid();
      const tid = assertValidId(tenantId, 'tenantId');
      const pid = assertValidId(projectId, 'projectId');
      const path = `tenants/${tid}/projects/${pid}/subcontractors`;
      try {
        const q = query(
          collection(db, 'tenants', tid, 'projects', pid, 'subcontractors'),
          where('tenantId', '==', tid),
          where('projectId', '==', pid),
          limit(50)
        );
        const snap = await getDocs(q);
        return snap.docs.map(mapSnap);
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.LIST, path);
      }
    },

    async createSubcontractor(tenantId, projectId, input) {
      const uid = requireUid();
      const tid = assertValidId(tenantId, 'tenantId');
      const pid = assertValidId(projectId, 'projectId');
      const sid = generateSafeId('sub');
      const path = `tenants/${tid}/projects/${pid}/subcontractors/${sid}`;
      const payload = buildSubcontractorPayload({
        tenantId: tid,
        projectId: pid,
        name: input.name,
        trade: input.trade,
        tier: input.tier,
        status: 'active',
        latestVerdict: 'none',
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      try {
        await setDoc(doc(db, 'tenants', tid, 'projects', pid, 'subcontractors', sid), payload);
        return { id: sid, ...payload };
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.CREATE, path);
      }
    },

    async saveAnalysisSummary(input) {
      const uid = requireUid();
      const id = generateSafeId('sum');
      const payload = buildAnalysisSummaryPayload({
        ...input,
        createdBy: uid,
        createdAt: serverTimestamp()
      });
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'analysisSummaries', id), payload);
        batch.update(
          doc(db, 'tenants', payload.tenantId, 'projects', payload.projectId, 'subcontractors', payload.subId),
          { latestVerdict: payload.verdict, updatedAt: serverTimestamp() }
        );
        await batch.commit();
        return { id, ...payload };
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.CREATE, `analysisSummaries/${id}`);
      }
    },

    async listAnalysisSummaries(tenantId, { pageSize = 20, cursor = null, projectIds = null } = {}) {
      requireUid();
      const tid = assertValidId(tenantId, 'tenantId');
      const size = Math.max(1, Math.min(50, Math.floor(Number(pageSize) || 20)));
      try {
        return await listScopedHistoryCollection('analysisSummaries', 'createdAt', tid, { size, cursor, projectIds });
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.LIST, 'analysisSummaries');
      }
    },

    async saveReportMetadata(input) {
      const uid = requireUid();
      const id = generateSafeId('rpt');
      const payload = buildReportMetadataPayload({
        ...input,
        createdBy: uid,
        generatedAt: serverTimestamp()
      });
      try {
        await setDoc(doc(db, 'reportMetadata', id), payload);
        return { id, ...payload };
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.CREATE, `reportMetadata/${id}`);
      }
    },

    async listReportMetadata(tenantId, { pageSize = 12, cursor = null, projectIds = null } = {}) {
      requireUid();
      const tid = assertValidId(tenantId, 'tenantId');
      const size = Math.max(1, Math.min(50, Math.floor(Number(pageSize) || 12)));
      try {
        return await listScopedHistoryCollection('reportMetadata', 'generatedAt', tid, { size, cursor, projectIds });
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.LIST, 'reportMetadata');
      }
    },

    async createReviewTask(tenantId, projectId, subId, input) {
      const uid = requireUid();
      const tid = assertValidId(tenantId, 'tenantId');
      const pid = assertValidId(projectId, 'projectId');
      const sid = assertValidId(subId, 'subId');
      const id = generateSafeId('task');
      const path = `tenants/${tid}/projects/${pid}/reviewTasks/${id}`;
      const payload = buildReviewTaskPayload({
        tenantId: tid,
        projectId: pid,
        subId: sid,
        category: input?.category,
        title: input?.title,
        status: 'open',
        priority: input?.priority || 'normal',
        createdBy: uid,
        updatedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      try {
        await setDoc(doc(db, 'tenants', tid, 'projects', pid, 'reviewTasks', id), payload);
        return { id, ...payload };
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.CREATE, path);
      }
    },

    async listReviewTasks(tenantId, projectId, subId = '') {
      requireUid();
      const tid = assertValidId(tenantId, 'tenantId');
      const pid = assertValidId(projectId, 'projectId');
      const sid = subId ? assertValidId(subId, 'subId') : '';
      const path = `tenants/${tid}/projects/${pid}/reviewTasks`;
      try {
        const q = query(collection(db, 'tenants', tid, 'projects', pid, 'reviewTasks'), orderBy('createdAt', 'desc'), limit(50));
        const snap = await getDocs(q);
        const tasks = snap.docs.map(mapSnap);
        return sid ? tasks.filter(task => task.subId === sid) : tasks;
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.LIST, path);
      }
    },

    async updateReviewTask(tenantId, projectId, taskId, patch) {
      const uid = requireUid();
      const tid = assertValidId(tenantId, 'tenantId');
      const pid = assertValidId(projectId, 'projectId');
      const id = assertValidId(taskId, 'taskId');
      const safePatch = buildReviewTaskUpdatePayload(patch);
      const path = `tenants/${tid}/projects/${pid}/reviewTasks/${id}`;
      try {
        await updateDoc(doc(db, 'tenants', tid, 'projects', pid, 'reviewTasks', id), {
          ...safePatch,
          updatedBy: uid,
          updatedAt: serverTimestamp()
        });
        return { id, ...safePatch, updatedBy: uid };
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.UPDATE, path);
      }
    },

    async deleteProject(tenantId, projectId) {
      requireUid();
      const tid = assertValidId(tenantId, 'tenantId');
      const pid = assertValidId(projectId, 'projectId');
      try {
        await deleteDoc(doc(db, 'tenants', tid, 'projects', pid));
      } catch (err) {
        handleFirestoreError(auth, err, OperationType.DELETE, `tenants/${tid}/projects/${pid}`);
      }
    }
  };
}
