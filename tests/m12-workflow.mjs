import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWorkspaceController } from '../js/ui/workspace.js';

let passed = 0;
async function test(name, fn) {
  await fn();
  console.log('  PASS', name);
  passed++;
}

function makeDeferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function createMockElement(id = '') {
  const listeners = new Map();
  const attrs = new Map();
  const submitBtn = { disabled: false };
  const el = {
    id,
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    innerHTML: '',
    className: '',
    checked: false,
    open: false,
    options: [],
    elements: [],
    selectedOptions: [],
    classList: { toggle() {} },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    querySelector(sel) {
      if (sel === 'button[type="submit"]') return submitBtn;
      return null;
    },
    querySelectorAll() { return []; },
    closest() { return null; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    async dispatch(type, ev = {}) {
      const fns = listeners.get(type) || [];
      for (const fn of fns) {
        await fn({ preventDefault() {}, target: el, ...ev });
      }
    },
    insertAdjacentHTML(_pos, html) { el.innerHTML += html; },
    append(opt) { el.options.push(opt); }
  };
  return el;
}

async function withWorkspaceDom(fn) {
  const elements = new Map();
  const getEl = id => {
    if (!elements.has(id)) elements.set(id, createMockElement(id));
    return elements.get(id);
  };
  const storage = new Map();
  const prevDocument = globalThis.document;
  const prevWindow = globalThis.window;
  const prevLocalStorage = globalThis.localStorage;

  globalThis.document = {
    getElementById: id => getEl(id),
    createElement: () => createMockElement()
  };
  globalThis.window = {
    location: {
      hash: '#/login',
      replace(h) { this.hash = h; }
    },
    addEventListener() {}
  };
  globalThis.localStorage = {
    getItem: k => storage.has(k) ? storage.get(k) : null,
    setItem: (k, v) => { storage.set(k, String(v)); },
    removeItem: k => { storage.delete(k); }
  };

  try {
    await fn({ getEl, storage });
  } finally {
    globalThis.document = prevDocument;
    globalThis.window = prevWindow;
    globalThis.localStorage = prevLocalStorage;
  }
}

function makeInMemoryClient(overrides = {}) {
  const projects = [];
  const subsByProject = new Map();
  const summaries = [];
  const reports = [];
  const members = [{ userId: 'u1', displayName: 'Owner', email: 'owner@example.test', role: 'owner', isActive: true }];
  let projSeq = 0;
  let subSeq = 0;
  let sumSeq = 0;
  let repSeq = 0;

  return {
    state: { projects, subsByProject, summaries, reports, members },
    loadWorkspace: async () => null,
    ensureDefaultWorkspace: async name => ({
      tenant: { id: 'ws_m12', name },
      membership: { userId: 'u1', role: 'owner', isActive: true }
    }),
    listProjects: async () => [...projects],
    createProject: async (_tid, input) => {
      const p = { id: `proj_${++projSeq}`, name: input.name, state: input.state, trade: input.trade, valueBand: input.valueBand, tier: input.tier, createdBy: 'u1', assignedUserIds: ['u1'], contractProfile: input.contractProfile || null };
      projects.push(p);
      subsByProject.set(p.id, []);
      return p;
    },
    listSubcontractors: async (_tid, pid) => [...(subsByProject.get(pid) || [])],
    createSubcontractor: async (_tid, pid, input) => {
      const s = { id: `sub_${++subSeq}`, name: input.name, trade: input.trade, tier: input.tier, latestVerdict: 'none' };
      const list = subsByProject.get(pid) || [];
      list.push(s);
      subsByProject.set(pid, list);
      return s;
    },
    listMembers: async () => [...members],
    addMember: async (_tid, m) => {
      members.push({ ...m, isActive: true });
      return m;
    },
    listAnalysisSummaries: async () => ({ items: [...summaries], nextCursor: null, hasMore: false }),
    saveAnalysisSummary: async payload => {
      const saved = {
        id: `sum_${++sumSeq}`,
        projectId: payload.projectId,
        subId: payload.subId,
        verdict: payload.result.verdict,
        confidence: 'low',
        ocrUsed: Boolean(payload.ocrUsed),
        metrics: { verifiedCount: 0, needsReviewCount: 1, gapCount: 0, missingCount: 0 },
        createdAt: new Date().toISOString()
      };
      summaries.push(saved);
      return saved;
    },
    listReportMetadata: async () => ({ items: [...reports], nextCursor: null, hasMore: false }),
    saveReportMetadata: async payload => {
      const saved = {
        id: `rep_${++repSeq}`,
        ...payload,
        generatedAt: new Date().toISOString()
      };
      reports.push(saved);
      return saved;
    },
    saveProjectContractRequirements: async (_tid, pid, profile) => {
      const p = projects.find(item => item.id === pid);
      if (p) p.contractProfile = profile;
      return p;
    },
    ...overrides
  };
}

console.log('M12 First Customer Workflow Hardening Tests');

await test('1. Mode badge clearly distinguishes Local Demo vs Firebase mode and cloud PDF storage stays explicitly disabled', async () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="ws-mode-badge"/);
  assert.match(html, /Cloud PDF storage is disabled\./);
  assert.match(html, /id="ws-onboarding-hint"/);
  assert.match(html, /id="ws-history-details"/);
  assert.match(html, /id="ws-history-summary"/);
  // Preserve M8/M9 anchor IDs
  for (const id of ['tab-login', 'form-login', 'auth-msg', 'ws-msg', 'hint', 'out', 'file', 'ws-home-btn', 'ws-demo-tools']) {
    assert.ok(html.includes(`id="${id}"`), `index.html must preserve id="${id}"`);
  }

  const appSrc = readFileSync(new URL('../js/ui/app.js', import.meta.url), 'utf8');
  assert.match(appSrc, /Local Demo \(this browser only\)/);
  assert.match(appSrc, /Firebase cloud/);
  assert.match(appSrc, /no PDF\/OCR text/);
  assert.match(appSrc, /no PDF bytes stored/);

  // Local Demo mode badge
  await withWorkspaceDom(async ({ getEl }) => {
    const ws = createWorkspaceController({
      initFirebaseFn: () => new Promise(() => {}),
      createDemoClientFn: () => makeInMemoryClient()
    });
    ws.start();
    await getEl('enter-demo-btn').dispatch('click');
    await new Promise(r => setTimeout(r, 20));
    assert.equal(getEl('ws-mode-badge').textContent, 'LOCAL DEMO (BROWSER ONLY)');
    assert.equal(getEl('ws-mode-badge').className, 'ws-chip ws-chip-demo');
  });

  // Firebase mode badge
  await withWorkspaceDom(async ({ getEl }) => {
    const fbClient = makeInMemoryClient({
      offline: false,
      subscribeAuth: cb => {
        cb({ uid: 'u1', email: 'real@example.test', emailVerified: true });
        return () => {};
      }
    });
    const ws = createWorkspaceController({
      initFirebaseFn: async () => fbClient,
      createDemoClientFn: () => makeInMemoryClient()
    });
    ws.start();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(getEl('ws-mode-badge').textContent, 'FIREBASE CLOUD (SUMMARIES ONLY)');
    assert.equal(getEl('ws-mode-badge').className, 'ws-chip ws-chip-cloud');
  });
});

await test('2. Onboarding steps and disabled states respond accurately to empty workspace, project/sub creation, viewer role, and unverified email', async () => {
  // Demo owner progression
  await withWorkspaceDom(async ({ getEl }) => {
    const client = makeInMemoryClient();
    const ws = createWorkspaceController({
      initFirebaseFn: () => new Promise(() => {}),
      createDemoClientFn: () => client
    });
    ws.start();
    await getEl('enter-demo-btn').dispatch('click');
    await new Promise(r => setTimeout(r, 20));

    assert.equal(getEl('ws-onboarding-hint').hidden, false);
    assert.match(getEl('ws-onboarding-hint').textContent, /Step 1 of 3/);
    assert.equal(getEl('ws-project-name').disabled, false);
    assert.equal(getEl('ws-project-create-btn').disabled, false);
    assert.equal(getEl('ws-sub-name').disabled, true);
    assert.equal(getEl('ws-sub-create-btn').disabled, true);
    assert.equal(getEl('ws-save-contract-btn').disabled, true);

    getEl('ws-project-name').value = 'Oakwood Clinic';
    await getEl('ws-project-create-form').dispatch('submit');
    await new Promise(r => setTimeout(r, 20));

    assert.equal(getEl('ws-onboarding-hint').hidden, false);
    assert.match(getEl('ws-onboarding-hint').textContent, /Step 2 of 3/);
    assert.equal(getEl('ws-sub-name').disabled, false);
    assert.equal(getEl('ws-sub-create-btn').disabled, false);
    assert.equal(getEl('ws-save-contract-btn').disabled, false);

    getEl('ws-sub-name').value = 'Summit Roofing LLC';
    await getEl('ws-sub-create-form').dispatch('submit');
    await new Promise(r => setTimeout(r, 20));

    assert.equal(getEl('ws-onboarding-hint').hidden, true);
    assert.equal(getEl('ws-onboarding-hint').textContent, '');
  });

  // Viewer role (read-only)
  await withWorkspaceDom(async ({ getEl }) => {
    const client = makeInMemoryClient({
      ensureDefaultWorkspace: async () => ({
        tenant: { id: 'ws_viewer', name: 'Viewer WS' },
        membership: { userId: 'u_view', role: 'viewer', isActive: true }
      }),
      listProjects: async () => [{ id: 'p1', name: 'P1', state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p' }]
    });
    const ws = createWorkspaceController({
      initFirebaseFn: () => new Promise(() => {}),
      createDemoClientFn: () => client
    });
    ws.start();
    await getEl('enter-demo-btn').dispatch('click');
    await new Promise(r => setTimeout(r, 20));

    assert.equal(getEl('ws-onboarding-hint').hidden, false);
    assert.match(getEl('ws-onboarding-hint').textContent, /Read-only access/);
    assert.equal(getEl('ws-project-name').disabled, true);
    assert.equal(getEl('ws-project-create-btn').disabled, true);
    assert.equal(getEl('ws-sub-name').disabled, true);
    assert.equal(getEl('ws-sub-create-btn').disabled, true);
    assert.equal(getEl('ws-save-contract-btn').disabled, true);
  });

  // Unverified Firebase user
  await withWorkspaceDom(async ({ getEl }) => {
    const fbClient = makeInMemoryClient({
      offline: false,
      subscribeAuth: cb => {
        cb({ uid: 'u1', email: 'unverified@example.test', emailVerified: false });
        return () => {};
      }
    });
    const ws = createWorkspaceController({
      initFirebaseFn: async () => fbClient,
      createDemoClientFn: () => makeInMemoryClient()
    });
    ws.start();
    await new Promise(r => setTimeout(r, 20));

    assert.equal(getEl('ws-onboarding-hint').hidden, false);
    assert.match(getEl('ws-onboarding-hint').textContent, /Verify your email address/);
    assert.equal(getEl('ws-project-name').disabled, true);
    assert.equal(getEl('ws-project-create-btn').disabled, true);
    assert.equal(getEl('ws-sub-name').disabled, true);
    assert.equal(getEl('ws-sub-create-btn').disabled, true);
    assert.equal(getEl('ws-save-contract-btn').disabled, true);
  });
});

await test('3. Whitespace-only submissions are rejected and submit buttons disable during pending requests', async () => {
  await withWorkspaceDom(async ({ getEl }) => {
    let createProjCalls = 0;
    let createSubCalls = 0;
    let addMemberCalls = 0;
    const projDef = makeDeferred();

    const base = makeInMemoryClient();
    const client = {
      ...base,
      createProject: async (_tid, input) => {
        createProjCalls++;
        await projDef.promise;
        return base.createProject(_tid, input);
      },
      createSubcontractor: async (_tid, pid, input) => {
        createSubCalls++;
        return base.createSubcontractor(_tid, pid, input);
      },
      addMember: async (_tid, m) => {
        addMemberCalls++;
        return base.addMember(_tid, m);
      }
    };

    const ws = createWorkspaceController({
      initFirebaseFn: () => new Promise(() => {}),
      createDemoClientFn: () => client
    });
    ws.start();
    await getEl('enter-demo-btn').dispatch('click');
    await new Promise(r => setTimeout(r, 20));

    // Whitespace project name
    getEl('ws-project-name').value = '   ';
    await getEl('ws-project-create-form').dispatch('submit');
    assert.equal(createProjCalls, 0);
    assert.equal(getEl('ws-msg').textContent, 'Enter a project name.');

    // Whitespace member UID
    getEl('ws-member-uid').value = '   ';
    await getEl('ws-member-add-form').dispatch('submit');
    assert.equal(addMemberCalls, 0);
    assert.equal(getEl('ws-msg').textContent, 'Enter a member Firebase UID.');

    // Valid project submit disables button while pending
    getEl('ws-project-name').value = 'North Tower';
    const pendingProj = getEl('ws-project-create-form').dispatch('submit');
    assert.equal(getEl('ws-project-create-btn').disabled, true, 'project submit button must disable while pending');
    projDef.resolve();
    await pendingProj;
    await new Promise(r => setTimeout(r, 20));
    assert.equal(createProjCalls, 1);
    assert.equal(getEl('ws-project-create-btn').disabled, false, 'project submit button must re-enable after save');

    // Whitespace subcontractor name
    getEl('ws-sub-name').value = '   ';
    await getEl('ws-sub-create-form').dispatch('submit');
    assert.equal(createSubCalls, 0);
    assert.equal(getEl('ws-msg').textContent, 'Enter a subcontractor name.');
  });
});

await test('4. saveReportMeta honors explicit empty summaryId and creating a new project clears selectedSubId and lastSavedSummaryId', async () => {
  await withWorkspaceDom(async ({ getEl }) => {
    const savedReportPayloads = [];
    const base = makeInMemoryClient();
    const client = {
      ...base,
      saveReportMetadata: async payload => {
        savedReportPayloads.push(payload);
        return base.saveReportMetadata(payload);
      }
    };
    const ws = createWorkspaceController({
      initFirebaseFn: () => new Promise(() => {}),
      createDemoClientFn: () => client
    });
    ws.start();
    await getEl('enter-demo-btn').dispatch('click');
    await new Promise(r => setTimeout(r, 20));

    getEl('ws-project-name').value = 'Project One';
    await getEl('ws-project-create-form').dispatch('submit');
    await new Promise(r => setTimeout(r, 20));

    getEl('ws-sub-name').value = 'Sub One';
    await getEl('ws-sub-create-form').dispatch('submit');
    await new Promise(r => setTimeout(r, 20));

    const savedSum = await ws.saveSummary({
      result: { verdict: 'not_compliant', requirements: {}, findings: [] },
      job: { state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' },
      pageCount: 1, pagesProcessed: 1, truncated: false, ocrUsed: false, ocrConfidence: null
    });
    assert.equal(savedSum.id, 'sum_1');
    assert.equal(ws.getContext().lastSavedSummaryId, 'sum_1');

    // Explicit empty summaryId (e.g. unsaved second PDF report) must NOT inherit sum_1.
    await ws.saveReportMeta({
      filename: 'cert2.pdf', reportSizeBytes: 1234, pageCount: 1, ocrUsed: false, verdict: 'needs_review', summaryId: ''
    });
    assert.equal(savedReportPayloads[0].summaryId, '', 'explicit empty summaryId must not inherit lastSavedSummaryId');

    // Omitted summaryId still uses lastSavedSummaryId.
    await ws.saveReportMeta({
      filename: 'cert1.pdf', reportSizeBytes: 1234, pageCount: 1, ocrUsed: false, verdict: 'not_compliant'
    });
    assert.equal(savedReportPayloads[1].summaryId, 'sum_1', 'omitted summaryId should fall back to lastSavedSummaryId');

    // Creating a second project must reset selectedSubId and lastSavedSummaryId.
    getEl('ws-project-name').value = 'Project Two';
    await getEl('ws-project-create-form').dispatch('submit');
    await new Promise(r => setTimeout(r, 20));
    assert.equal(ws.getContext().subId, '', 'creating a new project must reset selectedSubId');
    assert.equal(ws.getContext().lastSavedSummaryId, '', 'creating a new project must reset lastSavedSummaryId');
  });
});

await test('5. History count summary and empty-state guidance update dynamically per active project and subcontractor', async () => {
  await withWorkspaceDom(async ({ getEl }) => {
    const client = makeInMemoryClient();
    const ws = createWorkspaceController({
      initFirebaseFn: () => new Promise(() => {}),
      createDemoClientFn: () => client
    });
    ws.start();
    await getEl('enter-demo-btn').dispatch('click');
    await new Promise(r => setTimeout(r, 20));

    assert.equal(getEl('ws-history-summary').textContent, 'Analysis history (0) & report metadata (0)');
    assert.match(getEl('ws-summaries-list').innerHTML, /Create or select a project and subcontractor above/);
    assert.match(getEl('ws-reports-list').innerHTML, /Create or select a project and subcontractor above/);

    getEl('ws-project-name').value = 'Harbor Annex';
    await getEl('ws-project-create-form').dispatch('submit');
    await new Promise(r => setTimeout(r, 20));

    getEl('ws-sub-name').value = 'Delta Glass';
    await getEl('ws-sub-create-form').dispatch('submit');
    await new Promise(r => setTimeout(r, 20));

    assert.match(getEl('ws-summaries-list').innerHTML, /No saved analysis summaries for this project and subcontractor yet/);
    assert.equal(getEl('ws-history-summary').textContent, 'Analysis history (0) & report metadata (0)');

    await ws.saveSummary({
      result: { verdict: 'needs_review', requirements: {}, findings: [] },
      job: { state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' },
      pageCount: 1, pagesProcessed: 1, truncated: false, ocrUsed: false, ocrConfidence: null
    });
    await ws.saveReportMeta({
      filename: 'delta.pdf', reportSizeBytes: 2048, pageCount: 1, ocrUsed: false, verdict: 'needs_review', summaryId: ''
    });
    assert.equal(getEl('ws-history-summary').textContent, 'Analysis history (1) & report metadata (1)');

    // Create a second empty project: counts must drop to (0) / (0).
    getEl('ws-project-name').value = 'Empty Project';
    await getEl('ws-project-create-form').dispatch('submit');
    await new Promise(r => setTimeout(r, 20));
    assert.equal(getEl('ws-history-summary').textContent, 'Analysis history (0) & report metadata (0)');
  });
});

await test('6. No forbidden cloud-storage SDKs, fake upload endpoints, or billing triggers in UI', async () => {
  for (const rel of ['../index.html', '../js/ui/app.js', '../js/ui/workspace.js']) {
    const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /@aws-sdk|cloudflare\.r2|r2\.cloudflarestorage|firebase\/storage|getStorage\(|stripe\.com/i, `${rel} must not include paid/cloud-storage SDKs or billing`);
    assert.doesNotMatch(src, /uploadPdfToCloud|\/api\/upload|presignedUrl/i, `${rel} must not advertise fake cloud PDF upload endpoints`);
  }
});

console.log(`M12 workflow tests complete: ${passed} passed`);
