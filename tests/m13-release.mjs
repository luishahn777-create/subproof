import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleFirestoreError } from '../js/cloud/firebase-client.js';
import { createWorkspaceController } from '../js/ui/workspace.js';

let passed = 0;
async function test(name, fn) {
  await fn();
  console.log('  PASS', name);
  passed++;
}

function createMockElement(id = '') {
  const listeners = new Map();
  const attrs = new Map();
  let focused = false;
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
    get focused() { return focused; },
    focus() { focused = true; },
    blur() { focused = false; },
    classList: { toggle() {} },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    querySelector() { return null; },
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

console.log('M13 Release Candidate Acceptance Regression Tests');

await test('1. handleFirestoreError never leaks email, UID, providerData, or internal path to UI or console', async () => {
  const fakeAuth = {
    currentUser: {
      uid: 'uid_secret_12345',
      email: 'owner.private@example.com',
      emailVerified: true,
      isAnonymous: false,
      tenantId: 't_secret',
      providerData: [{ providerId: 'password', email: 'owner.private@example.com' }]
    }
  };
  const logged = [];
  const origConsoleError = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  try {
    const cases = [
      ['permission-denied', /Permission denied/],
      ['unauthenticated', /sign in again/i],
      ['failed-precondition', /index/i],
      ['unavailable', /temporarily unavailable/i],
      ['deadline-exceeded', /timed out/i],
      ['resource-exhausted', /quota/i],
      ['not-found', /not found/i],
      ['internal-custom', /Could not complete the cloud workspace request/]
    ];
    for (const [code, expectedRe] of cases) {
      let caught = null;
      try {
        handleFirestoreError(fakeAuth, { code, message: 'Raw backend secret details' }, 'list', 'tenants/secret_tenant/users/uid_secret_12345');
      } catch (err) {
        caught = err;
      }
      assert.ok(caught instanceof Error, `must throw Error for ${code}`);
      assert.match(caught.message, expectedRe);
      assert.equal(caught.code, code);
      assert.doesNotMatch(caught.message, /owner\.private@example\.com|uid_secret_12345|secret_tenant|providerData|Raw backend secret/);
    }
    const combinedLogs = logged.join('\n');
    assert.doesNotMatch(combinedLogs, /owner\.private@example\.com|uid_secret_12345|secret_tenant|providerData|Raw backend secret/);
  } finally {
    console.error = origConsoleError;
  }
});

await test('2. Auth tablist supports ArrowRight, ArrowLeft, Home, and End keyboard navigation', async () => {
  const elements = new Map();
  const getEl = id => {
    if (!elements.has(id)) elements.set(id, createMockElement(id));
    return elements.get(id);
  };
  const prevDocument = globalThis.document;
  const prevWindow = globalThis.window;
  const prevLocalStorage = globalThis.localStorage;
  globalThis.document = { getElementById: getEl, createElement: () => createMockElement() };
  globalThis.window = { location: { hash: '#/login', replace(h) { this.hash = h; } }, addEventListener() {} };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

  try {
    const ws = createWorkspaceController({
      initFirebaseFn: () => new Promise(() => {})
    });
    ws.start();

    await getEl('tab-login').dispatch('keydown', { key: 'ArrowRight' });
    assert.equal(getEl('tab-signup').getAttribute('aria-selected'), 'true');
    assert.equal(getEl('tab-signup').getAttribute('tabindex'), '0');
    assert.equal(getEl('tab-signup').focused, true);
    assert.equal(getEl('form-signup').hidden, false);
    assert.equal(getEl('form-login').hidden, true);

    await getEl('tab-signup').dispatch('keydown', { key: 'End' });
    assert.equal(getEl('tab-reset').getAttribute('aria-selected'), 'true');
    assert.equal(getEl('tab-reset').focused, true);
    assert.equal(getEl('form-reset').hidden, false);

    await getEl('tab-reset').dispatch('keydown', { key: 'ArrowRight' });
    assert.equal(getEl('tab-login').getAttribute('aria-selected'), 'true');
    assert.equal(getEl('form-login').hidden, false);

    await getEl('tab-login').dispatch('keydown', { key: 'ArrowLeft' });
    assert.equal(getEl('tab-reset').getAttribute('aria-selected'), 'true');

    await getEl('tab-reset').dispatch('keydown', { key: 'Home' });
    assert.equal(getEl('tab-login').getAttribute('aria-selected'), 'true');
  } finally {
    globalThis.document = prevDocument;
    globalThis.window = prevWindow;
    globalThis.localStorage = prevLocalStorage;
  }
});

await test('3. Mobile CSS prevents inline select overflow and previously unlabeled controls have aria-label', async () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.ws-inline-sel\{[^}]*max-width:100%[^}]*\}/);
  assert.match(css, /\.ws-inline-sel\{[^}]*min-width:0[^}]*\}/);

  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const requiredIds = [
    'ws-project-name',
    'ws-sub-name',
    'ws-switch-input',
    'ws-member-uid',
    'ws-member-email',
    'ws-member-name',
    'ws-member-role',
    'file'
  ];
  for (const id of requiredIds) {
    const re = new RegExp(`id="${id}"[^>]*aria-label="[^"]+"`);
    assert.match(html, re, `#${id} must have an explicit aria-label`);
  }
});

console.log(`M13 release tests complete: ${passed} passed`);
