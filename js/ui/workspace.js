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
import { buildContractProfilePayload, deriveDefaultTenantId, isValidId } from '../cloud/schema.js';
import { SYNTHETIC_SAMPLES, seedSyntheticDemo } from '../cloud/synthetic-demo.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function formatVerdictLabel(verdict) {
  if (!verdict || verdict === 'none') return 'none';
  if (verdict === 'non_compliant' || verdict === 'not_compliant') return 'NOT COMPLIANT';
  return String(verdict).replace(/_/g, ' ').toUpperCase();
}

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

export function createWorkspaceController({ getJobMeta, initFirebaseFn = initFirebase, createDemoClientFn = createDemoClient } = {}) {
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
  let summaryCursor = null;
  let summaryHasMore = false;
  let summaryLoading = false;
  let reportMetas = [];
  let reportCursor = null;
  let reportHasMore = false;
  let reportLoading = false;
  let reviewTasks = [];
  let reviewTasksLoading = false;
  let selectedProjectId = '';
  let selectedSubId = '';
  let lastSavedSummaryId = '';
  let firebaseUnavailableReason = '';
  let workspaceLoadVersion = 0;
  let tenantRefreshVersion = 0;
  let subRefreshVersion = 0;
  let membersRefreshVersion = 0;
  let firebaseConnectVersion = 0;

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
      if (btn) {
        btn.classList.toggle('active', name === tab);
        btn.setAttribute('aria-selected', String(name === tab));
        btn.setAttribute('tabindex', name === tab ? '0' : '-1');
      }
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
    const modeBadge = $('ws-mode-badge');
    const demoBanner = $('demo-banner');
    const demoReason = $('demo-banner-reason');
    const verifyBanner = $('verify-banner');
    const tidEl = $('ws-tenant-id');

    if (userEl) userEl.textContent = authState.user?.email || '';
    if (roleEl) roleEl.textContent = currentMembership?.role ? currentMembership.role.toUpperCase() : '—';
    if (modeBadge) {
      if (authState.mode === 'demo') {
        modeBadge.textContent = 'LOCAL DEMO (BROWSER ONLY)';
        modeBadge.className = 'ws-chip ws-chip-demo';
      } else if (authState.mode === 'firebase') {
        modeBadge.textContent = 'FIREBASE CLOUD (SUMMARIES ONLY)';
        modeBadge.className = 'ws-chip ws-chip-cloud';
      } else {
        modeBadge.textContent = '—';
        modeBadge.className = 'ws-chip';
      }
    }
    if (tidEl) tidEl.textContent = currentTenant?.id || '—';

    if (demoBanner) {
      demoBanner.hidden = authState.mode !== 'demo';
      const demoTools = $('ws-demo-tools');
      if (demoTools) demoTools.hidden = authState.mode !== 'demo';
      if (demoReason && authState.demoReason) demoReason.textContent = authState.demoReason;
    }
    const homeBtn = $('ws-home-btn');
    if (homeBtn) {
      let isSwitched = false;
      if (currentTenant && authState.user?.uid) {
        try {
          isSwitched = currentTenant.id !== deriveDefaultTenantId(authState.user.uid);
        } catch {
          isSwitched = false;
        }
      }
      homeBtn.hidden = !isSwitched;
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
    const reviewTaskForm = $('ws-review-task-form');
    const reviewTaskList = $('ws-review-task-list');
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
        ? subcontractors.map(s => `<option value="${esc(s.id)}"${s.id === selectedSubId ? ' selected' : ''}>${esc(s.name)} — ${esc(formatVerdictLabel(s.latestVerdict))}</option>`).join('')
        : '<option value="">No subcontractors yet</option>';
      subSel.disabled = !selectedProjectId || subcontractors.length === 0;
    }

    const projCreateBtn = $('ws-project-create-btn');
    const projNameInput = $('ws-project-name');
    if (projCreateBtn) projCreateBtn.disabled = !currentTenant || !isEditor;
    if (projNameInput) projNameInput.disabled = !currentTenant || !isEditor;
    if (subFormCard) {
      const subBtn = $('ws-sub-create-btn');
      const subNameInput = $('ws-sub-name');
      if (subBtn) subBtn.disabled = !selectedProjectId || !isEditor;
      if (subNameInput) subNameInput.disabled = !selectedProjectId || !isEditor;
    }
    if (reviewTaskForm) {
      const disabled = !currentTenant || !selectedProjectId || !selectedSubId || !isEditor;
      for (const control of reviewTaskForm.elements) control.disabled = disabled;
    }
    const saveContractBtn = $('ws-save-contract-btn');
    if (saveContractBtn) saveContractBtn.disabled = !selectedProjectId || !isEditor;

    const onboardingEl = $('ws-onboarding-hint');
    if (onboardingEl) {
      let stepMsg = '';
      if (!currentTenant) {
        stepMsg = 'Loading workspace…';
      } else if (authState.mode === 'firebase' && authState.needsEmailVerification) {
        stepMsg = 'Verify your email address above before creating projects or saving summaries to Firebase cloud. You can still screen PDFs locally in your browser.';
      } else if (!isEditor) {
        stepMsg = 'Read-only access: you can screen PDFs locally and view existing history, but cannot modify projects or save summaries.';
      } else if (projects.length === 0) {
        stepMsg = authState.mode === 'demo'
          ? 'Step 1 of 3: Add a project below (using the Job settings), or load the fictional demo project to explore right away.'
          : 'Step 1 of 3: Add your first project below (using the Job settings) to organize subcontractor reviews.';
      } else if (subcontractors.length === 0) {
        stepMsg = 'Step 2 of 3: Add a subcontractor to this project so you can save summaries and exported report metadata.';
      }
      onboardingEl.textContent = stepMsg;
      onboardingEl.hidden = !stepMsg;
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
          listEl.insertAdjacentHTML('beforeend', `<h4>Project access</h4>${projects.map(p => {
            const assigned = Array.isArray(p.assignedUserIds) ? p.assignedUserIds : [p.createdBy];
            return `<label class="ws-project-access">${esc(p.name)}<select multiple class="ws-inline-sel" data-project-assignees="${esc(p.id)}" aria-label="Members with access to ${esc(p.name)}">${members.filter(m => m.isActive).map(m => `<option value="${esc(m.userId)}"${assigned.includes(m.userId) ? ' selected' : ''}>${esc(m.displayName || m.userId)} (${esc(m.role)})</option>`).join('')}</select><span class="ws-sub">Hold Ctrl/Cmd to select multiple members. Project creator must remain selected.</span></label>`;
          }).join('')}`);
          listEl.querySelectorAll('[data-project-assignees]').forEach(sel => {
            sel.addEventListener('change', async () => {
              const client = activeClient;
              const expectedTenantId = currentTenant?.id || '';
              if (!client || !expectedTenantId) return;
              const projectId = sel.getAttribute('data-project-assignees');
              const project = projects.find(p => p.id === projectId);
              const selected = [...sel.selectedOptions].map(o => o.value);
              let creatorRestored = false;
              if (project?.createdBy && !selected.includes(project.createdBy)) {
                selected.push(project.createdBy);
                creatorRestored = true;
              }
              try {
                await client.updateProjectAccess(expectedTenantId, projectId, selected);
                if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
                await refreshTenantData({ preserveForm: true });
                if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
                setStatus('ws-msg', creatorRestored
                  ? 'Project access updated. Project creator must remain assigned and was kept selected.'
                  : 'Project access updated.');
              } catch (err) {
                if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
                setStatus('ws-msg', err.message || 'Could not update project access.', true);
                renderWorkspacePanels();
              }
            });
          });

          listEl.querySelectorAll('[data-member-role]').forEach(sel => {
            sel.addEventListener('change', async () => {
              const client = activeClient;
              const expectedTenantId = currentTenant?.id || '';
              if (!client || !expectedTenantId) return;
              const targetUid = sel.getAttribute('data-member-role');
              try {
                await client.updateMember(expectedTenantId, targetUid, { role: sel.value });
                if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
                await refreshMembers();
                if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
                setStatus('ws-msg', 'Member role updated.');
              } catch (err) {
                if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
                setStatus('ws-msg', err.message || 'Could not update role.', true);
                renderWorkspacePanels();
              }
            });
          });
          listEl.querySelectorAll('[data-member-toggle]').forEach(btn => {
            btn.addEventListener('click', async () => {
              const client = activeClient;
              const expectedTenantId = currentTenant?.id || '';
              if (!client || !expectedTenantId) return;
              const targetUid = btn.getAttribute('data-member-toggle');
              const nextActive = btn.getAttribute('data-next-active') === 'true';
              try {
                await client.updateMember(expectedTenantId, targetUid, { isActive: nextActive });
                if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
                await refreshMembers();
                if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
                setStatus('ws-msg', `Member ${nextActive ? 'activated' : 'deactivated'}.`);
              } catch (err) {
                if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
                setStatus('ws-msg', err.message || 'Could not update member status.', true);
              }
            });
          });
        }
      }
    }

    const visibleSummaries = summaries
      .filter(s => !selectedProjectId || s.projectId === selectedProjectId)
      .filter(s => !selectedSubId || s.subId === selectedSubId);
    const visibleReports = reportMetas
      .filter(r => !selectedProjectId || r.projectId === selectedProjectId)
      .filter(r => !selectedSubId || r.subId === selectedSubId);
    const historySummaryEl = $('ws-history-summary');
    if (historySummaryEl) {
      historySummaryEl.textContent = `Analysis history (${visibleSummaries.length}) & report metadata (${visibleReports.length})`;
    }

    if (summaryList) {
      if (!selectedProjectId || !selectedSubId) {
        summaryList.innerHTML = '<p class="hint">Create or select a project and subcontractor above to view saved analyses.</p>';
      } else if (!visibleSummaries.length) {
        summaryList.innerHTML = '<p class="hint">No saved analysis summaries for this project and subcontractor yet. Analyse a PDF below and click "Save summary to workspace".</p>';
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
        const money = value => '$' + Number(value || 0).toLocaleString('en-US');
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
            : '<p class="hint">A contract-specific requirements snapshot is not available for this historical record.</p>';
          return `<article class="ws-history-item">
            <div class="ws-history-heading">
              <div>
                <strong>${esc(projectName)} · ${esc(subName)}</strong>
                <span class="ws-sub">${esc(formatVerdictLabel(s.verdict))} · confidence: ${esc(s.confidence)} · ${s.ocrUsed ? 'OCR' : 'text'}</span>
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
      if (summaryHasMore || summaryLoading) {
        summaryList.insertAdjacentHTML('beforeend',
          `<div class="ws-history-more"><button type="button" class="secondary ws-mini-btn" data-load-more-summaries ${summaryLoading ? 'disabled' : ''}>${summaryLoading ? 'Loading…' : 'Load older analyses'}</button></div>`);
      }
    }

    if (reportList) {
      if (!selectedProjectId || !selectedSubId) {
        reportList.innerHTML = '<p class="hint">Create or select a project and subcontractor above to view exported report metadata.</p>';
      } else if (!visibleReports.length) {
        reportList.innerHTML = reportMetas.length
          ? '<p class="hint">No exported reports for the selected project and subcontractor.</p>'
          : '<p class="hint">No exported report metadata recorded yet.</p>';
      } else {
        reportList.innerHTML = visibleReports.map(r => {
          const projectName = projects.find(p => p.id === r.projectId)?.name || 'Unknown project';
          const subcontractorName = subcontractors.find(s => s.id === r.subId)?.name || 'Unknown subcontractor';
          return `<div class="ws-row">
            <div>
              <strong>${esc(r.filename)}</strong>
              <span class="ws-sub">${esc(projectName)} · ${esc(subcontractorName)}</span>
              <span class="ws-sub">${Math.round((r.reportSizeBytes || 0) / 1024)} KB · ${esc(r.pageCount)} pg · ${esc(formatVerdictLabel(r.verdict))}${r.ocrUsed ? ' · OCR' : ''}</span>
            </div>
            <span class="ws-sub">${esc(fmtDate(r.generatedAt))}</span>
          </div>`;
        }).join('');
      }
      if (reportHasMore || reportLoading) {
        reportList.insertAdjacentHTML('beforeend',
          `<div class="ws-history-more"><button type="button" class="secondary ws-mini-btn" data-load-more-reports ${reportLoading ? 'disabled' : ''}>${reportLoading ? 'Loading…' : 'Load older reports'}</button></div>`);
      }
    }

    if (reviewTaskList) {
      if (reviewTasksLoading) {
        reviewTaskList.innerHTML = '<p class="hint">Loading manual review tasks…</p>';
      } else if (!reviewTasks.length) {
        reviewTaskList.innerHTML = selectedProjectId
          ? '<p class="hint">No manual review tasks for this selection yet.</p>'
          : '<p class="hint">Select a project to view its manual review tasks.</p>';
      } else {
        const categoryLabels = {
          missing_document: 'Missing document',
          endorsement_review: 'Endorsement review',
          policy_dates: 'Policy dates',
          limits: 'Coverage limits',
          workers_compensation: "Workers' compensation",
          other: 'Other follow-up'
        };
        const statusLabels = {
          open: 'Open',
          in_review: 'In review',
          blocked: 'Blocked',
          resolved: 'Resolved'
        };
        reviewTaskList.innerHTML = reviewTasks.map(task => `<article class="ws-history-item">
          <div class="ws-history-heading">
            <div>
              <strong>${esc(task.title)}</strong>
              <span class="ws-sub">${esc(categoryLabels[task.category] || task.category)} · ${esc(task.priority)} priority</span>
            </div>
            <span class="ws-sub">${esc(fmtDate(task.createdAt))}</span>
          </div>
          <label class="ws-review-status">Status
            <select class="ws-inline-sel" data-review-task-status="${esc(task.id)}" ${isEditor ? '' : 'disabled'}>
              ${Object.entries(statusLabels).map(([value, label]) => `<option value="${value}"${task.status === value ? ' selected' : ''}>${label}</option>`).join('')}
            </select>
          </label>
        </article>`).join('');
      }
    }
  }

  async function refreshMembers() {
    const version = ++membersRefreshVersion;
    const expectedTenantId = currentTenant?.id || '';
    const client = activeClient;
    if (!client || !expectedTenantId || currentMembership?.role !== 'owner') {
      members = [];
      return;
    }
    try {
      const nextMembers = await client.listMembers(expectedTenantId);
      if (version !== membersRefreshVersion || currentTenant?.id !== expectedTenantId || activeClient !== client) return;
      members = nextMembers;
    } catch {
      if (version !== membersRefreshVersion || currentTenant?.id !== expectedTenantId || activeClient !== client) return;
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
    const setVal = (id, val) => { const el = $(id); if (el) el.value = val; };
    setVal('contract-source', enabled ? (profile.source || '') : '');
    setVal('contract-effective-date', enabled ? (profile.effectiveDate || '') : '');
    setVal('contract-gl-each', enabled ? String(profile.limits?.glEach ?? '') : '');
    setVal('contract-gl-aggregate', enabled ? String(profile.limits?.glAgg ?? '') : '');
    setVal('contract-umbrella', enabled ? String(profile.limits?.umb ?? 0) : '0');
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
  async function refreshReviewTasks() {
    if (!activeClient || !currentTenant || !selectedProjectId) {
      reviewTasks = [];
      reviewTasksLoading = false;
      return;
    }
    reviewTasksLoading = true;
    renderWorkspacePanels();
    try {
      reviewTasks = await activeClient.listReviewTasks(currentTenant.id, selectedProjectId, selectedSubId);
    } catch (err) {
      reviewTasks = [];
      setStatus('ws-msg', err.message || 'Could not load manual review tasks.', true);
    } finally {
      reviewTasksLoading = false;
      renderWorkspacePanels();
    }
  }

  async function refreshSubcontractors() {
    const version = ++subRefreshVersion;
    const client = activeClient;
    const expectedTenantId = currentTenant?.id || '';
    const expectedProjectId = selectedProjectId;
    if (!client || !expectedTenantId || !expectedProjectId) {
      subcontractors = [];
      reviewTasks = [];
      reviewTasksLoading = false;
      selectedSubId = '';
      renderWorkspacePanels();
      emit();
      return;
    }
    try {
      const nextSubs = await client.listSubcontractors(expectedTenantId, expectedProjectId);
      if (version !== subRefreshVersion || activeClient !== client || currentTenant?.id !== expectedTenantId || selectedProjectId !== expectedProjectId) {
        return;
      }
      subcontractors = nextSubs;
      if (!subcontractors.some(s => s.id === selectedSubId)) {
        selectedSubId = subcontractors[0]?.id || '';
      }
    } catch (err) {
      if (version !== subRefreshVersion || activeClient !== client || currentTenant?.id !== expectedTenantId || selectedProjectId !== expectedProjectId) {
        return;
      }
      setStatus('ws-msg', err.message || 'Could not load subcontractors.', true);
      subcontractors = [];
      selectedSubId = '';
    }
    await refreshReviewTasks();
    renderWorkspacePanels();
    emit();
  }

  async function loadMoreSummaries() {
    const client = activeClient;
    const expectedTenantId = currentTenant?.id || '';
    const expectedRefreshVersion = tenantRefreshVersion;
    if (!client || !expectedTenantId || !summaryHasMore || summaryLoading) return;
    summaryLoading = true;
    renderWorkspacePanels();
    try {
      const page = await client.listAnalysisSummaries(expectedTenantId, { pageSize: 20, cursor: summaryCursor, projectIds: currentMembership?.role === 'owner' ? null : projects.map(p => p.id) });
      if (expectedRefreshVersion !== tenantRefreshVersion || activeClient !== client || currentTenant?.id !== expectedTenantId) return;
      const existing = new Set(summaries.map(item => item.id));
      summaries.push(...page.items.filter(item => !existing.has(item.id)));
      summaries.sort((a, b) => tsMs(b.createdAt) - tsMs(a.createdAt) || String(b.id).localeCompare(String(a.id)));
      summaryCursor = page.nextCursor;
      summaryHasMore = Boolean(page.hasMore);
    } catch (err) {
      if (expectedRefreshVersion !== tenantRefreshVersion || activeClient !== client || currentTenant?.id !== expectedTenantId) return;
      setStatus('ws-msg', err.message || 'Could not load older analysis history.', true);
    } finally {
      if (expectedRefreshVersion === tenantRefreshVersion && activeClient === client && currentTenant?.id === expectedTenantId) {
        summaryLoading = false;
        renderWorkspacePanels();
      }
    }
  }

  async function loadMoreReportMetas() {
    const client = activeClient;
    const expectedTenantId = currentTenant?.id || '';
    const expectedRefreshVersion = tenantRefreshVersion;
    if (!client || !expectedTenantId || !reportHasMore || reportLoading) return;
    reportLoading = true;
    renderWorkspacePanels();
    try {
      const page = await client.listReportMetadata(expectedTenantId, { pageSize: 12, cursor: reportCursor, projectIds: currentMembership?.role === 'owner' ? null : projects.map(p => p.id) });
      if (expectedRefreshVersion !== tenantRefreshVersion || activeClient !== client || currentTenant?.id !== expectedTenantId) return;
      const existing = new Set(reportMetas.map(item => item.id));
      reportMetas.push(...page.items.filter(item => !existing.has(item.id)));
      reportMetas.sort((a, b) => tsMs(b.generatedAt) - tsMs(a.generatedAt) || String(b.id).localeCompare(String(a.id)));
      reportCursor = page.nextCursor;
      reportHasMore = Boolean(page.hasMore);
    } catch (err) {
      if (expectedRefreshVersion !== tenantRefreshVersion || activeClient !== client || currentTenant?.id !== expectedTenantId) return;
      setStatus('ws-msg', err.message || 'Could not load older report history.', true);
    } finally {
      if (expectedRefreshVersion === tenantRefreshVersion && activeClient === client && currentTenant?.id === expectedTenantId) {
        reportLoading = false;
        renderWorkspacePanels();
      }
    }
  }

  async function refreshTenantData({ preserveForm = false } = {}) {
    const version = ++tenantRefreshVersion;
    const client = activeClient;
    const expectedTenantId = currentTenant?.id || '';
    if (!client || !expectedTenantId) return;
    const isStale = () => version !== tenantRefreshVersion || activeClient !== client || currentTenant?.id !== expectedTenantId;
    try {
      const nextProjects = await client.listProjects(expectedTenantId);
      if (isStale()) return;
      projects = nextProjects;
      if (!projects.some(p => p.id === selectedProjectId)) {
        selectedProjectId = projects[0]?.id || '';
      }
      if (!preserveForm) applySelectedProjectContractProfile();
      const visibleProjectIds = currentMembership?.role === 'owner' ? null : projects.map(p => p.id);
      const summaryPage = await client.listAnalysisSummaries(expectedTenantId, { pageSize: 20, projectIds: visibleProjectIds });
      if (isStale()) return;
      const reportPage = await client.listReportMetadata(expectedTenantId, { pageSize: 12, projectIds: visibleProjectIds });
      if (isStale()) return;
      summaries = summaryPage.items;
      summaryCursor = summaryPage.nextCursor;
      summaryHasMore = Boolean(summaryPage.hasMore);
      reportMetas = reportPage.items;
      reportCursor = reportPage.nextCursor;
      reportHasMore = Boolean(reportPage.hasMore);
      summaries.sort((a, b) => tsMs(b.createdAt) - tsMs(a.createdAt) || String(b.id).localeCompare(String(a.id)));
      reportMetas.sort((a, b) => tsMs(b.generatedAt) - tsMs(a.generatedAt) || String(b.id).localeCompare(String(a.id)));
    } catch (err) {
      if (isStale()) return;
      setStatus('ws-msg', err.message || 'Could not load workspace data.', true);
    }
    if (isStale()) return;
    await refreshSubcontractors();
    if (isStale()) return;
    await refreshMembers();
  }

  function resetWorkspaceState() {
    workspaceLoadVersion += 1;
    tenantRefreshVersion += 1;
    subRefreshVersion += 1;
    membersRefreshVersion += 1;
    currentTenant = null;
    currentMembership = null;
    projects = [];
    subcontractors = [];
    members = [];
    summaries = [];
    summaryCursor = null;
    summaryHasMore = false;
    summaryLoading = false;
    reportMetas = [];
    reportCursor = null;
    reportHasMore = false;
    reportLoading = false;
    reviewTasks = [];
    reviewTasksLoading = false;
    selectedProjectId = '';
    selectedSubId = '';
    lastSavedSummaryId = '';
  }

  async function loadDefaultOrSavedWorkspace(overrideTenantId = '') {
    resetWorkspaceState();
    const version = workspaceLoadVersion;
    const client = activeClient;
    const user = authState.user;
    const isStale = () => version !== workspaceLoadVersion || activeClient !== client || authState.user !== user;

    if (!client || !user) {
      renderDashboardHeader();
      renderWorkspacePanels();
      emit();
      return;
    }

    const storageKey = `subproof_active_tenant_${user.uid}`;
    let targetTid = overrideTenantId;
    if (!targetTid) {
      try { targetTid = localStorage.getItem(storageKey) || ''; } catch { targetTid = ''; }
    }
    if (targetTid && isValidId(targetTid)) {
      try {
        const loaded = await client.loadWorkspace(targetTid);
        if (isStale()) return;
        if (loaded) {
          currentTenant = loaded.tenant;
          currentMembership = loaded.membership;
          try { localStorage.setItem(storageKey, targetTid); } catch { /* ignore */ }
          renderDashboardHeader();
          await refreshTenantData();
          return;
        }
      } catch {
        if (isStale()) return;
        // Fall through to default workspace bootstrap
      }
    }

    if (isStale()) return;
    if (overrideTenantId) {
      setStatus('ws-msg', `No active membership found for workspace "${overrideTenantId}".`, true);
      renderDashboardHeader();
      renderWorkspacePanels();
      return;
    }

    try {
      const wsName = authState.mode === 'demo' ? 'Local Demo Workspace' : 'My Workspace';
      const loaded = await client.ensureDefaultWorkspace(wsName);
      if (isStale()) return;
      if (loaded) {
        currentTenant = loaded.tenant;
        currentMembership = loaded.membership;
        try { localStorage.setItem(storageKey, loaded.tenant.id); } catch { /* ignore */ }
        setStatus('ws-msg', '');
        renderDashboardHeader();
        await refreshTenantData();
      }
    } catch (err) {
      if (isStale()) return;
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
    firebaseConnectVersion += 1;
    if (unsubAuth) {
      unsubAuth();
      unsubAuth = null;
    }
    authState = reduceAuthState(authState, { type: 'ENTER_DEMO', reason });
    activeClient = createDemoClientFn(authState.user);
    applyRouting();
    loadDefaultOrSavedWorkspace();
  }

  async function connectFirebase() {
    const version = ++firebaseConnectVersion;
    firebaseUnavailableReason = '';
    try {
      const client = await initFirebaseFn();
      if (version !== firebaseConnectVersion || authState.mode === 'demo') return;
      fbClient = client;
      activeClient = fbClient;
      if (fbClient.offline) {
        firebaseUnavailableReason = 'Firestore reported offline mode. You can still try signing in or use Local Demo Mode.';
      }
      if (unsubAuth) unsubAuth();
      unsubAuth = fbClient.subscribeAuth(async user => {
        if (version !== firebaseConnectVersion || authState.mode === 'demo') return;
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
      if (version !== firebaseConnectVersion || authState.mode === 'demo') return;
      firebaseUnavailableReason = err?.message || 'Unable to connect to Firebase.';
      authState = reduceAuthState(authState, { type: 'AUTH_USER', user: null });
      applyRouting();
    }
  }

  function bindUiEvents() {
    const authTabs = ['login', 'signup', 'reset'];
    authTabs.forEach((tab, idx) => {
      const btn = $(`tab-${tab}`);
      if (!btn) return;
      btn.addEventListener('click', () => setAuthTab(tab, true));
      btn.addEventListener('keydown', e => {
        let nextIdx = -1;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % authTabs.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + authTabs.length) % authTabs.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = authTabs.length - 1;
        if (nextIdx === -1) return;
        e.preventDefault();
        const nextTab = authTabs[nextIdx];
        setAuthTab(nextTab, true);
        const nextBtn = $(`tab-${nextTab}`);
        if (nextBtn && typeof nextBtn.focus === 'function') nextBtn.focus();
      });
    });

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
        const client = fbClient;
        if (!client || authState.mode !== 'firebase') return;
        const connectVersion = firebaseConnectVersion;
        try {
          const user = await client.refreshUser();
          if (connectVersion !== firebaseConnectVersion || authState.mode !== 'firebase') return;
          authState = reduceAuthState(authState, { type: 'AUTH_USER', user });
          renderDashboardHeader();
          if (user?.emailVerified) {
            setStatus('ws-msg', 'Email verified! Setting up your cloud workspace…');
            await loadDefaultOrSavedWorkspace();
          } else {
            setStatus('ws-msg', 'Email is still not verified. Click the link in your email first.', true);
          }
        } catch (err) {
          if (connectVersion !== firebaseConnectVersion || authState.mode !== 'firebase') return;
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

    const summaryListEl = $('ws-summaries-list');
    if (summaryListEl) {
      summaryListEl.addEventListener('click', event => {
        if (event.target.closest('[data-load-more-summaries]')) loadMoreSummaries();
      });
    }

    const reportListEl = $('ws-reports-list');
    if (reportListEl) {
      reportListEl.addEventListener('click', event => {
        if (event.target.closest('[data-load-more-reports]')) loadMoreReportMetas();
      });
    }

    const subSel = $('ws-sub-select');
    if (subSel) {
      subSel.addEventListener('change', async () => {
        selectedSubId = subSel.value;
        lastSavedSummaryId = '';
        await refreshReviewTasks();
        renderWorkspacePanels();
        emit();
      });
    }

    const reviewTaskForm = $('ws-review-task-form');
    if (reviewTaskForm) {
      reviewTaskForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (!currentTenant || !selectedProjectId || !selectedSubId || !activeClient) {
          setStatus('ws-msg', 'Select a project and subcontractor before adding a review task.', true);
          return;
        }
        const title = $('ws-review-task-title').value.trim();
        const category = $('ws-review-task-category').value;
        const priority = $('ws-review-task-priority').value;
        if (!title) return;
        const submit = $('ws-review-task-submit');
        if (submit) submit.disabled = true;
        try {
          await activeClient.createReviewTask(currentTenant.id, selectedProjectId, selectedSubId, { title, category, priority });
          reviewTaskForm.reset();
          $('ws-review-task-priority').value = 'normal';
          await refreshReviewTasks();
          setStatus('ws-msg', 'Manual review task added.');
        } catch (err) {
          setStatus('ws-msg', err.message || 'Could not add manual review task.', true);
        } finally {
          renderWorkspacePanels();
        }
      });
    }

    const reviewTaskList = $('ws-review-task-list');
    if (reviewTaskList) {
      reviewTaskList.addEventListener('change', async event => {
        const select = event.target.closest('[data-review-task-status]');
        if (!select || !currentTenant || !selectedProjectId || !activeClient) return;
        const taskId = select.getAttribute('data-review-task-status');
        select.disabled = true;
        try {
          await activeClient.updateReviewTask(currentTenant.id, selectedProjectId, taskId, { status: select.value });
          await refreshReviewTasks();
          setStatus('ws-msg', 'Review task status updated.');
        } catch (err) {
          setStatus('ws-msg', err.message || 'Could not update review task.', true);
          await refreshReviewTasks();
        }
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
        const btn = typeof switchForm.querySelector === 'function' ? switchForm.querySelector('button[type="submit"]') : null;
        if (btn) btn.disabled = true;
        setStatus('ws-msg', `Opening workspace "${tid}"…`);
        try {
          await loadDefaultOrSavedWorkspace(tid);
        } finally {
          if (btn) btn.disabled = false;
        }
      });
    }

    const homeBtn = $('ws-home-btn');
    if (homeBtn) {
      homeBtn.addEventListener('click', async () => {
        if (!authState.user?.uid) return;
        const ownTid = deriveDefaultTenantId(authState.user.uid);
        $('ws-switch-input').value = '';
        await loadDefaultOrSavedWorkspace(ownTid);
      });
    }

    const projForm = $('ws-project-create-form');
    if (projForm) {
      projForm.addEventListener('submit', async e => {
        e.preventDefault();
        const client = activeClient;
        const expectedTenantId = currentTenant?.id || '';
        if (!expectedTenantId || !client) return;
        const name = $('ws-project-name').value.trim();
        if (!name) {
          setStatus('ws-msg', 'Enter a project name.', true);
          return;
        }
        const projBtn = $('ws-project-create-btn');
        if (projBtn) projBtn.disabled = true;
        const job = typeof getJobMeta === 'function' ? getJobMeta() : { state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' };
        try {
          const created = await client.createProject(expectedTenantId, {
            name,
            state: job.state,
            trade: job.trade,
            valueBand: job.value,
            tier: job.tier,
            contractProfile: job.contractProfile
          });
          if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
          $('ws-project-name').value = '';
          selectedProjectId = created.id;
          selectedSubId = '';
          lastSavedSummaryId = '';
          setStatus('ws-msg', `Project "${created.name}" created. Next step: add a subcontractor.`);
          await refreshTenantData();
        } catch (err) {
          if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
          setStatus('ws-msg', err.message || 'Could not create project.', true);
        } finally {
          if (projBtn) projBtn.disabled = !currentTenant || !(
            (currentMembership?.role === 'owner' || currentMembership?.role === 'member') &&
            (authState.mode === 'demo' || authState.user?.emailVerified)
          );
        }
      });
    }

    const demoSelect = $('demo-sample-select');
    if (demoSelect && !demoSelect.options.length) {
      demoSelect.innerHTML = SYNTHETIC_SAMPLES
        .map(s => `<option value="${esc(s.id)}">${esc(s.label)}</option>`)
        .join('');
    }

    const seedDemoBtn = $('ws-seed-demo-btn');
    if (seedDemoBtn) {
      seedDemoBtn.addEventListener('click', async () => {
        const client = activeClient;
        const expectedTenantId = currentTenant?.id || '';
        if (authState.mode !== 'demo' || !client || !expectedTenantId) {
          setStatus('ws-msg', 'Fictional demo seeding is only available in Local Demo Mode.', true);
          return;
        }
        seedDemoBtn.disabled = true;
        try {
          const outcome = await seedSyntheticDemo(client, expectedTenantId);
          if (activeClient !== client || currentTenant?.id !== expectedTenantId || authState.mode !== 'demo') return;
          selectedProjectId = outcome.project.id;
          selectedSubId = outcome.subcontractors[0]?.id || '';
          lastSavedSummaryId = '';
          await refreshTenantData();
          if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
          setStatus('ws-msg', outcome.seeded
            ? `Loaded fictional demo project "${outcome.project.name}" with ${outcome.subcontractors.length} fictional subcontractors and minimized summaries (Local Demo only).`
            : `Fictional demo project "${outcome.project.name}" is already loaded.`);
        } catch (err) {
          if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
          setStatus('ws-msg', err?.message || 'Could not load fictional demo workspace.', true);
        } finally {
          seedDemoBtn.disabled = false;
        }
      });
    }

    const saveContractBtn = $('ws-save-contract-btn');
    if (saveContractBtn) {
      saveContractBtn.addEventListener('click', async () => {
        const client = activeClient;
        const expectedTenantId = currentTenant?.id || '';
        const expectedProjectId = selectedProjectId;
        if (!expectedTenantId || !expectedProjectId || !client) {
          setStatus('ws-msg', 'Select a project before saving contract requirements.', true);
          return;
        }
        const job = typeof getJobMeta === 'function' ? getJobMeta() : null;
        let profile = null;
        try {
          profile = buildContractProfilePayload(job?.contractProfile || null);
        } catch (validationErr) {
          setStatus('ws-msg', validationErr.message || 'Check your contract requirement entries before saving.', true);
          return;
        }
        saveContractBtn.disabled = true;
        try {
          const updated = await client.saveProjectContractRequirements(expectedTenantId, expectedProjectId, profile);
          if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
          projects = projects.map(p => p.id === updated.id ? updated : p);
          if (selectedProjectId === expectedProjectId) applySelectedProjectContractProfile();
          setStatus('ws-msg', profile
            ? 'Contract requirements saved to this project. They will be restored when you reopen it.'
            : 'Saved contract requirements cleared from this project.');
          renderWorkspacePanels();
          emit();
        } catch (err) {
          if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
          setStatus('ws-msg', err.message || 'Could not save project contract requirements.', true);
        } finally {
          if (saveContractBtn) saveContractBtn.disabled = !selectedProjectId || !(
            (currentMembership?.role === 'owner' || currentMembership?.role === 'member') &&
            (authState.mode === 'demo' || authState.user?.emailVerified)
          );
        }
      });
    }
    const subForm = $('ws-sub-create-form');
    if (subForm) {
      subForm.addEventListener('submit', async e => {
        e.preventDefault();
        const client = activeClient;
        const expectedTenantId = currentTenant?.id || '';
        const expectedProjectId = selectedProjectId;
        if (!expectedTenantId || !expectedProjectId || !client) return;
        const name = $('ws-sub-name').value.trim();
        if (!name) {
          setStatus('ws-msg', 'Enter a subcontractor name.', true);
          return;
        }
        const subBtn = $('ws-sub-create-btn');
        if (subBtn) subBtn.disabled = true;
        const job = typeof getJobMeta === 'function' ? getJobMeta() : { trade: 'Roofing', tier: 'p' };
        try {
          const created = await client.createSubcontractor(expectedTenantId, expectedProjectId, {
            name,
            trade: job.trade,
            tier: job.tier
          });
          if (activeClient !== client || currentTenant?.id !== expectedTenantId || selectedProjectId !== expectedProjectId) return;
          $('ws-sub-name').value = '';
          selectedSubId = created.id;
          lastSavedSummaryId = '';
          setStatus('ws-msg', `Subcontractor "${created.name}" added. Review Job settings below, then select a local PDF to analyse.`);
          await refreshSubcontractors();
        } catch (err) {
          if (activeClient !== client || currentTenant?.id !== expectedTenantId || selectedProjectId !== expectedProjectId) return;
          setStatus('ws-msg', err.message || 'Could not add subcontractor.', true);
        } finally {
          if (subBtn) subBtn.disabled = !selectedProjectId || !(
            (currentMembership?.role === 'owner' || currentMembership?.role === 'member') &&
            (authState.mode === 'demo' || authState.user?.emailVerified)
          );
        }
      });
    }

    const memberForm = $('ws-member-add-form');
    if (memberForm) {
      memberForm.addEventListener('submit', async e => {
        e.preventDefault();
        const client = activeClient;
        const expectedTenantId = currentTenant?.id || '';
        if (!expectedTenantId || !client) return;
        const userId = $('ws-member-uid').value.trim();
        if (!userId) {
          setStatus('ws-msg', 'Enter a member Firebase UID.', true);
          return;
        }
        const email = $('ws-member-email').value.trim();
        const displayName = $('ws-member-name').value.trim();
        const role = $('ws-member-role').value;
        const btn = typeof memberForm.querySelector === 'function' ? memberForm.querySelector('button[type="submit"]') : null;
        if (btn) btn.disabled = true;
        try {
          await client.addMember(expectedTenantId, { userId, email, displayName, role });
          if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
          $('ws-member-uid').value = '';
          $('ws-member-email').value = '';
          $('ws-member-name').value = '';
          setStatus('ws-msg', `Added member ${userId} as ${role}.`);
          await refreshMembers();
        } catch (err) {
          if (activeClient !== client || currentTenant?.id !== expectedTenantId) return;
          setStatus('ws-msg', err.message || 'Could not add member.', true);
        } finally {
          if (btn) btn.disabled = false;
        }
      });
    }
  }

  async function saveSummary({ result, job, pageCount, pagesProcessed, truncated, ocrUsed, ocrConfidence }) {
    const client = activeClient;
    const expectedTenantId = currentTenant?.id || '';
    const expectedProjectId = selectedProjectId;
    const expectedSubId = selectedSubId;
    if (!client || !expectedTenantId || !expectedProjectId || !expectedSubId) {
      throw new Error('Select a project and subcontractor in Workspace first.');
    }
    const saved = await client.saveAnalysisSummary({
      tenantId: expectedTenantId,
      projectId: expectedProjectId,
      subId: expectedSubId,
      result,
      job,
      pageCount,
      pagesProcessed,
      truncated,
      ocrUsed,
      ocrConfidence
    });
    if (activeClient === client && currentTenant?.id === expectedTenantId) {
      if (selectedProjectId === expectedProjectId && selectedSubId === expectedSubId) {
        lastSavedSummaryId = saved.id;
      }
      await refreshTenantData({ preserveForm: true });
    }
    return saved;
  }

  async function saveReportMeta({ filename, reportSizeBytes, pageCount, ocrUsed, verdict, summaryId }) {
    const client = activeClient;
    const expectedTenantId = currentTenant?.id || '';
    const expectedProjectId = selectedProjectId;
    const expectedSubId = selectedSubId;
    if (!client || !expectedTenantId || !expectedProjectId || !expectedSubId) {
      return null;
    }
    // Honor an explicit empty summaryId so an unsaved certificate report never inherits a prior analysis summary ID.
    const resolvedSummaryId = summaryId !== undefined ? (summaryId || '') : (lastSavedSummaryId || '');
    const saved = await client.saveReportMetadata({
      tenantId: expectedTenantId,
      projectId: expectedProjectId,
      subId: expectedSubId,
      summaryId: resolvedSummaryId,
      filename,
      reportSizeBytes,
      pageCount,
      ocrUsed,
      verdict
    });
    if (activeClient === client && currentTenant?.id === expectedTenantId) {
      await refreshTenantData({ preserveForm: true });
    }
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
