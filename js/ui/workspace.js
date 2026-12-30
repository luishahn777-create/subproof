// M3 Auth Gate & Tenant Workspace Controller.
// Manages onAuthStateChanged, login/signup/password-reset UI, protected-dashboard redirect,
// clearly labeled Local Demo Mode fallback, and minimal summary/report-metadata persistence.
// Original PDFs, OCR text, and extracted full document contents NEVER leave the browser.

import {
  createInitialAuthState,
  isDashboardAllowed,
  reduceAuthState,
  resolveProtectedRoute
} from '../cloud/auth-state.js';
import { createDemoClient } from '../cloud/demo-store.js';
import { formatAuthError, initFirebase } from '../cloud/firebase-client.js';
import { deriveDefaultTenantId, isValidId } from '../cloud/schema.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function fmtDate(val) {
  if (!val) return '—';
  try {
    if (typeof val.toDate === 'function') return val.toDate().toISOString().replace('T', ' ').slice(0, 16) + 'Z';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toISOString().replace('T', ' ').slice(0, 16) + 'Z';
  } catch {
    return '—';
  }
}

function tsMs(val) {
  if (!val) return 0;
  try {
    if (typeof val.toMillis === 'function') return val.toMillis();
    if (typeof val.toDate === 'function') return val.toDate().getTime();
    const ms = Date.parse(String(val));
    return Number.isFinite(ms) ? ms : 0;
  } catch {
    return 0;
  }
}

export function getProjectJobSettings(project) {
  if (!project) return null;
  return {
    state: project.state || 'TX',
    trade: project.trade || 'Roofing',
    value: project.valueBand || 'b',
    tier: project.tier || 'p'
  };
}

export function createWorkspaceController({ getJobMeta } = {}) {
  let authState = createInitialAuthState();
  let fbClient = null;
  let activeClient = null;
  let unsubAuth = null;

  let currentTenant = null;
  let currentMembership = null;
  let projects = [];
  let subcontractors = [];
  let members = [];
  let summaries = [];
  let reportMetas = [];
  let selectedProjectId = '';
  let selectedSubId = '';
  let lastSavedSummaryId = '';
  let firebaseUnavailableReason = '';

  const listeners = new Set();
  function emit() {
    for (const cb of listeners) cb(getContext());
  }

  function getContext() {
    const canWrite = Boolean(
      currentMembership &&
      currentMembership.isActive &&
      (currentMembership.role === 'owner' || currentMembership.role === 'member') &&
      (authState.mode === 'demo' || authState.user?.emailVerified)
    );
    return {
      authenticated: isDashboardAllowed(authState),
      mode: authState.mode,
      tenantId: currentTenant?.id || '',
      projectId: selectedProjectId,
      subId: selectedSubId,
      role: currentMembership?.role || '',
      canWrite,
      lastSavedSummaryId
    };
  }

  function setStatus(id, msg, isError = false) {
    const el = $(id);
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
    el.className = isError ? 'ws-msg ws-err' : 'ws-msg';
  }

  function applyRouting() {
    const decision = resolveProtectedRoute(authState, window.location.hash);
    if (decision.redirect) {
      window.location.replace(decision.hash);
    }

    const loadingEl = $('auth-loading');
    const authEl = $('auth-view');
    const dashEl = $('dashboard-view');

    if (decision.view === 'loading') {
      if (loadingEl) loadingEl.hidden = false;
      if (authEl) authEl.hidden = true;
      if (dashEl) dashEl.hidden = true;
      return;
    }

    if (loadingEl) loadingEl.hidden = true;

    if (decision.view === 'auth') {
      if (authEl) authEl.hidden = false;
      if (dashEl) dashEl.hidden = true;
      const tabFromHash = decision.hash === '#/signup' ? 'signup' : decision.hash === '#/reset' ? 'reset' : 'login';
      setAuthTab(tabFromHash, false);
      renderAuthFallbackNote();
    } else {
      if (authEl) authEl.hidden = true;
      if (dashEl) dashEl.hidden = false;
      renderDashboardHeader();
      renderWorkspacePanels();
    }
    emit();
  }

  function setAuthTab(tab, updateHash = true) {
    for (const name of ['login', 'signup', 'reset']) {
      const btn = $(`tab-${name}`);
      const panel = $(`form-${name}`);
      if (btn) btn.classList.toggle('active', name === tab);
      if (panel) panel.hidden = name !== tab;
    }
    if (updateHash) {
      const target = `#/${tab}`;
      if (window.location.hash !== target) window.location.hash = target;
    }
    setStatus('auth-msg', '');
  }

  function renderAuthFallbackNote() {
    const note = $('demo-fallback-box');
    const reasonEl = $('demo-fallback-reason');
    if (!note || !reasonEl) return;
    if (firebaseUnavailableReason) {
      reasonEl.textContent = firebaseUnavailableReason;
      note.hidden = false;
    } else {
      reasonEl.textContent = 'Use Local Demo Mode only if you want to explore without signing in to Firebase.';
      note.hidden = false;
    }
  }

  function renderDashboardHeader() {
    const userEl = $('ws-user-email');
    const roleEl = $('ws-user-role');
    const demoBanner = $('demo-banner');
    const demoReason = $('demo-banner-reason');
    const verifyBanner = $('verify-banner');
    const tidEl = $('ws-tenant-id');

    if (userEl) userEl.textContent = authState.user?.email || '';
    if (roleEl) roleEl.textContent = currentMembership?.role ? currentMembership.role.toUpperCase() : '—';
    if (tidEl) tidEl.textContent = currentTenant?.id || '—';

    if (demoBanner) {
      demoBanner.hidden = authState.mode !== 'demo';
      if (demoReason && authState.demoReason) demoReason.textContent = authState.demoReason;
    }
    if (verifyBanner) {
      verifyBanner.hidden = !(authState.mode === 'firebase' && authState.needsEmailVerification);
    }
  }

  function renderWorkspacePanels() {
    const projSel = $('ws-project-select');
    const subSel = $('ws-sub-select');
    const subFormCard = $('ws-sub-create-form');
    const memberCard = $('ws-members-panel');
    const summaryList = $('ws-summaries-list');
    const reportList = $('ws-reports-list');
    const role = currentMembership?.role || '';
    const isOwner = role === 'owner';
    const isEditor = (role === 'owner' || role === 'member') && (authState.mode === 'demo' || authState.user?.emailVerified);

    if (projSel) {
      projSel.innerHTML = projects.length
        ? projects.map(p => `<option value="${esc(p.id)}"${p.id === selectedProjectId ? ' selected' : ''}>${esc(p.name)} (${esc(p.state)} · ${esc(p.trade)})</option>`).join('')
        : '<option value="">No projects yet</option>';
      projSel.disabled = projects.length === 0;
    }

    if (subSel) {
      subSel.innerHTML = subcontractors.length
        ? subcontractors.map(s => `<option value="${esc(s.id)}"${s.id === selectedSubId ? ' selected' : ''}>${esc(s.name)} — ${esc(s.latestVerdict || 'none')}</option>`).join('')
        : '<option value="">No subcontractors yet</option>';
      subSel.disabled = !selectedProjectId || subcontractors.length === 0;
    }

    const projCreateBtn = $('ws-project-create-btn');
    if (projCreateBtn) projCreateBtn.disabled = !currentTenant || !isEditor;
    if (subFormCard) {
      const subBtn = $('ws-sub-create-btn');
      if (subBtn) subBtn.disabled = !selectedProjectId || !isEditor;
    }

    if (memberCard) {
      memberCard.hidden = !isOwner || !currentTenant;
      const listEl = $('ws-members-list');
      if (listEl && isOwner) {
        if (!members.length) {
          listEl.innerHTML = '<p class="hint">Only you are currently in this workspace.</p>';
        } else {
          listEl.innerHTML = members.map(m => {
            const isSelf = m.userId === authState.user?.uid;
            const roleControls = isSelf
              ? `<span class="ws-chip">${esc(m.role)} (you)</span>`
              : `<select class="ws-inline-sel" data-member-role="${esc(m.userId)}">
                   <option value="member"${m.role === 'member' ? ' selected' : ''}>member</option>
                   <option value="viewer"${m.role === 'viewer' ? ' selected' : ''}>viewer</option>
                 </select>
                 <button type="button" class="secondary ws-mini-btn" data-member-toggle="${esc(m.userId)}" data-next-active="${m.isActive ? 'false' : 'true'}">${m.isActive ? 'Deactivate' : 'Activate'}</button>`;
            return `<div class="ws-row">
              <div><strong>${esc(m.displayName || m.userId)}</strong><span class="ws-sub">${esc(m.email || m.userId)} · ${m.isActive ? 'active' : 'inactive'}</span></div>
              <div class="ws-row-actions">${roleControls}</div>
            </div>`;
          }).join('');

          listEl.querySelectorAll('[data-member-role]').forEach(sel => {
            sel.addEventListener('change', async () => {
              const targetUid = sel.getAttribute('data-member-role');
              try {
                await activeClient.updateMember(currentTenant.id, targetUid, { role: sel.value });
                await refreshMembers();
                setStatus('ws-msg', 'Member role updated.');
              } catch (err) {
                setStatus('ws-msg', err.message || 'Could not update role.', true);
                renderWorkspacePanels();
              }
            });
          });
          listEl.querySelectorAll('[data-member-toggle]').forEach(btn => {
            btn.addEventListener('click', async () => {
              const targetUid = btn.getAttribute('data-member-toggle');
              const nextActive = btn.getAttribute('data-next-active') === 'true';
              try {
                await activeClient.updateMember(currentTenant.id, targetUid, { isActive: nextActive });
                await refreshMembers();
                setStatus('ws-msg', `Member ${nextActive ? 'activated' : 'deactivated'}.`);
              } catch (err) {
                setStatus('ws-msg', err.message || 'Could not update member status.', true);
              }
            });
          });
        }
      }
    }

    if (summaryList) {
      const visibleSummaries = summaries
        .filter(s => !selectedProjectId || s.projectId === selectedProjectId)
        .filter(s => !selectedSubId || s.subId === selectedSubId)
        .slice(0, 20);
      if (!visibleSummaries.length) {
        summaryList.innerHTML = '<p class="hint">No saved analysis summaries for this project and subcontractor yet.</p>';
      } else {
        const endorsementLabels = {
          ai: 'Additional insured — GL',
          ai_umb: 'Additional insured — umbrella',
          wos: 'Waiver of subrogation',
          pnc: 'Primary and non-contributory',
          notice: 'Cancellation notice',
          wc: "Workers' compensation",
          co: 'Completed operations',
          ppa: 'Per-project aggregate'
        };
        const money = value => '

    if (reportList) {
      if (!reportMetas.length) {
        reportList.innerHTML = '<p class="hint">No exported report metadata recorded yet.</p>';
      } else {
        reportList.innerHTML = reportMetas.slice(0, 12).map(r =>
          `<div class="ws-row">
            <div>
              <strong>${esc(r.filename)}</strong>
              <span class="ws-sub">${Math.round((r.reportSizeBytes || 0) / 1024)} KB · ${esc(r.pageCount)} pg · ${esc(String(r.verdict || '').replace(/_/g, ' '))}${r.ocrUsed ? ' · OCR' : ''}</span>
            </div>
            <span class="ws-sub">${esc(fmtDate(r.generatedAt))}</span>
          </div>`
        ).join('');
      }
    }
  }

  async function refreshMembers() {
    if (!activeClient || !currentTenant || currentMembership?.role !== 'owner') {
      members = [];
      return;
    }
    try {
      members = await activeClient.listMembers(currentTenant.id);
    } catch {
      members = [];
    }
    renderWorkspacePanels();
  }

  function applyProjectContractProfile(profile) {
    const enabled = Boolean(profile?.enabled);
    const toggle = $('contract-profile-enabled');
    if (toggle) toggle.checked = enabled;
    const fields = $('contract-profile-fields');
    if (fields) fields.open = enabled;
    $('contract-source').value = enabled ? (profile.source || '') : '';
    $('contract-effective-date').value = enabled ? (profile.effectiveDate || '') : '';
    $('contract-gl-each').value = enabled ? String(profile.limits?.glEach ?? '') : '';
    $('contract-gl-aggregate').value = enabled ? String(profile.limits?.glAgg ?? '') : '';
    $('contract-umbrella').value = enabled ? String(profile.limits?.umb ?? 0) : '0';
    for (const id of ['ai', 'ai_umb', 'wos', 'pnc', 'notice', 'wc', 'co', 'ppa']) {
      const checkbox = $('contract-' + id);
      if (checkbox) checkbox.checked = enabled && Array.isArray(profile.endorsements) && profile.endorsements.includes(id);
    }
  }

  function applySelectedProjectContractProfile() {
    const project = projects.find(p => p.id === selectedProjectId);
    const settings = getProjectJobSettings(project);
    if (settings) {
      for (const [id, value] of [['state', settings.state], ['trade', settings.trade], ['value', settings.value], ['tier', settings.tier]]) {
        const select = $(id);
        if (!select) continue;
        if (![...select.options].some(option => option.value === value)) {
          const option = document.createElement('option');
          option.value = value;
          option.textContent = value;
          select.append(option);
        }
        select.value = value;
      }
    }
    applyProjectContractProfile(project?.contractProfile || null);
  }
  async function refreshSubcontractors() {
    if (!activeClient || !currentTenant || !selectedProjectId) {
      subcontractors = [];
      selectedSubId = '';
      renderWorkspacePanels();
      emit();
      return;
    }
    try {
      subcontractors = await activeClient.listSubcontractors(currentTenant.id, selectedProjectId);
      if (!subcontractors.some(s => s.id === selectedSubId)) {
        selectedSubId = subcontractors[0]?.id || '';
      }
    } catch (err) {
      setStatus('ws-msg', err.message || 'Could not load subcontractors.', true);
      subcontractors = [];
      selectedSubId = '';
    }
    renderWorkspacePanels();
    emit();
  }

  async function refreshTenantData() {
    if (!activeClient || !currentTenant) return;
    try {
      projects = await activeClient.listProjects(currentTenant.id);
      if (!projects.some(p => p.id === selectedProjectId)) {
        selectedProjectId = projects[0]?.id || '';
      }
      applySelectedProjectContractProfile();
      summaries = await activeClient.listAnalysisSummaries(currentTenant.id);
      reportMetas = await activeClient.listReportMetadata(currentTenant.id);
      summaries.sort((a, b) => tsMs(b.createdAt) - tsMs(a.createdAt));
      reportMetas.sort((a, b) => tsMs(b.generatedAt) - tsMs(a.generatedAt));
    } catch (err) {
      setStatus('ws-msg', err.message || 'Could not load workspace data.', true);
    }
    await refreshSubcontractors();
    await refreshMembers();
  }

  function resetWorkspaceState() {
    currentTenant = null;
    currentMembership = null;
    projects = [];
    subcontractors = [];
    members = [];
    summaries = [];
    reportMetas = [];
    selectedProjectId = '';
    selectedSubId = '';
    lastSavedSummaryId = '';
  }

  async function loadDefaultOrSavedWorkspace(overrideTenantId = '') {
    resetWorkspaceState();

    if (!activeClient || !authState.user) {
      renderDashboardHeader();
      renderWorkspacePanels();
      emit();
      return;
    }

    const storageKey = `subproof_active_tenant_${authState.user.uid}`;
    let targetTid = overrideTenantId;
    if (!targetTid) {
      try { targetTid = localStorage.getItem(storageKey) || ''; } catch { targetTid = ''; }
    }
    if (targetTid && isValidId(targetTid)) {
      try {
        const loaded = await activeClient.loadWorkspace(targetTid);
        if (loaded) {
          currentTenant = loaded.tenant;
          currentMembership = loaded.membership;
          try { localStorage.setItem(storageKey, targetTid); } catch { /* ignore */ }
          renderDashboardHeader();
          await refreshTenantData();
          return;
        }
      } catch {
        // Fall through to default workspace bootstrap
      }
    }

    if (overrideTenantId) {
      setStatus('ws-msg', `No active membership found for workspace "${overrideTenantId}".`, true);
      renderDashboardHeader();
      renderWorkspacePanels();
      return;
    }

    try {
      const wsName = authState.mode === 'demo' ? 'Local Demo Workspace' : 'My Workspace';
      const loaded = await activeClient.ensureDefaultWorkspace(wsName);
      if (loaded) {
        currentTenant = loaded.tenant;
        currentMembership = loaded.membership;
        try { localStorage.setItem(storageKey, loaded.tenant.id); } catch { /* ignore */ }
        setStatus('ws-msg', '');
        renderDashboardHeader();
        await refreshTenantData();
      }
    } catch (err) {
      if (err?.code === 'email_unverified') {
        setStatus('ws-msg', 'Verify your email address to create and write to your cloud workspace.');
      } else {
        setStatus('ws-msg', err.message || 'Could not initialize workspace.', true);
      }
      renderDashboardHeader();
      renderWorkspacePanels();
    }
  }

  function enterDemoMode(reason = 'User selected Local Demo Mode') {
    if (unsubAuth) {
      unsubAuth();
      unsubAuth = null;
    }
    authState = reduceAuthState(authState, { type: 'ENTER_DEMO', reason });
    activeClient = createDemoClient(authState.user);
    applyRouting();
    loadDefaultOrSavedWorkspace();
  }

  async function connectFirebase() {
    firebaseUnavailableReason = '';
    try {
      fbClient = await initFirebase();
      activeClient = fbClient;
      if (fbClient.offline) {
        firebaseUnavailableReason = 'Firestore reported offline mode. You can still try signing in or use Local Demo Mode.';
      }
      if (unsubAuth) unsubAuth();
      unsubAuth = fbClient.subscribeAuth(async user => {
        authState = reduceAuthState(authState, { type: 'AUTH_USER', user });
        activeClient = fbClient;
        applyRouting();
        if (user) {
          await loadDefaultOrSavedWorkspace();
        } else {
          resetWorkspaceState();
          emit();
        }
      });
    } catch (err) {
      firebaseUnavailableReason = err?.message || 'Unable to connect to Firebase.';
      authState = reduceAuthState(authState, { type: 'AUTH_USER', user: null });
      applyRouting();
    }
  }

  function bindUiEvents() {
    for (const tab of ['login', 'signup', 'reset']) {
      const btn = $(`tab-${tab}`);
      if (btn) btn.addEventListener('click', () => setAuthTab(tab, true));
    }

    window.addEventListener('hashchange', () => applyRouting());

    const loginForm = $('form-login');
    if (loginForm) {
      loginForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (!fbClient) {
          setStatus('auth-msg', 'Firebase is not connected. Try Retry Firebase or use Local Demo Mode.', true);
          return;
        }
        const email = $('login-email').value.trim();
        const password = $('login-password').value;
        const submit = $('login-submit');
        submit.disabled = true;
        setStatus('auth-msg', 'Signing in…');
        try {
          await fbClient.signIn(email, password);
          setStatus('auth-msg', '');
        } catch (err) {
          const msg = formatAuthError(err);
          if (err?.code === 'auth/operation-not-allowed' || err?.code === 'auth/network-request-failed') {
            firebaseUnavailableReason = msg;
            renderAuthFallbackNote();
          }
          setStatus('auth-msg', msg, true);
        } finally {
          submit.disabled = false;
        }
      });
    }

    const signupForm = $('form-signup');
    if (signupForm) {
      signupForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (!fbClient) {
          setStatus('auth-msg', 'Firebase is not connected. Try Retry Firebase or use Local Demo Mode.', true);
          return;
        }
        const name = $('signup-name').value.trim();
        const email = $('signup-email').value.trim();
        const password = $('signup-password').value;
        const submit = $('signup-submit');
        submit.disabled = true;
        setStatus('auth-msg', 'Creating account…');
        try {
          await fbClient.signUp(email, password, name);
          setStatus('auth-msg', 'Account created. Check your email to verify your address before saving to cloud.');
        } catch (err) {
          const msg = formatAuthError(err);
          if (err?.code === 'auth/operation-not-allowed' || err?.code === 'auth/network-request-failed') {
            firebaseUnavailableReason = msg;
            renderAuthFallbackNote();
          }
          setStatus('auth-msg', msg, true);
        } finally {
          submit.disabled = false;
        }
      });
    }

    const resetForm = $('form-reset');
    if (resetForm) {
      resetForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (!fbClient) {
          setStatus('auth-msg', 'Firebase is not connected.', true);
          return;
        }
        const email = $('reset-email').value.trim();
        const submit = $('reset-submit');
        submit.disabled = true;
        setStatus('auth-msg', 'Sending reset email…');
        try {
          await fbClient.resetPassword(email);
          setStatus('auth-msg', 'Password reset email sent. Check your inbox.');
        } catch (err) {
          setStatus('auth-msg', formatAuthError(err), true);
        } finally {
          submit.disabled = false;
        }
      });
    }

    const demoBtn = $('enter-demo-btn');
    if (demoBtn) {
      demoBtn.addEventListener('click', () => {
        enterDemoMode(firebaseUnavailableReason || 'Manually opened in Local Demo Mode (not synced to Firebase).');
      });
    }

    const retryFbBtn = $('retry-firebase-btn');
    if (retryFbBtn) {
      retryFbBtn.addEventListener('click', () => {
        setStatus('auth-msg', 'Retrying Firebase connection…');
        connectFirebase();
      });
    }

    const reconnectBtn = $('demo-reconnect-btn');
    if (reconnectBtn) {
      reconnectBtn.addEventListener('click', () => {
        resetWorkspaceState();
        authState = reduceAuthState(authState, { type: 'SIGN_OUT' });
        activeClient = null;
        connectFirebase();
      });
    }

    const signOutBtn = $('ws-signout-btn');
    if (signOutBtn) {
      signOutBtn.addEventListener('click', async () => {
        if (authState.mode === 'firebase' && fbClient) {
          try {
            await fbClient.signOut();
          } catch (err) {
            setStatus('ws-msg', formatAuthError(err), true);
          }
        } else {
          authState = reduceAuthState(authState, { type: 'SIGN_OUT' });
          resetWorkspaceState();
          applyRouting();
        }
      });
    }

    const resendBtn = $('verify-resend-btn');
    if (resendBtn) {
      resendBtn.addEventListener('click', async () => {
        if (!fbClient) return;
        try {
          await fbClient.resendVerification();
          setStatus('ws-msg', 'Verification email sent. Check your inbox.');
        } catch (err) {
          setStatus('ws-msg', formatAuthError(err), true);
        }
      });
    }

    const refreshVerifyBtn = $('verify-refresh-btn');
    if (refreshVerifyBtn) {
      refreshVerifyBtn.addEventListener('click', async () => {
        if (!fbClient) return;
        try {
          const user = await fbClient.refreshUser();
          authState = reduceAuthState(authState, { type: 'AUTH_USER', user });
          renderDashboardHeader();
          if (user?.emailVerified) {
            setStatus('ws-msg', 'Email verified! Setting up your cloud workspace…');
            await loadDefaultOrSavedWorkspace();
          } else {
            setStatus('ws-msg', 'Email is still not verified. Click the link in your email first.', true);
          }
        } catch (err) {
          setStatus('ws-msg', formatAuthError(err), true);
        }
      });
    }

    const projSel = $('ws-project-select');
    if (projSel) {
      projSel.addEventListener('change', () => {
        selectedProjectId = projSel.value;
        selectedSubId = '';
        lastSavedSummaryId = '';
        applySelectedProjectContractProfile();
        refreshSubcontractors();
      });
    }

    const subSel = $('ws-sub-select');
    if (subSel) {
      subSel.addEventListener('change', () => {
        selectedSubId = subSel.value;
        lastSavedSummaryId = '';
        emit();
      });
    }

    const switchForm = $('ws-switch-form');
    if (switchForm) {
      switchForm.addEventListener('submit', async e => {
        e.preventDefault();
        const tid = $('ws-switch-input').value.trim();
        if (!isValidId(tid)) {
          setStatus('ws-msg', 'Enter a valid Workspace ID (letters, numbers, _ or -).', true);
          return;
        }
        await loadDefaultOrSavedWorkspace(tid);
      });
    }

    const projForm = $('ws-project-create-form');
    if (projForm) {
      projForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (!currentTenant || !activeClient) return;
        const name = $('ws-project-name').value.trim();
        if (!name) return;
        const job = typeof getJobMeta === 'function' ? getJobMeta() : { state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' };
        try {
          const created = await activeClient.createProject(currentTenant.id, {
            name,
            state: job.state,
            trade: job.trade,
            valueBand: job.value,
            tier: job.tier,
            contractProfile: job.contractProfile
          });
          $('ws-project-name').value = '';
          selectedProjectId = created.id;
          setStatus('ws-msg', `Project "${created.name}" created.`);
          await refreshTenantData();
        } catch (err) {
          setStatus('ws-msg', err.message || 'Could not create project.', true);
        }
      });
    }

    const saveContractBtn = $('ws-save-contract-btn');
    if (saveContractBtn) {
      saveContractBtn.addEventListener('click', async () => {
        if (!currentTenant || !selectedProjectId || !activeClient) {
          setStatus('ws-msg', 'Select a project before saving contract requirements.', true);
          return;
        }
        const job = typeof getJobMeta === 'function' ? getJobMeta() : null;
        const profile = job?.contractProfile || null;
        try {
          const updated = await activeClient.saveProjectContractRequirements(currentTenant.id, selectedProjectId, profile);
          projects = projects.map(p => p.id === updated.id ? updated : p);
          applySelectedProjectContractProfile();
          setStatus('ws-msg', profile
            ? 'Contract requirements saved to this project. They will be restored when you reopen it.'
            : 'Saved contract requirements cleared from this project.');
          renderWorkspacePanels();
          emit();
        } catch (err) {
          setStatus('ws-msg', err.message || 'Could not save project contract requirements.', true);
        }
      });
    }
    const subForm = $('ws-sub-create-form');
    if (subForm) {
      subForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (!currentTenant || !selectedProjectId || !activeClient) return;
        const name = $('ws-sub-name').value.trim();
        if (!name) return;
        const job = typeof getJobMeta === 'function' ? getJobMeta() : { trade: 'Roofing', tier: 'p' };
        try {
          const created = await activeClient.createSubcontractor(currentTenant.id, selectedProjectId, {
            name,
            trade: job.trade,
            tier: job.tier
          });
          $('ws-sub-name').value = '';
          selectedSubId = created.id;
          setStatus('ws-msg', `Subcontractor "${created.name}" added.`);
          await refreshSubcontractors();
        } catch (err) {
          setStatus('ws-msg', err.message || 'Could not add subcontractor.', true);
        }
      });
    }

    const memberForm = $('ws-member-add-form');
    if (memberForm) {
      memberForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (!currentTenant || !activeClient) return;
        const userId = $('ws-member-uid').value.trim();
        const email = $('ws-member-email').value.trim();
        const displayName = $('ws-member-name').value.trim();
        const role = $('ws-member-role').value;
        try {
          await activeClient.addMember(currentTenant.id, { userId, email, displayName, role });
          $('ws-member-uid').value = '';
          $('ws-member-email').value = '';
          $('ws-member-name').value = '';
          setStatus('ws-msg', `Added member ${userId} as ${role}.`);
          await refreshMembers();
        } catch (err) {
          setStatus('ws-msg', err.message || 'Could not add member.', true);
        }
      });
    }
  }

  async function saveSummary({ result, job, pageCount, pagesProcessed, truncated, ocrUsed, ocrConfidence }) {
    if (!activeClient || !currentTenant || !selectedProjectId || !selectedSubId) {
      throw new Error('Select a project and subcontractor in Workspace first.');
    }
    const saved = await activeClient.saveAnalysisSummary({
      tenantId: currentTenant.id,
      projectId: selectedProjectId,
      subId: selectedSubId,
      result,
      job,
      pageCount,
      pagesProcessed,
      truncated,
      ocrUsed,
      ocrConfidence
    });
    lastSavedSummaryId = saved.id;
    await refreshTenantData();
    return saved;
  }

  async function saveReportMeta({ filename, reportSizeBytes, pageCount, ocrUsed, verdict, summaryId }) {
    if (!activeClient || !currentTenant || !selectedProjectId || !selectedSubId) {
      return null;
    }
    const saved = await activeClient.saveReportMetadata({
      tenantId: currentTenant.id,
      projectId: selectedProjectId,
      subId: selectedSubId,
      summaryId: summaryId || lastSavedSummaryId || '',
      filename,
      reportSizeBytes,
      pageCount,
      ocrUsed,
      verdict
    });
    await refreshTenantData();
    return saved;
  }

  return {
    start() {
      bindUiEvents();
      applyRouting();
      connectFirebase();
    },
    getContext,
    onChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    saveSummary,
    saveReportMeta,
    getDefaultTenantId(uid) {
      return deriveDefaultTenantId(uid);
    }
  };
}
 + Number(value || 0).toLocaleString('en-US');
        summaryList.innerHTML = visibleSummaries.map(s => {
          const m = s.metrics || {};
          const projectName = projects.find(p => p.id === s.projectId)?.name || 'Project';
          const subName = subcontractors.find(sub => sub.id === s.subId)?.name || 'Subcontractor';
          const snapshot = s.contractProfileSnapshot;
          const snapshotHtml = snapshot
            ? `<div class="ws-history-terms">
                <span><b>Contract reference:</b> ${esc(snapshot.source)}</span>
                <span><b>Effective date:</b> ${esc(snapshot.effectiveDate || 'Not stated')}</span>
                <span><b>GL each occurrence:</b> ${money(snapshot.limits?.glEach)}</span>
                <span><b>GL aggregate:</b> ${money(snapshot.limits?.glAgg)}</span>
                ${Number(snapshot.limits?.umb || 0) > 0 ? `<span><b>Umbrella:</b> ${money(snapshot.limits.umb)}</span>` : ''}
                <span><b>Endorsements:</b> ${(snapshot.endorsements || []).length
                  ? snapshot.endorsements.map(id => esc(endorsementLabels[id] || id)).join(' · ')
                  : 'None selected'}</span>
              </div>`
            : '<p class="hint">This analysis used illustrative example requirements, not a saved contract-specific profile.</p>';
          return `<article class="ws-history-item">
            <div class="ws-history-heading">
              <div>
                <strong>${esc(projectName)} · ${esc(subName)}</strong>
                <span class="ws-sub">${esc(String(s.verdict || '').replace(/_/g, ' ').toUpperCase())} · confidence: ${esc(s.confidence)} · ${s.ocrUsed ? 'OCR' : 'text'}</span>
                <span class="ws-sub">${esc(m.verifiedCount ?? 0)} verified / ${esc(m.needsReviewCount ?? 0)} review / ${esc(m.gapCount ?? 0)} gap / ${esc(m.missingCount ?? 0)} missing</span>
              </div>
              <span class="ws-sub">${esc(fmtDate(s.createdAt))}</span>
            </div>
            <details class="ws-history-details">
              <summary>Requirements used in this analysis</summary>
              ${snapshotHtml}
              <p class="hint">This is a record of the settings used at analysis time, not independent verification of contract wording or insurance coverage.</p>
            </details>
          </article>`;
        }).join('');
      }
    }

    if (reportList) {
      if (!reportMetas.length) {
        reportList.innerHTML = '<p class="hint">No exported report metadata recorded yet.</p>';
      } else {
        reportList.innerHTML = reportMetas.slice(0, 12).map(r =>
          `<div class="ws-row">
            <div>
              <strong>${esc(r.filename)}</strong>
              <span class="ws-sub">${Math.round((r.reportSizeBytes || 0) / 1024)} KB · ${esc(r.pageCount)} pg · ${esc(String(r.verdict || '').replace(/_/g, ' '))}${r.ocrUsed ? ' · OCR' : ''}</span>
            </div>
            <span class="ws-sub">${esc(fmtDate(r.generatedAt))}</span>
          </div>`
        ).join('');
      }
    }
  }

  async function refreshMembers() {
    if (!activeClient || !currentTenant || currentMembership?.role !== 'owner') {
      members = [];
      return;
    }
    try {
      members = await activeClient.listMembers(currentTenant.id);
    } catch {
      members = [];
    }
    renderWorkspacePanels();
  }

  function applyProjectContractProfile(profile) {
    const enabled = Boolean(profile?.enabled);
    const toggle = $('contract-profile-enabled');
    if (toggle) toggle.checked = enabled;
    const fields = $('contract-profile-fields');
    if (fields) fields.open = enabled;
    $('contract-source').value = enabled ? (profile.source || '') : '';
    $('contract-effective-date').value = enabled ? (profile.effectiveDate || '') : '';
    $('contract-gl-each').value = enabled ? String(profile.limits?.glEach ?? '') : '';
    $('contract-gl-aggregate').value = enabled ? String(profile.limits?.glAgg ?? '') : '';
    $('contract-umbrella').value = enabled ? String(profile.limits?.umb ?? 0) : '0';
    for (const id of ['ai', 'ai_umb', 'wos', 'pnc', 'notice', 'wc', 'co', 'ppa']) {
      const checkbox = $('contract-' + id);
      if (checkbox) checkbox.checked = enabled && Array.isArray(profile.endorsements) && profile.endorsements.includes(id);
    }
  }

  function applySelectedProjectContractProfile() {
    const project = projects.find(p => p.id === selectedProjectId);
    const settings = getProjectJobSettings(project);
    if (settings) {
      for (const [id, value] of [['state', settings.state], ['trade', settings.trade], ['value', settings.value], ['tier', settings.tier]]) {
        const select = $(id);
        if (!select) continue;
        if (![...select.options].some(option => option.value === value)) {
          const option = document.createElement('option');
          option.value = value;
          option.textContent = value;
          select.append(option);
        }
        select.value = value;
      }
    }
    applyProjectContractProfile(project?.contractProfile || null);
  }
  async function refreshSubcontractors() {
    if (!activeClient || !currentTenant || !selectedProjectId) {
      subcontractors = [];
      selectedSubId = '';
      renderWorkspacePanels();
      emit();
      return;
    }
    try {
      subcontractors = await activeClient.listSubcontractors(currentTenant.id, selectedProjectId);
      if (!subcontractors.some(s => s.id === selectedSubId)) {
        selectedSubId = subcontractors[0]?.id || '';
      }
    } catch (err) {
      setStatus('ws-msg', err.message || 'Could not load subcontractors.', true);
      subcontractors = [];
      selectedSubId = '';
    }
    renderWorkspacePanels();
    emit();
  }

  async function refreshTenantData() {
    if (!activeClient || !currentTenant) return;
    try {
      projects = await activeClient.listProjects(currentTenant.id);
      if (!projects.some(p => p.id === selectedProjectId)) {
        selectedProjectId = projects[0]?.id || '';
      }
      applySelectedProjectContractProfile();
      summaries = await activeClient.listAnalysisSummaries(currentTenant.id);
      reportMetas = await activeClient.listReportMetadata(currentTenant.id);
      summaries.sort((a, b) => tsMs(b.createdAt) - tsMs(a.createdAt));
      reportMetas.sort((a, b) => tsMs(b.generatedAt) - tsMs(a.generatedAt));
    } catch (err) {
      setStatus('ws-msg', err.message || 'Could not load workspace data.', true);
    }
    await refreshSubcontractors();
    await refreshMembers();
  }

  function resetWorkspaceState() {
    currentTenant = null;
    currentMembership = null;
    projects = [];
    subcontractors = [];
    members = [];
    summaries = [];
    reportMetas = [];
    selectedProjectId = '';
    selectedSubId = '';
    lastSavedSummaryId = '';
  }

  async function loadDefaultOrSavedWorkspace(overrideTenantId = '') {
    resetWorkspaceState();

    if (!activeClient || !authState.user) {
      renderDashboardHeader();
      renderWorkspacePanels();
      emit();
      return;
    }

    const storageKey = `subproof_active_tenant_${authState.user.uid}`;
    let targetTid = overrideTenantId;
    if (!targetTid) {
      try { targetTid = localStorage.getItem(storageKey) || ''; } catch { targetTid = ''; }
    }
    if (targetTid && isValidId(targetTid)) {
      try {
        const loaded = await activeClient.loadWorkspace(targetTid);
        if (loaded) {
          currentTenant = loaded.tenant;
          currentMembership = loaded.membership;
          try { localStorage.setItem(storageKey, targetTid); } catch { /* ignore */ }
          renderDashboardHeader();
          await refreshTenantData();
          return;
        }
      } catch {
        // Fall through to default workspace bootstrap
      }
    }

    if (overrideTenantId) {
      setStatus('ws-msg', `No active membership found for workspace "${overrideTenantId}".`, true);
      renderDashboardHeader();
      renderWorkspacePanels();
      return;
    }

    try {
      const wsName = authState.mode === 'demo' ? 'Local Demo Workspace' : 'My Workspace';
      const loaded = await activeClient.ensureDefaultWorkspace(wsName);
      if (loaded) {
        currentTenant = loaded.tenant;
        currentMembership = loaded.membership;
        try { localStorage.setItem(storageKey, loaded.tenant.id); } catch { /* ignore */ }
        setStatus('ws-msg', '');
        renderDashboardHeader();
        await refreshTenantData();
      }
    } catch (err) {
      if (err?.code === 'email_unverified') {
        setStatus('ws-msg', 'Verify your email address to create and write to your cloud workspace.');
      } else {
        setStatus('ws-msg', err.message || 'Could not initialize workspace.', true);
      }
      renderDashboardHeader();
      renderWorkspacePanels();
    }
  }

  function enterDemoMode(reason = 'User selected Local Demo Mode') {
    if (unsubAuth) {
      unsubAuth();
      unsubAuth = null;
    }
    authState = reduceAuthState(authState, { type: 'ENTER_DEMO', reason });
    activeClient = createDemoClient(authState.user);
    applyRouting();
    loadDefaultOrSavedWorkspace();
  }

  async function connectFirebase() {
    firebaseUnavailableReason = '';
    try {
      fbClient = await initFirebase();
      activeClient = fbClient;
      if (fbClient.offline) {
        firebaseUnavailableReason = 'Firestore reported offline mode. You can still try signing in or use Local Demo Mode.';
      }
      if (unsubAuth) unsubAuth();
      unsubAuth = fbClient.subscribeAuth(async user => {
        authState = reduceAuthState(authState, { type: 'AUTH_USER', user });
        activeClient = fbClient;
        applyRouting();
        if (user) {
          await loadDefaultOrSavedWorkspace();
        } else {
          resetWorkspaceState();
          emit();
        }
      });
    } catch (err) {
      firebaseUnavailableReason = err?.message || 'Unable to connect to Firebase.';
      authState = reduceAuthState(authState, { type: 'AUTH_USER', user: null });
      applyRouting();
    }
  }

  function bindUiEvents() {
    for (const tab of ['login', 'signup', 'reset']) {
      const btn = $(`tab-${tab}`);
      if (btn) btn.addEventListener('click', () => setAuthTab(tab, true));
    }

    window.addEventListener('hashchange', () => applyRouting());

    const loginForm = $('form-login');
    if (loginForm) {
      loginForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (!fbClient) {
          setStatus('auth-msg', 'Firebase is not connected. Try Retry Firebase or use Local Demo Mode.', true);
          return;
        }
        const email = $('login-email').value.trim();
        const password = $('login-password').value;
        const submit = $('login-submit');
        submit.disabled = true;
        setStatus('auth-msg', 'Signing in…');
        try {
          await fbClient.signIn(email, password);
          setStatus('auth-msg', '');
        } catch (err) {
          const msg = formatAuthError(err);
          if (err?.code === 'auth/operation-not-allowed' || err?.code === 'auth/network-request-failed') {
            firebaseUnavailableReason = msg;
            renderAuthFallbackNote();
          }
          setStatus('auth-msg', msg, true);
        } finally {
          submit.disabled = false;
        }
      });
    }

    const signupForm = $('form-signup');
    if (signupForm) {
      signupForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (!fbClient) {
          setStatus('auth-msg', 'Firebase is not connected. Try Retry Firebase or use Local Demo Mode.', true);
          return;
        }
        const name = $('signup-name').value.trim();
        const email = $('signup-email').value.trim();
        const password = $('signup-password').value;
        const submit = $('signup-submit');
        submit.disabled = true;
        setStatus('auth-msg', 'Creating account…');
        try {
          await fbClient.signUp(email, password, name);
          setStatus('auth-msg', 'Account created. Check your email to verify your address before saving to cloud.');
        } catch (err) {
          const msg = formatAuthError(err);
          if (err?.code === 'auth/operation-not-allowed' || err?.code === 'auth/network-request-failed') {
            firebaseUnavailableReason = msg;
            renderAuthFallbackNote();
          }
          setStatus('auth-msg', msg, true);
        } finally {
          submit.disabled = false;
        }
      });
    }

    const resetForm = $('form-reset');
    if (resetForm) {
      resetForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (!fbClient) {
          setStatus('auth-msg', 'Firebase is not connected.', true);
          return;
        }
        const email = $('reset-email').value.trim();
        const submit = $('reset-submit');
        submit.disabled = true;
        setStatus('auth-msg', 'Sending reset email…');
        try {
          await fbClient.resetPassword(email);
          setStatus('auth-msg', 'Password reset email sent. Check your inbox.');
        } catch (err) {
          setStatus('auth-msg', formatAuthError(err), true);
        } finally {
          submit.disabled = false;
        }
      });
    }

    const demoBtn = $('enter-demo-btn');
    if (demoBtn) {
      demoBtn.addEventListener('click', () => {
        enterDemoMode(firebaseUnavailableReason || 'Manually opened in Local Demo Mode (not synced to Firebase).');
      });
    }

    const retryFbBtn = $('retry-firebase-btn');
    if (retryFbBtn) {
      retryFbBtn.addEventListener('click', () => {
        setStatus('auth-msg', 'Retrying Firebase connection…');
        connectFirebase();
      });
    }

    const reconnectBtn = $('demo-reconnect-btn');
    if (reconnectBtn) {
      reconnectBtn.addEventListener('click', () => {
        resetWorkspaceState();
        authState = reduceAuthState(authState, { type: 'SIGN_OUT' });
        activeClient = null;
        connectFirebase();
      });
    }

    const signOutBtn = $('ws-signout-btn');
    if (signOutBtn) {
      signOutBtn.addEventListener('click', async () => {
        if (authState.mode === 'firebase' && fbClient) {
          try {
            await fbClient.signOut();
          } catch (err) {
            setStatus('ws-msg', formatAuthError(err), true);
          }
        } else {
          authState = reduceAuthState(authState, { type: 'SIGN_OUT' });
          resetWorkspaceState();
          applyRouting();
        }
      });
    }

    const resendBtn = $('verify-resend-btn');
    if (resendBtn) {
      resendBtn.addEventListener('click', async () => {
        if (!fbClient) return;
        try {
          await fbClient.resendVerification();
          setStatus('ws-msg', 'Verification email sent. Check your inbox.');
        } catch (err) {
          setStatus('ws-msg', formatAuthError(err), true);
        }
      });
    }

    const refreshVerifyBtn = $('verify-refresh-btn');
    if (refreshVerifyBtn) {
      refreshVerifyBtn.addEventListener('click', async () => {
        if (!fbClient) return;
        try {
          const user = await fbClient.refreshUser();
          authState = reduceAuthState(authState, { type: 'AUTH_USER', user });
          renderDashboardHeader();
          if (user?.emailVerified) {
            setStatus('ws-msg', 'Email verified! Setting up your cloud workspace…');
            await loadDefaultOrSavedWorkspace();
          } else {
            setStatus('ws-msg', 'Email is still not verified. Click the link in your email first.', true);
          }
        } catch (err) {
          setStatus('ws-msg', formatAuthError(err), true);
        }
      });
    }

    const projSel = $('ws-project-select');
    if (projSel) {
      projSel.addEventListener('change', () => {
        selectedProjectId = projSel.value;
        selectedSubId = '';
        lastSavedSummaryId = '';
        applySelectedProjectContractProfile();
        refreshSubcontractors();
      });
    }

    const subSel = $('ws-sub-select');
    if (subSel) {
      subSel.addEventListener('change', () => {
        selectedSubId = subSel.value;
        lastSavedSummaryId = '';
        emit();
      });
    }

    const switchForm = $('ws-switch-form');
    if (switchForm) {
      switchForm.addEventListener('submit', async e => {
        e.preventDefault();
        const tid = $('ws-switch-input').value.trim();
        if (!isValidId(tid)) {
          setStatus('ws-msg', 'Enter a valid Workspace ID (letters, numbers, _ or -).', true);
          return;
        }
        await loadDefaultOrSavedWorkspace(tid);
      });
    }

    const projForm = $('ws-project-create-form');
    if (projForm) {
      projForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (!currentTenant || !activeClient) return;
        const name = $('ws-project-name').value.trim();
        if (!name) return;
        const job = typeof getJobMeta === 'function' ? getJobMeta() : { state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' };
        try {
          const created = await activeClient.createProject(currentTenant.id, {
            name,
            state: job.state,
            trade: job.trade,
            valueBand: job.value,
            tier: job.tier,
            contractProfile: job.contractProfile
          });
          $('ws-project-name').value = '';
          selectedProjectId = created.id;
          setStatus('ws-msg', `Project "${created.name}" created.`);
          await refreshTenantData();
        } catch (err) {
          setStatus('ws-msg', err.message || 'Could not create project.', true);
        }
      });
    }

    const saveContractBtn = $('ws-save-contract-btn');
    if (saveContractBtn) {
      saveContractBtn.addEventListener('click', async () => {
        if (!currentTenant || !selectedProjectId || !activeClient) {
          setStatus('ws-msg', 'Select a project before saving contract requirements.', true);
          return;
        }
        const job = typeof getJobMeta === 'function' ? getJobMeta() : null;
        const profile = job?.contractProfile || null;
        try {
          const updated = await activeClient.saveProjectContractRequirements(currentTenant.id, selectedProjectId, profile);
          projects = projects.map(p => p.id === updated.id ? updated : p);
          applySelectedProjectContractProfile();
          setStatus('ws-msg', profile
            ? 'Contract requirements saved to this project. They will be restored when you reopen it.'
            : 'Saved contract requirements cleared from this project.');
          renderWorkspacePanels();
          emit();
        } catch (err) {
          setStatus('ws-msg', err.message || 'Could not save project contract requirements.', true);
        }
      });
    }
    const subForm = $('ws-sub-create-form');
    if (subForm) {
      subForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (!currentTenant || !selectedProjectId || !activeClient) return;
        const name = $('ws-sub-name').value.trim();
        if (!name) return;
        const job = typeof getJobMeta === 'function' ? getJobMeta() : { trade: 'Roofing', tier: 'p' };
        try {
          const created = await activeClient.createSubcontractor(currentTenant.id, selectedProjectId, {
            name,
            trade: job.trade,
            tier: job.tier
          });
          $('ws-sub-name').value = '';
          selectedSubId = created.id;
          setStatus('ws-msg', `Subcontractor "${created.name}" added.`);
          await refreshSubcontractors();
        } catch (err) {
          setStatus('ws-msg', err.message || 'Could not add subcontractor.', true);
        }
      });
    }

    const memberForm = $('ws-member-add-form');
    if (memberForm) {
      memberForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (!currentTenant || !activeClient) return;
        const userId = $('ws-member-uid').value.trim();
        const email = $('ws-member-email').value.trim();
        const displayName = $('ws-member-name').value.trim();
        const role = $('ws-member-role').value;
        try {
          await activeClient.addMember(currentTenant.id, { userId, email, displayName, role });
          $('ws-member-uid').value = '';
          $('ws-member-email').value = '';
          $('ws-member-name').value = '';
          setStatus('ws-msg', `Added member ${userId} as ${role}.`);
          await refreshMembers();
        } catch (err) {
          setStatus('ws-msg', err.message || 'Could not add member.', true);
        }
      });
    }
  }

  async function saveSummary({ result, job, pageCount, pagesProcessed, truncated, ocrUsed, ocrConfidence }) {
    if (!activeClient || !currentTenant || !selectedProjectId || !selectedSubId) {
      throw new Error('Select a project and subcontractor in Workspace first.');
    }
    const saved = await activeClient.saveAnalysisSummary({
      tenantId: currentTenant.id,
      projectId: selectedProjectId,
      subId: selectedSubId,
      result,
      job,
      pageCount,
      pagesProcessed,
      truncated,
      ocrUsed,
      ocrConfidence
    });
    lastSavedSummaryId = saved.id;
    await refreshTenantData();
    return saved;
  }

  async function saveReportMeta({ filename, reportSizeBytes, pageCount, ocrUsed, verdict, summaryId }) {
    if (!activeClient || !currentTenant || !selectedProjectId || !selectedSubId) {
      return null;
    }
    const saved = await activeClient.saveReportMetadata({
      tenantId: currentTenant.id,
      projectId: selectedProjectId,
      subId: selectedSubId,
      summaryId: summaryId || lastSavedSummaryId || '',
      filename,
      reportSizeBytes,
      pageCount,
      ocrUsed,
      verdict
    });
    await refreshTenantData();
    return saved;
  }

  return {
    start() {
      bindUiEvents();
      applyRouting();
      connectFirebase();
    },
    getContext,
    onChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    saveSummary,
    saveReportMeta,
    getDefaultTenantId(uid) {
      return deriveDefaultTenantId(uid);
    }
  };
}
