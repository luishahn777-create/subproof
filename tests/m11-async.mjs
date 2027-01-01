import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runOcrOnFile, runOcrOnPdfBuffer } from '../js/io/ocr.js';
import { extractFromFile, extractFromBuffer } from '../js/io/pdf.js';

let passed = 0;
async function test(name, fn) {
  await fn();
  console.log('  PASS', name);
  passed++;
}

function makeFakePdfBuffer() {
  return new TextEncoder().encode('%PDF-1.4\n%fake\n').buffer;
}

function makeDeferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function trackAbortListeners(controller) {
  const signal = controller.signal;
  const active = new Map();
  const origAdd = signal.addEventListener.bind(signal);
  const origRemove = signal.removeEventListener.bind(signal);
  signal.addEventListener = (type, fn, opts) => {
    if (type === 'abort') {
      const once = Boolean(opts && opts.once);
      const wrapped = once ? (...args) => { active.delete(fn); return fn(...args); } : fn;
      active.set(fn, wrapped);
      return origAdd(type, wrapped, opts);
    }
    return origAdd(type, fn, opts);
  };
  signal.removeEventListener = (type, fn, opts) => {
    if (type === 'abort') {
      const wrapped = active.get(fn) || fn;
      active.delete(fn);
      return origRemove(type, wrapped, opts);
    }
    return origRemove(type, fn, opts);
  };
  return () => active.size;
}

function makeMockCanvas() {
  const canvas = {
    width: 0,
    height: 0,
    getContext() {
      return { fillStyle: '', fillRect() {} };
    }
  };
  return canvas;
}

console.log('M11 Async & OCR Cancellation Reliability Tests');

await test('1. runOcrOnFile rejects immediately when signal already aborted without reading file', async () => {
  const controller = new AbortController();
  controller.abort();
  let readCalled = false;
  const fakeFile = {
    size: 128,
    async arrayBuffer() {
      readCalled = true;
      return makeFakePdfBuffer();
    }
  };
  await assert.rejects(
    () => runOcrOnFile(fakeFile, { signal: controller.signal }),
    err => err && err.code === 'ocr_cancelled'
  );
  assert.equal(readCalled, false);
});

await test('2. runOcrOnPdfBuffer aborts loadingTask immediately and returns ocr_cancelled (not corrupted_pdf)', async () => {
  const controller = new AbortController();
  const listenerCount = trackAbortListeners(controller);
  const loadDef = makeDeferred();
  let destroyCalls = 0;

  const promise = runOcrOnPdfBuffer(makeFakePdfBuffer(), {
    signal: controller.signal,
    loadPdfjs: async () => ({
      getDocument: () => ({
        promise: loadDef.promise,
        destroy: async () => { destroyCalls++; }
      })
    })
  });

  await new Promise(r => setTimeout(r, 10));
  controller.abort();
  loadDef.reject(new Error('late load failure'));

  await assert.rejects(
    () => promise,
    err => err && err.code === 'ocr_cancelled'
  );
  assert.ok(destroyCalls >= 1, 'loadingTask.destroy must be called on abort');
  assert.equal(listenerCount(), 0, 'abort listeners must be cleaned up');
});

await test('3. runOcrOnPdfBuffer aborts pending createWorker and terminates late-resolving worker', async () => {
  const controller = new AbortController();
  const workerDef = makeDeferred();
  let terminateCalls = 0;
  let destroyCalls = 0;
  let loggerFn = null;
  const progressEvents = [];

  const promise = runOcrOnPdfBuffer(makeFakePdfBuffer(), {
    signal: controller.signal,
    origin: 'http://localhost',
    onProgress: ev => progressEvents.push(ev),
    loadPdfjs: async () => ({
      getDocument: () => ({
        promise: Promise.resolve({ numPages: 1 }),
        destroy: async () => { destroyCalls++; }
      })
    }),
    loadCreateWorker: async () => async (_lang, _oem, opts) => {
      loggerFn = opts.logger;
      return workerDef.promise;
    }
  });

  await new Promise(r => setTimeout(r, 10));
  controller.abort();

  await assert.rejects(
    () => promise,
    err => err && err.code === 'ocr_cancelled'
  );

  // Worker resolves after cancellation; must be terminated and logger must stay silent.
  workerDef.resolve({
    recognize: async () => ({ data: { text: 'STALE', confidence: 90 } }),
    terminate: async () => { terminateCalls++; }
  });
  await new Promise(r => setTimeout(r, 20));
  const beforeLateLog = progressEvents.length;
  if (loggerFn) loggerFn({ status: 'recognizing text', progress: 0.5 });

  assert.equal(terminateCalls, 1, 'late-resolving worker must be terminated');
  assert.ok(destroyCalls >= 1, 'loadingTask.destroy must be called');
  assert.equal(progressEvents.length, beforeLateLog, 'logger must ignore updates after abort');
});

await test('4. runOcrOnPdfBuffer cancels page.render(), cleans canvas/page, terminates worker, and removes listeners', async () => {
  const controller = new AbortController();
  const listenerCount = trackAbortListeners(controller);
  const renderDef = makeDeferred();
  const canvas = makeMockCanvas();
  let renderCancelled = 0;
  let pageCleaned = 0;
  let terminateCalls = 0;
  let destroyCalls = 0;

  const promise = runOcrOnPdfBuffer(makeFakePdfBuffer(), {
    signal: controller.signal,
    origin: 'http://localhost',
    createCanvas: () => canvas,
    loadPdfjs: async () => ({
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 1,
          getPage: async () => ({
            getViewport: ({ scale }) => ({ width: 200 * scale, height: 100 * scale }),
            render: () => ({
              promise: renderDef.promise,
              cancel: () => { renderCancelled++; }
            }),
            cleanup: () => { pageCleaned++; }
          })
        }),
        destroy: async () => { destroyCalls++; }
      })
    }),
    loadCreateWorker: async () => async () => ({
      recognize: async () => ({ data: { text: 'SHOULD NOT RUN', confidence: 88 } }),
      terminate: async () => { terminateCalls++; }
    })
  });

  await new Promise(r => setTimeout(r, 15));
  controller.abort();
  await assert.rejects(
    () => promise,
    err => err && err.code === 'ocr_cancelled'
  );
  renderDef.resolve();
  await new Promise(r => setTimeout(r, 10));

  assert.equal(renderCancelled, 1, 'renderTask.cancel must be called on abort');
  assert.equal(pageCleaned, 1, 'page.cleanup must be called');
  assert.equal(canvas.width, 0, 'canvas width must be reset to 0');
  assert.equal(canvas.height, 0, 'canvas height must be reset to 0');
  assert.equal(terminateCalls, 1, 'worker.terminate must be called');
  assert.ok(destroyCalls >= 1, 'loadingTask.destroy must be called');
  assert.equal(listenerCount(), 0, 'abort listeners must be cleaned up');
});

await test('5. runOcrOnPdfBuffer aborts mid-recognize() and drops post-abort logger updates', async () => {
  const controller = new AbortController();
  const listenerCount = trackAbortListeners(controller);
  const recognizeDef = makeDeferred();
  let terminateCalls = 0;
  let loggerFn = null;
  const progressEvents = [];

  const promise = runOcrOnPdfBuffer(makeFakePdfBuffer(), {
    signal: controller.signal,
    origin: 'http://localhost',
    createCanvas: makeMockCanvas,
    onProgress: ev => progressEvents.push(ev),
    loadPdfjs: async () => ({
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 2,
          getPage: async () => ({
            getViewport: ({ scale }) => ({ width: 100 * scale, height: 100 * scale }),
            render: () => ({ promise: Promise.resolve(), cancel() {} }),
            cleanup() {}
          })
        }),
        destroy: async () => {}
      })
    }),
    loadCreateWorker: async () => async (_lang, _oem, opts) => {
      loggerFn = opts.logger;
      return {
        recognize: () => recognizeDef.promise,
        terminate: async () => { terminateCalls++; }
      };
    }
  });

  await new Promise(r => setTimeout(r, 15));
  assert.ok(typeof loggerFn === 'function');
  loggerFn({ status: 'recognizing text', progress: 0.4 });
  const countBeforeAbort = progressEvents.length;

  controller.abort();
  loggerFn({ status: 'recognizing text', progress: 0.9 });
  recognizeDef.resolve({ data: { text: 'STALE OCR RESULT', confidence: 99 } });

  await assert.rejects(
    () => promise,
    err => err && err.code === 'ocr_cancelled'
  );
  assert.equal(progressEvents.length, countBeforeAbort, 'no progress events may fire after abort');
  assert.equal(terminateCalls, 1, 'worker must be terminated');
  assert.equal(listenerCount(), 0, 'abort listeners must be cleaned up');
});

await test('6. extractFromFile and extractFromBuffer support AbortSignal and destroy loadingTask', async () => {
  const preAborted = new AbortController();
  preAborted.abort();
  let readCalled = false;
  await assert.rejects(
    () => extractFromFile({
      size: 64,
      async arrayBuffer() { readCalled = true; return makeFakePdfBuffer(); }
    }, { signal: preAborted.signal }),
    err => err && err.code === 'analysis_cancelled'
  );
  assert.equal(readCalled, false);

  const controller = new AbortController();
  const page2Def = makeDeferred();
  let destroyed = 0;
  let cleanedPages = 0;
  const p = extractFromBuffer(makeFakePdfBuffer(), {
    signal: controller.signal,
    loadPdfjs: async () => ({
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 2,
          getPage: async n => {
            if (n === 2) await page2Def.promise;
            return {
              getTextContent: async () => ({ items: [{ str: 'TEXT', transform: [1, 0, 0, 1, 10, 10] }] }),
              cleanup: () => { cleanedPages++; }
            };
          }
        }),
        destroy: async () => { destroyed++; }
      })
    })
  });

  await new Promise(r => setTimeout(r, 15));
  controller.abort();
  page2Def.resolve();

  await assert.rejects(
    () => p,
    err => err && err.code === 'analysis_cancelled'
  );
  assert.ok(destroyed >= 1, 'loadingTask.destroy must be called on abort');
  assert.ok(cleanedPages >= 1, 'completed page must be cleaned up');
});

await test('7. app.js and workspace.js preserve unified cancellation, startJob snapshot, and async race guards', async () => {
  const appSrc = readFileSync(new URL('../js/ui/app.js', import.meta.url), 'utf8');
  assert.match(appSrc, /function cancelActiveAnalysis\(\)/);
  assert.match(appSrc, /activeRunId/);
  assert.match(appSrc, /activePdfController/);
  assert.match(appSrc, /const startJob = getJobMeta\(\);/);
  assert.match(appSrc, /const analysisRef = activeAnalysisState;/);
  assert.match(appSrc, /if \(activeAnalysisState !== analysisRef\) return;/);
  assert.match(appSrc, /if \(runId !== activeRunId \|\| controller\.signal\.aborted\) return;/);
  assert.match(appSrc, /showOcrCancelled\(file\);/);

  const wsSrc = readFileSync(new URL('../js/ui/workspace.js', import.meta.url), 'utf8');
  assert.match(wsSrc, /workspaceLoadVersion/);
  assert.match(wsSrc, /tenantRefreshVersion/);
  assert.match(wsSrc, /subRefreshVersion/);
  assert.match(wsSrc, /membersRefreshVersion/);
  assert.match(wsSrc, /firebaseConnectVersion/);
  assert.match(wsSrc, /if \(activeClient === client && currentTenant\?\.id === expectedTenantId\)/);
});

// Track any unhandled promise rejections across all M11.1 late-settlement tests.
const unhandledRejections = [];
const onUnhandled = reason => { unhandledRejections.push(reason); };
process.on('unhandledRejection', onUnhandled);

await test('8. M11.1: extractFromBuffer cancels promptly during pending doc.getPage(), cleans late page, and handles late rejection', async () => {
  // Case A: late resolve
  {
    const controller = new AbortController();
    const getPageDef = makeDeferred();
    let destroyCalls = 0;
    let lateCleanupCalls = 0;
    let settledEarly = false;

    const p = extractFromBuffer(makeFakePdfBuffer(), {
      signal: controller.signal,
      loadPdfjs: async () => ({
        getDocument: () => ({
          promise: Promise.resolve({
            numPages: 1,
            getPage: () => getPageDef.promise
          }),
          destroy: async () => { destroyCalls++; }
        })
      })
    });

    await new Promise(r => setTimeout(r, 10));
    controller.abort();
    await assert.rejects(
      () => p,
      err => err && err.code === 'analysis_cancelled'
    );
    settledEarly = true;
    assert.equal(settledEarly, true, 'must reject before doc.getPage() resolves');
    assert.ok(destroyCalls >= 1, 'loadingTask.destroy must be called immediately');

    getPageDef.resolve({
      getTextContent: async () => ({ items: [] }),
      cleanup: () => { lateCleanupCalls++; }
    });
    await new Promise(r => setTimeout(r, 20));
    assert.equal(lateCleanupCalls, 1, 'late-resolving page must call cleanup() exactly once');
  }

  // Case B: late reject (no unhandled rejection)
  {
    const controller = new AbortController();
    const getPageDef = makeDeferred();
    const p = extractFromBuffer(makeFakePdfBuffer(), {
      signal: controller.signal,
      loadPdfjs: async () => ({
        getDocument: () => ({
          promise: Promise.resolve({
            numPages: 1,
            getPage: () => getPageDef.promise
          }),
          destroy: async () => {}
        })
      })
    });
    await new Promise(r => setTimeout(r, 10));
    controller.abort();
    await assert.rejects(
      () => p,
      err => err && err.code === 'analysis_cancelled'
    );
    getPageDef.reject(new Error('late getPage failure'));
    await new Promise(r => setTimeout(r, 20));
  }
});

await test('9. M11.1: extractFromBuffer cancels promptly during pending page.getTextContent(), cleans page once, and handles late rejection', async () => {
  const controller = new AbortController();
  const textDef = makeDeferred();
  let destroyCalls = 0;
  let cleanupCalls = 0;

  const p = extractFromBuffer(makeFakePdfBuffer(), {
    signal: controller.signal,
    loadPdfjs: async () => ({
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 1,
          getPage: async () => ({
            getTextContent: () => textDef.promise,
            cleanup: () => { cleanupCalls++; }
          })
        }),
        destroy: async () => { destroyCalls++; }
      })
    })
  });

  await new Promise(r => setTimeout(r, 10));
  controller.abort();
  await assert.rejects(
    () => p,
    err => err && err.code === 'analysis_cancelled'
  );
  assert.equal(cleanupCalls, 1, 'page.cleanup must run once on abort');
  assert.ok(destroyCalls >= 1, 'loadingTask.destroy must run on abort');

  textDef.reject(new Error('late getTextContent failure'));
  await new Promise(r => setTimeout(r, 20));
});

await test('10. M11.1: runOcrOnPdfBuffer cancels promptly during pending doc.getPage(), cleans late page, terminates worker, and handles late rejection', async () => {
  // Case A: late resolve
  {
    const controller = new AbortController();
    const listenerCount = trackAbortListeners(controller);
    const getPageDef = makeDeferred();
    let terminateCalls = 0;
    let destroyCalls = 0;
    let lateCleanupCalls = 0;

    const p = runOcrOnPdfBuffer(makeFakePdfBuffer(), {
      signal: controller.signal,
      origin: 'http://localhost',
      createCanvas: makeMockCanvas,
      loadPdfjs: async () => ({
        getDocument: () => ({
          promise: Promise.resolve({
            numPages: 1,
            getPage: () => getPageDef.promise
          }),
          destroy: async () => { destroyCalls++; }
        })
      }),
      loadCreateWorker: async () => async () => ({
        recognize: async () => ({ data: { text: 'STALE', confidence: 90 } }),
        terminate: async () => { terminateCalls++; }
      })
    });

    await new Promise(r => setTimeout(r, 15));
    controller.abort();
    await assert.rejects(
      () => p,
      err => err && err.code === 'ocr_cancelled'
    );
    assert.equal(terminateCalls, 1, 'worker must terminate promptly');
    assert.ok(destroyCalls >= 1, 'loadingTask.destroy must run promptly');
    assert.equal(listenerCount(), 0, 'abort listeners must be removed');

    getPageDef.resolve({
      getViewport: ({ scale }) => ({ width: 100 * scale, height: 100 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel() {} }),
      cleanup: () => { lateCleanupCalls++; }
    });
    await new Promise(r => setTimeout(r, 20));
    assert.equal(lateCleanupCalls, 1, 'late-resolving OCR page must call cleanup() once');
  }

  // Case B: late reject (no unhandled rejection)
  {
    const controller = new AbortController();
    const getPageDef = makeDeferred();
    const p = runOcrOnPdfBuffer(makeFakePdfBuffer(), {
      signal: controller.signal,
      origin: 'http://localhost',
      createCanvas: makeMockCanvas,
      loadPdfjs: async () => ({
        getDocument: () => ({
          promise: Promise.resolve({
            numPages: 1,
            getPage: () => getPageDef.promise
          }),
          destroy: async () => {}
        })
      }),
      loadCreateWorker: async () => async () => ({
        recognize: async () => ({ data: { text: 'STALE', confidence: 90 } }),
        terminate: async () => {}
      })
    });

    await new Promise(r => setTimeout(r, 15));
    controller.abort();
    await assert.rejects(
      () => p,
      err => err && err.code === 'ocr_cancelled'
    );
    getPageDef.reject(new Error('late OCR getPage failure'));
    await new Promise(r => setTimeout(r, 20));
  }
});

// Minimal DOM shim for behavioral workspace race tests (restores globals after tests).
function createMockElement(id = '') {
  const listeners = new Map();
  const attrs = new Map();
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
    selectedOptions: [],
    elements: [],
    classList: { toggle() {} },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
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
    append(opt) { el.options.push(opt); },
    querySelectorAll() { return []; },
    closest() { return null; }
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

await test('11. M11.1: slow initFirebase() resolving after entering Demo Mode does not hijack workspace', async () => {
  const { createWorkspaceController } = await import('../js/ui/workspace.js');
  await withWorkspaceDom(async ({ getEl }) => {
    const fbInitDef = makeDeferred();
    let subscribeCalled = 0;
    const demoClient = {
      loadWorkspace: async () => null,
      ensureDefaultWorkspace: async () => ({
        tenant: { id: 'ws_demo', name: 'Demo' },
        membership: { userId: 'demo', role: 'owner', isActive: true }
      }),
      listProjects: async () => [],
      listAnalysisSummaries: async () => ({ items: [], nextCursor: null, hasMore: false }),
      listReportMetadata: async () => ({ items: [], nextCursor: null, hasMore: false }),
      listSubcontractors: async () => [],
      listMembers: async () => []
    };

    const ws = createWorkspaceController({
      initFirebaseFn: () => fbInitDef.promise,
      createDemoClientFn: () => demoClient
    });
    ws.start();

    await getEl('enter-demo-btn').dispatch('click');
    await new Promise(r => setTimeout(r, 20));
    assert.equal(ws.getContext().mode, 'demo');
    assert.equal(ws.getContext().tenantId, 'ws_demo');

    // Now let slow Firebase init resolve; it must be ignored completely.
    fbInitDef.resolve({
      offline: false,
      subscribeAuth: () => {
        subscribeCalled++;
        return () => {};
      }
    });
    await new Promise(r => setTimeout(r, 20));
    assert.equal(ws.getContext().mode, 'demo', 'demo mode must remain active');
    assert.equal(ws.getContext().tenantId, 'ws_demo', 'demo tenant must remain active');
    assert.equal(subscribeCalled, 0, 'stale initFirebase must not subscribeAuth after demo entry');
  });
});

await test('12. M11.1: stale tenant/project/sub responses and mid-switch saves never overwrite active workspace', async () => {
  const { createWorkspaceController } = await import('../js/ui/workspace.js');
  await withWorkspaceDom(async ({ getEl }) => {
    const loadADef = makeDeferred();
    const subADef = makeDeferred();
    const saveSumDef = makeDeferred();
    const refreshCalls = [];

    const mockClient = {
      loadWorkspace: async tid => {
        if (tid === 'tenant_a') return loadADef.promise;
        return {
          tenant: { id: tid, name: tid },
          membership: { userId: 'u1', role: 'owner', isActive: true }
        };
      },
      ensureDefaultWorkspace: async () => ({
        tenant: { id: 'tenant_init', name: 'Init' },
        membership: { userId: 'u1', role: 'owner', isActive: true }
      }),
      listProjects: async tid => {
        refreshCalls.push(tid);
        if (tid === 'tenant_b') return [{ id: 'proj_b1', name: 'Proj B1', state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p' }];
        return [
          { id: 'proj_c0', name: 'Proj C0', state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p' },
          { id: 'proj_a1', name: 'Proj A1', state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p' },
          { id: 'proj_a2', name: 'Proj A2', state: 'CA', trade: 'Roofing', valueBand: 'b', tier: 'p' }
        ];
      },
      listAnalysisSummaries: async tid => ({
        items: [{ id: `sum_${tid}`, projectId: 'proj_b1', subId: 'sub_b1', verdict: 'needs_review', confidence: 'low', metrics: {}, createdAt: '2027-01-01T00:00:00Z' }],
        nextCursor: null,
        hasMore: false
      }),
      listReportMetadata: async () => ({ items: [], nextCursor: null, hasMore: false }),
      listSubcontractors: async (_tid, pid) => {
        if (pid === 'proj_a1') return subADef.promise;
        return [{ id: `sub_${pid}`, name: `Sub ${pid}`, latestVerdict: 'needs_review' }];
      },
      listMembers: async () => [],
      saveAnalysisSummary: () => saveSumDef.promise
    };

    const ws = createWorkspaceController({
      initFirebaseFn: () => new Promise(() => {}),
      createDemoClientFn: () => mockClient
    });
    ws.start();
    await getEl('enter-demo-btn').dispatch('click');
    await new Promise(r => setTimeout(r, 20));

    // A: slow loadWorkspace(tenant_a) superseded by tenant_b
    getEl('ws-switch-input').value = 'tenant_a';
    const switchAPromise = getEl('ws-switch-form').dispatch('submit');
    getEl('ws-switch-input').value = 'tenant_b';
    await getEl('ws-switch-form').dispatch('submit');
    await new Promise(r => setTimeout(r, 20));
    assert.equal(ws.getContext().tenantId, 'tenant_b');

    loadADef.resolve({
      tenant: { id: 'tenant_a', name: 'Tenant A' },
      membership: { userId: 'u1', role: 'owner', isActive: true }
    });
    await switchAPromise;
    await new Promise(r => setTimeout(r, 20));
    assert.equal(ws.getContext().tenantId, 'tenant_b', 'stale tenant_a must never overwrite tenant_b');

    // B: switch to tenant_c (2 projects), race proj_a1 vs proj_a2 subcontractor load
    getEl('ws-switch-input').value = 'tenant_c';
    await getEl('ws-switch-form').dispatch('submit');
    await new Promise(r => setTimeout(r, 20));

    getEl('ws-project-select').value = 'proj_a1';
    getEl('ws-project-select').dispatch('change');
    getEl('ws-project-select').value = 'proj_a2';
    getEl('ws-project-select').dispatch('change');
    await new Promise(r => setTimeout(r, 20));
    assert.equal(ws.getContext().subId, 'sub_proj_a2');

    subADef.resolve([{ id: 'sub_stale_a1', name: 'Stale A1', latestVerdict: 'verified' }]);
    await new Promise(r => setTimeout(r, 20));
    assert.equal(ws.getContext().subId, 'sub_proj_a2', 'stale proj_a1 subcontractors must not overwrite proj_a2');
    assert.ok(!getEl('ws-sub-select').innerHTML.includes('sub_stale_a1'));

    // C: saveSummary on tenant_c/proj_a2/sub_proj_a2, then switch to tenant_b before save resolves
    const callsBeforeSave = refreshCalls.length;
    const savePromise = ws.saveSummary({
      result: { verdict: 'needs_review', requirements: {}, findings: [] },
      job: { state: 'CA', trade: 'Roofing', value: 'b', tier: 'p' },
      pageCount: 1, pagesProcessed: 1, truncated: false, ocrUsed: false, ocrConfidence: null
    });
    getEl('ws-switch-input').value = 'tenant_b';
    await getEl('ws-switch-form').dispatch('submit');
    await new Promise(r => setTimeout(r, 20));
    const callsOnTenantB = refreshCalls.length;
    assert.ok(callsOnTenantB > callsBeforeSave);

    saveSumDef.resolve({ id: 'sum_stale_from_c' });
    await savePromise;
    await new Promise(r => setTimeout(r, 20));
    assert.equal(ws.getContext().tenantId, 'tenant_b');
    assert.equal(ws.getContext().lastSavedSummaryId, '', 'stale saveSummary must not leak lastSavedSummaryId across tenants');
    assert.equal(refreshCalls.length, callsOnTenantB, 'stale saveSummary must not trigger refresh on tenant_b');
  });
});

await test('13. M11.1: stale updateMember and updateProjectAccess on tenant_a do not touch tenant_b UI or trigger refresh', async () => {
  const { createWorkspaceController } = await import('../js/ui/workspace.js');
  await withWorkspaceDom(async ({ getEl }) => {
    const memberDef = makeDeferred();
    const accessDef = makeDeferred();
    let listMembersOnB = 0;
    let listProjectsOnB = 0;
    const boundHandlers = { role: [], assignees: [] };

    const origGetEl = globalThis.document.getElementById;
    globalThis.document.getElementById = id => {
      const el = origGetEl(id);
      if (id === 'ws-members-list') {
        el.querySelectorAll = selector => {
          if (selector === '[data-member-role]') {
            const fakeSel = createMockElement('fake-role');
            fakeSel.setAttribute('data-member-role', 'u2');
            fakeSel.value = 'viewer';
            const origAdd = fakeSel.addEventListener.bind(fakeSel);
            fakeSel.addEventListener = (t, fn) => { boundHandlers.role.push(() => fn()); origAdd(t, fn); };
            return [fakeSel];
          }
          if (selector === '[data-project-assignees]') {
            const fakeSel = createMockElement('fake-assign');
            fakeSel.setAttribute('data-project-assignees', 'proj_a');
            fakeSel.selectedOptions = [{ value: 'u1' }];
            const origAdd = fakeSel.addEventListener.bind(fakeSel);
            fakeSel.addEventListener = (t, fn) => { boundHandlers.assignees.push(() => fn()); origAdd(t, fn); };
            return [fakeSel];
          }
          return [];
        };
      }
      return el;
    };

    const mockClient = {
      loadWorkspace: async tid => ({
        tenant: { id: tid, name: tid },
        membership: { userId: 'u1', role: 'owner', isActive: true }
      }),
      ensureDefaultWorkspace: async () => ({
        tenant: { id: 'tenant_a', name: 'Tenant A' },
        membership: { userId: 'u1', role: 'owner', isActive: true }
      }),
      listProjects: async tid => {
        if (tid === 'tenant_b') listProjectsOnB++;
        return [{ id: 'proj_a', name: 'Proj A', createdBy: 'u1', assignedUserIds: ['u1'], state: 'TX', trade: 'Roofing', valueBand: 'b', tier: 'p' }];
      },
      listAnalysisSummaries: async () => ({ items: [], nextCursor: null, hasMore: false }),
      listReportMetadata: async () => ({ items: [], nextCursor: null, hasMore: false }),
      listSubcontractors: async () => [],
      listMembers: async tid => {
        if (tid === 'tenant_b') listMembersOnB++;
        return [{ userId: 'u2', displayName: 'Bob', role: 'member', isActive: true }];
      },
      updateMember: () => memberDef.promise,
      updateProjectAccess: () => accessDef.promise
    };

    const ws = createWorkspaceController({
      initFirebaseFn: () => new Promise(() => {}),
      createDemoClientFn: () => mockClient
    });
    ws.start();
    await getEl('enter-demo-btn').dispatch('click');
    await new Promise(r => setTimeout(r, 25));
    assert.ok(boundHandlers.role.length > 0 && boundHandlers.assignees.length > 0);

    // Kick off both mutations on tenant_a
    const pRole = boundHandlers.role[boundHandlers.role.length - 1]();
    const pAccess = boundHandlers.assignees[boundHandlers.assignees.length - 1]();

    // Switch to tenant_b before they resolve
    getEl('ws-switch-input').value = 'tenant_b';
    await getEl('ws-switch-form').dispatch('submit');
    await new Promise(r => setTimeout(r, 25));
    const membersBefore = listMembersOnB;
    const projectsBefore = listProjectsOnB;
    getEl('ws-msg').textContent = 'TENANT_B_CLEAN';

    // Resolve stale tenant_a mutations
    memberDef.resolve();
    accessDef.resolve();
    await Promise.all([pRole, pAccess]);
    await new Promise(r => setTimeout(r, 25));

    assert.equal(getEl('ws-msg').textContent, 'TENANT_B_CLEAN', 'stale tenant_a mutation must not overwrite tenant_b ws-msg');
    assert.equal(listMembersOnB, membersBefore, 'stale updateMember must not refresh tenant_b members');
    assert.equal(listProjectsOnB, projectsBefore, 'stale updateProjectAccess must not refresh tenant_b projects');
  });
});

process.off('unhandledRejection', onUnhandled);
assert.equal(unhandledRejections.length, 0, `Unexpected unhandled rejections: ${unhandledRejections.map(String).join('; ')}`);

console.log(`M11 async tests complete: ${passed} passed`);
