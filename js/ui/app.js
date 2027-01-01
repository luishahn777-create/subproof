import { fromText } from '../engine/extract.js';
import { build } from '../engine/requirements.js';
import { run } from '../engine/compare.js';
import { buildReviewChecklistText, render } from '../report/render.js';
import { downloadReportPdf } from '../report/pdf-export.js';
import { extractFromFile } from '../io/pdf.js';
import { validatePdfFile, sanitizePdfFilename } from '../io/file-security.js';
import { DEFAULT_MAX_OCR_PAGES, needsOcr, markOcrCert } from '../io/ocr-core.js';
import { runOcrOnFile } from '../io/ocr.js';
import { evaluateSyntheticSample } from '../cloud/synthetic-demo.js';
import { createWorkspaceController } from './workspace.js';
import { initSupportPanel } from './support.js';

const $ = id => document.getElementById(id);
const fileInput = $('file'), button = $('analyse'), out = $('out'), hint = $('hint');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const DEFAULT_HINT = 'Text-based or scanned PDF (max 15 MB, up to 50 pages; local OCR up to 10 pages). Nothing leaves the browser.';

let activeOcrController = null;
let activePdfController = null;
let activeRunId = 0;
let lastValidatedFile = null;
let activeAnalysisState = null;
let lastAnalysisDiag = null;

function canEnableAnalyse() {
  return Boolean(lastValidatedFile && fileInput.files.length > 0 && fileInput.files[0] === lastValidatedFile);
}

function cancelActiveOcr() {
  if (activeOcrController) {
    const c = activeOcrController;
    activeOcrController = null;
    c.abort();
  }
}

function cancelActiveAnalysis() {
  activeRunId += 1;
  cancelActiveOcr();
  if (activePdfController) {
    const c = activePdfController;
    activePdfController = null;
    c.abort();
  }
  fileInput.disabled = false;
  button.disabled = !canEnableAnalyse();
}

function getContractProfile() {
  if (!$('contract-profile-enabled')?.checked) return null;
  const number = id => $(id)?.value === '' ? '' : Number($(id).value);
  const endorsements = ['ai', 'ai_umb', 'wos', 'pnc', 'notice', 'wc', 'co', 'ppa']
    .filter(id => $(`contract-${id}`)?.checked);
  return {
    enabled: true,
    source: $('contract-source')?.value || '',
    effectiveDate: $('contract-effective-date')?.value || null,
    limits: {
      glEach: number('contract-gl-each'),
      glAgg: number('contract-gl-aggregate'),
      umb: number('contract-umbrella')
    },
    endorsements
  };
}

function getJobMeta() {
  const valueEl = $('value');
  const tierEl = $('tier');
  return {
    state: $('state').value,
    trade: $('trade').value,
    value: valueEl.value,
    tier: tierEl.value,
    valueLabel: valueEl.options[valueEl.selectedIndex]?.text || valueEl.value,
    tierLabel: tierEl.options[tierEl.selectedIndex]?.text || tierEl.value,
    contractProfile: getContractProfile()
  };
}

function jobFingerprint(job) {
  return JSON.stringify({
    state: job?.state || '',
    trade: job?.trade || '',
    value: job?.value || '',
    tier: job?.tier || '',
    contractProfile: job?.contractProfile
      ? {
          enabled: true,
          source: String(job.contractProfile.source || '').trim(),
          effectiveDate: job.contractProfile.effectiveDate || null,
          limits: job.contractProfile.limits || {},
          endorsements: [...(job.contractProfile.endorsements || [])].sort()
        }
      : null
  });
}

function targetFingerprint(ctx) {
  return `${ctx?.tenantId || ''}|${ctx?.projectId || ''}|${ctx?.subId || ''}`;
}

function updateStaleBanner() {
  const banner = document.getElementById('stale-banner');
  if (!banner || !activeAnalysisState) return;
  const currentJobFp = jobFingerprint(getJobMeta());
  const currentTargetFp = targetFingerprint(workspace.getContext());
  const jobChanged = currentJobFp !== activeAnalysisState.jobFp;
  const targetChanged = Boolean(activeAnalysisState.targetFp && currentTargetFp !== activeAnalysisState.targetFp && currentTargetFp !== '||');
  if (jobChanged) {
    banner.textContent = 'Job or contract requirements changed since this analysis ran. Click Analyse again before saving a summary or exporting.';
    banner.hidden = false;
  } else if (targetChanged) {
    banner.textContent = 'Selected project or subcontractor changed since this analysis ran. Verify the target or click Analyse again before saving.';
    banner.hidden = false;
  } else {
    banner.hidden = true;
    banner.textContent = '';
  }
}

async function copyTextLocally(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  if (!ok) throw new Error('Clipboard permission was denied by the browser.');
}

const contractToggle = $('contract-profile-enabled');
if (contractToggle) {
  contractToggle.addEventListener('change', () => {
    const fields = $('contract-profile-fields');
    if (fields) fields.open = contractToggle.checked;
    updateStaleBanner();
  });
}

const JOB_CONTROL_IDS = [
  'state', 'trade', 'value', 'tier',
  'contract-source', 'contract-effective-date',
  'contract-gl-each', 'contract-gl-aggregate', 'contract-umbrella',
  'contract-ai', 'contract-ai_umb', 'contract-wos', 'contract-pnc',
  'contract-notice', 'contract-wc', 'contract-co', 'contract-ppa'
];
for (const id of JOB_CONTROL_IDS) {
  const el = $(id);
  if (!el) continue;
  el.addEventListener('change', updateStaleBanner);
  if (el.tagName === 'INPUT' && (el.type === 'text' || el.type === 'number' || el.type === 'date')) {
    el.addEventListener('input', updateStaleBanner);
  }
}

const workspace = createWorkspaceController({ getJobMeta });
workspace.onChange(() => updateStaleBanner());
workspace.start();

initSupportPanel({
  getContext: () => {
    const ctx = workspace.getContext();
    return {
      mode: ctx.mode,
      view: ctx.view,
      role: ctx.role || 'none',
      lastAnalysis: lastAnalysisDiag,
      browserSummary: typeof navigator !== 'undefined' ? navigator.userAgent : ''
    };
  }
});

function applyJobMetaToForm(job) {
  if (!job) return;
  for (const [id, val] of [['state', job.state], ['trade', job.trade], ['value', job.value], ['tier', job.tier]]) {
    const el = $(id);
    if (el && val !== undefined && val !== null) el.value = val;
  }
  const cp = job.contractProfile;
  const enabled = Boolean(cp?.enabled);
  const toggle = $('contract-profile-enabled');
  if (toggle) toggle.checked = enabled;
  const fields = $('contract-profile-fields');
  if (fields) fields.open = enabled;
  const setVal = (id, val) => { const el = $(id); if (el) el.value = val; };
  setVal('contract-source', enabled ? (cp.source || '') : '');
  setVal('contract-effective-date', enabled ? (cp.effectiveDate || '') : '');
  setVal('contract-gl-each', enabled ? String(cp.limits?.glEach ?? '') : '');
  setVal('contract-gl-aggregate', enabled ? String(cp.limits?.glAgg ?? '') : '');
  setVal('contract-umbrella', enabled ? String(cp.limits?.umb ?? 0) : '0');
  const endorsed = enabled && Array.isArray(cp.endorsements) ? cp.endorsements : [];
  for (const id of ['ai', 'ai_umb', 'wos', 'pnc', 'notice', 'wc', 'co', 'ppa']) {
    const cb = $(`contract-${id}`);
    if (cb) cb.checked = endorsed.includes(id);
  }
}

const runSampleBtn = $('demo-run-sample-btn');
if (runSampleBtn) {
  runSampleBtn.addEventListener('click', () => {
    const ctx = workspace.getContext();
    if (ctx.mode !== 'demo') return;
    cancelActiveAnalysis();
    const sampleId = $('demo-sample-select')?.value;
    const evaluated = evaluateSyntheticSample(sampleId);
    applyJobMetaToForm(evaluated.job);
    out.hidden = false;
    renderResultView({
      result: evaluated.result,
      text: evaluated.extracted.text,
      file: { name: evaluated.sample.filename },
      extracted: evaluated.extracted,
      job: evaluated.job,
      ocrUsed: false,
      ocrConfidence: null,
      ocrTruncated: false,
      syntheticNote: evaluated.sample.note
    });
  });
}

function renderResultView({ result, text, file, extracted, job, ocrUsed, ocrConfidence, ocrTruncated, syntheticNote = '' }) {
  const safeFilename = sanitizePdfFilename(file.name);
  const truncNote = extracted.truncated
    ? `<div class="disc"><b>Processing limit reached:</b> ${
        ocrTruncated
          ? `Local OCR processed only the first ${extracted.pagesProcessed} of ${extracted.pageCount} pages. Additional pages were not checked.`
          : `Only the first ${extracted.pagesProcessed} of ${extracted.pageCount} pages were analysed. Additional pages were not checked.`
      }</div>`
    : '';
  const ocrBanner = ocrUsed
    ? `<div class="ocr-note"><b>Local OCR used:</b> Text was recognized in your browser across ${extracted.pagesProcessed} page(s)${
        ocrConfidence !== null && ocrConfidence !== undefined ? ` (average confidence ${ocrConfidence}%)` : ''
      }. All OCR-derived fields are marked <b>inferred</b> / <b>needs review</b> and must be checked against the original scanned document.</div>`
    : '';
  const textLabel = syntheticNote
    ? 'Synthetic certificate fixture text (not an uploaded PDF)'
    : ocrUsed
      ? `OCR-recognized text (${extracted.pagesProcessed} of ${extracted.pageCount} pages)`
      : `Extracted text (${extracted.pagesProcessed} of ${extracted.pageCount} pages)`;

  const syntheticBanner = syntheticNote
    ? `<div class="demo-sample-note"><b>Fictional synthetic demo certificate:</b> ${esc(syntheticNote)}</div>`
    : '';

  out.innerHTML =
    '<div class="card">' +
      '<div id="stale-banner" class="stale-note" role="alert" hidden></div>' +
      syntheticBanner +
      ocrBanner +
      truncNote +
      render(result) +
      '<div class="actions">' +
        '<button type="button" id="download-pdf" class="secondary">Download PDF report</button>' +
        '<button type="button" id="copy-checklist" class="secondary">Copy review checklist</button>' +
        '<button type="button" id="save-summary" class="secondary">Save summary to workspace</button>' +
      '</div>' +
      '<p class="hint" id="export-status" role="status" aria-live="polite" hidden></p>' +
    '</div>' +
    '<div class="card"><h2>' + esc(textLabel) + '</h2><pre>' + esc(text) + '</pre></div>';

  lastAnalysisDiag = {
    verdict: result?.verdict || 'none',
    basis: result?.requirements?.basis || 'illustrative_example',
    ocrUsed: Boolean(ocrUsed),
    pagesProcessed: Number(extracted?.pagesProcessed || 0)
  };
  activeAnalysisState = {
    jobFp: jobFingerprint(job),
    targetFp: targetFingerprint(workspace.getContext()),
    savedSummaryId: '',
    savedSummaryTargetFp: ''
  };
  updateStaleBanner();

  const saveBtn = document.getElementById('save-summary');
  const dlBtn = document.getElementById('download-pdf');
  const copyBtn = document.getElementById('copy-checklist');
  const exportStatus = document.getElementById('export-status');

  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      exportStatus.hidden = false;
      try {
        const checklist = buildReviewChecklistText(result, {
          filename: safeFilename,
          job,
          ocrUsed
        });
        await copyTextLocally(checklist);
        exportStatus.textContent = 'Copied plain-text review checklist to clipboard (no data left your browser).';
      } catch (err) {
        exportStatus.textContent = 'Could not copy review checklist: ' + (err?.message || 'unknown error');
      }
    });
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', async () => {
      const analysisRef = activeAnalysisState;
      if (!analysisRef) return;
      const ctx = workspace.getContext();
      const startTargetFp = targetFingerprint(ctx);
      exportStatus.hidden = false;
      if (jobFingerprint(getJobMeta()) !== analysisRef.jobFp) {
        exportStatus.textContent = 'Job or contract requirements changed. Click Analyse again before saving a summary.';
        return;
      }
      if (!ctx.projectId || !ctx.subId) {
        exportStatus.textContent = 'Create or select a project and subcontractor in Workspace above before saving a summary.';
        return;
      }
      if (!ctx.canWrite) {
        exportStatus.textContent = 'Read-only or unverified account cannot save workspace summaries.';
        return;
      }
      const destLabel = ctx.mode === 'demo' ? 'Local Demo (this browser only)' : 'Firebase cloud';
      saveBtn.disabled = true;
      exportStatus.textContent = `Saving minimized summary to ${destLabel} (no PDF/OCR text)…`;
      try {
        const saved = await workspace.saveSummary({
          result,
          job,
          pageCount: extracted.pageCount,
          pagesProcessed: extracted.pagesProcessed,
          truncated: extracted.truncated,
          ocrUsed,
          ocrConfidence
        });
        if (activeAnalysisState !== analysisRef) return;
        analysisRef.savedSummaryId = saved.id;
        analysisRef.savedSummaryTargetFp = startTargetFp;
        analysisRef.targetFp = startTargetFp;
        updateStaleBanner();
        exportStatus.textContent = `Saved summary ${saved.id} to ${destLabel} (verdict & metrics only; original PDF/text stayed in browser).`;
      } catch (err) {
        if (activeAnalysisState !== analysisRef) return;
        exportStatus.textContent = 'Could not save summary: ' + (err?.message || 'unknown error');
      } finally {
        if (activeAnalysisState === analysisRef) saveBtn.disabled = false;
      }
    });
  }

  if (dlBtn) {
    dlBtn.addEventListener('click', async () => {
      const analysisRef = activeAnalysisState;
      if (!analysisRef) return;
      dlBtn.disabled = true;
      exportStatus.hidden = false;
      exportStatus.textContent = 'Generating PDF report locally…';
      try {
        const info = await downloadReportPdf(result, {
          filename: safeFilename,
          generatedAt: new Date(),
          job,
          pageCount: extracted.pageCount,
          pagesProcessed: extracted.pagesProcessed,
          truncated: extracted.truncated,
          ocrUsed,
          ocrConfidence
        });
        if (activeAnalysisState !== analysisRef) return;
        let msg = `Downloaded ${info.filename} (${info.pageCount} page${info.pageCount === 1 ? '' : 's'}, ${Math.round(info.byteLength / 1024)} KB).`;
        const ctx = workspace.getContext();
        const currentTargetFp = targetFingerprint(ctx);
        const matchingSummaryId = analysisRef.savedSummaryTargetFp === currentTargetFp
          ? analysisRef.savedSummaryId
          : '';
        if (ctx.projectId && ctx.subId && ctx.canWrite && jobFingerprint(getJobMeta()) === analysisRef.jobFp) {
          const destLabel = ctx.mode === 'demo' ? 'Local Demo (this browser only)' : 'Firebase cloud';
          try {
            await workspace.saveReportMeta({
              filename: info.filename,
              reportSizeBytes: info.byteLength,
              pageCount: info.pageCount,
              ocrUsed,
              verdict: result.verdict,
              summaryId: matchingSummaryId
            });
            if (activeAnalysisState !== analysisRef) return;
            msg += ` Report metadata saved to ${destLabel} (no PDF bytes stored).`;
          } catch (metaErr) {
            if (activeAnalysisState !== analysisRef) return;
            msg += ` Report downloaded, but metadata could not be saved: ${metaErr?.message || 'unknown error'}`;
          }
        } else if (ctx.projectId && ctx.subId && ctx.canWrite) {
          msg += ' Report downloaded without saving metadata because job settings changed since analysis.';
        }
        exportStatus.textContent = msg;
      } catch (err) {
        if (activeAnalysisState !== analysisRef) return;
        exportStatus.textContent = 'Could not generate PDF report: ' + (err && err.message ? err.message : 'unknown error');
      } finally {
        if (activeAnalysisState === analysisRef) dlBtn.disabled = false;
      }
    });
  }
}

function showOcrPrompt(file, extracted, coverage) {
  const capNote = extracted.pageCount > DEFAULT_MAX_OCR_PAGES
    ? ` Only the first ${DEFAULT_MAX_OCR_PAGES} of ${extracted.pageCount} pages will be OCR’d locally.`
    : '';
  const detail = coverage.reason === 'no_text_layer'
    ? 'No embedded text layer was found in this PDF.'
    : `Only ${coverage.chars} non-space character(s) (${coverage.alnum} alphanumeric) were found in the embedded text layer.`;
  out.innerHTML =
    '<div class="card">' +
      '<div class="ocr-note"><b>Scanned or image-only PDF detected.</b> ' + esc(detail) +
        ' You can run local OCR in your browser using Tesseract.js (nothing leaves your device).' + esc(capNote) +
        ' OCR results are always marked <b>inferred / needs review</b>.</div>' +
      '<div class="actions">' +
        '<button type="button" id="run-ocr">Run local OCR (stays in browser)</button>' +
      '</div>' +
    '</div>';

  const ocrBtn = document.getElementById('run-ocr');
  if (ocrBtn) {
    ocrBtn.addEventListener('click', () => startLocalOcr(file));
  }
}

function showOcrCancelled(file) {
  activeAnalysisState = null;
  out.innerHTML =
    '<div class="card">' +
      '<div class="disc">Local OCR cancelled. No document left your browser.</div>' +
      '<div class="actions"><button type="button" id="retry-ocr" class="secondary">Retry local OCR</button></div>' +
    '</div>';
  const retry = document.getElementById('retry-ocr');
  if (retry) retry.addEventListener('click', () => startLocalOcr(file));
}

async function startLocalOcr(file) {
  if (!lastValidatedFile || file !== lastValidatedFile) {
    out.innerHTML = '<div class="card"><div class="disc">Select and validate a PDF file before running local OCR.</div></div>';
    return;
  }
  cancelActiveAnalysis();
  const runId = ++activeRunId;
  const startJob = getJobMeta();
  const controller = new AbortController();
  activeOcrController = controller;
  activeAnalysisState = null;
  button.disabled = true;
  fileInput.disabled = true;

  out.innerHTML =
    '<div class="card">' +
      '<p class="hint" id="progress" role="status" aria-live="polite">Loading local OCR engine…</p>' +
      '<div class="prog" role="progressbar" aria-label="Local OCR progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="2" id="prog-wrap"><div id="prog-bar" style="width:2%"></div></div>' +
      '<div class="actions">' +
        '<button type="button" id="cancel-ocr" class="danger">Cancel OCR</button>' +
      '</div>' +
    '</div>';

  const cancelBtn = document.getElementById('cancel-ocr');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      if (runId !== activeRunId) return;
      cancelBtn.disabled = true;
      cancelBtn.textContent = 'Cancelling…';
      // Invalidate this run immediately so UI recovers even if WASM worker startup is slow.
      activeRunId += 1;
      if (activeOcrController === controller) activeOcrController = null;
      controller.abort();
      fileInput.disabled = false;
      button.disabled = !canEnableAnalyse();
      showOcrCancelled(file);
    });
  }

  const updateProgress = ({ phase, page, total, pageProgress }) => {
    if (runId !== activeRunId || controller.signal.aborted) return;
    const el = document.getElementById('progress');
    const bar = document.getElementById('prog-bar');
    const wrap = document.getElementById('prog-wrap');
    if (!el) return;
    let pct = 5;
    if (phase === 'load_pdf') {
      el.textContent = 'Opening PDF locally for OCR…';
      pct = 5;
    } else if (phase === 'load_ocr') {
      el.textContent = 'Loading local Tesseract.js engine & English model (stays in browser)…';
      pct = 12;
    } else if (phase === 'render') {
      el.textContent = `Rendering page ${page} of ${total} for OCR…`;
      pct = total > 0 ? Math.round(15 + ((page - 1) / total) * 80) : 15;
    } else if (phase === 'ocr') {
      el.textContent = `Recognizing text on page ${page} of ${total} (${pageProgress}%)…`;
      pct = total > 0 ? Math.round(15 + (((page - 1) + (pageProgress / 100)) / total) * 83) : 20;
    }
    const clamped = Math.max(2, Math.min(100, pct));
    if (bar) bar.style.width = `${clamped}%`;
    if (wrap) wrap.setAttribute('aria-valuenow', String(clamped));
  };

  try {
    const ocrResult = await runOcrOnFile(file, {
      signal: controller.signal,
      maxOcrPages: DEFAULT_MAX_OCR_PAGES,
      onProgress: updateProgress
    });
    if (runId !== activeRunId || controller.signal.aborted) return;
    const ocrCoverage = needsOcr(ocrResult);
    if (ocrCoverage.reason === 'no_text_layer') {
      activeAnalysisState = null;
      out.innerHTML = '<div class="card"><div class="disc">Local OCR completed across ' + ocrResult.pagesProcessed + ' page(s), but no readable text could be recognized. Please upload a clearer scan or a text-based PDF.</div></div>';
      return;
    }
    const req = build({ state: startJob.state, trade: startJob.trade, value: startJob.value, tier: startJob.tier, contractProfile: startJob.contractProfile });
    const cert = markOcrCert(fromText(ocrResult.text), {
      pagesOcr: ocrResult.pagesOcr,
      meanConfidence: ocrResult.meanConfidence,
      ocrTruncated: ocrResult.ocrTruncated
    });
    const result = run(cert, req, {
      pageCount: ocrResult.pageCount,
      pagesProcessed: ocrResult.pagesProcessed,
      truncated: ocrResult.truncated,
      ocrUsed: true,
      ocrTruncated: ocrResult.ocrTruncated
    });
    renderResultView({
      result,
      text: ocrResult.text,
      file,
      extracted: ocrResult,
      job: startJob,
      ocrUsed: true,
      ocrConfidence: ocrResult.meanConfidence,
      ocrTruncated: ocrResult.ocrTruncated
    });
  } catch (e) {
    if (runId !== activeRunId) return;
    activeAnalysisState = null;
    if (e && e.code === 'ocr_cancelled') {
      showOcrCancelled(file);
    } else {
      out.innerHTML = '<div class="card"><div class="disc">' + esc(e && e.message ? e.message : 'Local OCR failed.') + '</div></div>';
    }
  } finally {
    if (activeOcrController === controller) activeOcrController = null;
    if (runId === activeRunId) {
      fileInput.disabled = false;
      button.disabled = !canEnableAnalyse();
    }
  }
}

let fileSelectionVersion = 0;

fileInput.addEventListener('change', async () => {
  const version = ++fileSelectionVersion;
  cancelActiveAnalysis();
  lastValidatedFile = null;
  activeAnalysisState = null;
  const file = fileInput.files[0];
  out.hidden = true;
  out.innerHTML = '';
  if (!file) {
    button.disabled = true;
    hint.textContent = DEFAULT_HINT;
    return;
  }

  button.disabled = true;
  hint.textContent = 'Checking selected PDF locally…';
  const check = await validatePdfFile(file);
  if (version !== fileSelectionVersion || fileInput.files[0] !== file) return;
  if (!check.ok) {
    lastValidatedFile = null;
    hint.textContent = sanitizePdfFilename(file.name) + ' — ' + check.error;
    return;
  }
  lastValidatedFile = file;
  button.disabled = false;
  hint.textContent = sanitizePdfFilename(file.name) + ' — ' + Math.round(file.size / 1024) + ' KB · validated locally';
});

button.addEventListener('click', async () => {
  if (!canEnableAnalyse()) {
    button.disabled = true;
    out.hidden = false;
    out.innerHTML = '<div class="card"><div class="disc">Select a valid PDF file before running analysis.</div></div>';
    return;
  }
  cancelActiveAnalysis();
  const runId = ++activeRunId;
  const controller = new AbortController();
  activePdfController = controller;
  const startJob = getJobMeta();
  activeAnalysisState = null;
  button.disabled = true;
  out.hidden = false;
  out.innerHTML = '<div class="card"><p class="hint" id="progress" role="status" aria-live="polite">Reading PDF…</p></div>';
  const progress = () => document.getElementById('progress');
  try {
    const file = lastValidatedFile;
    const extracted = await extractFromFile(file, {
      signal: controller.signal,
      onProgress: ({ page, total }) => {
        if (runId !== activeRunId || controller.signal.aborted) return;
        const el = progress();
        if (el) el.textContent = `Reading page ${page} of ${total}…`;
      }
    });
    if (runId !== activeRunId || controller.signal.aborted) return;
    const coverage = needsOcr(extracted);
    if (coverage.needsOcr) {
      showOcrPrompt(file, extracted, coverage);
      return;
    }
    const req = build({ state: startJob.state, trade: startJob.trade, value: startJob.value, tier: startJob.tier, contractProfile: startJob.contractProfile });
    const result = run(fromText(extracted.text), req, {
      pageCount: extracted.pageCount,
      pagesProcessed: extracted.pagesProcessed,
      truncated: extracted.truncated
    });
    renderResultView({
      result,
      text: extracted.text,
      file,
      extracted,
      job: startJob,
      ocrUsed: false,
      ocrConfidence: null,
      ocrTruncated: false
    });
  } catch (e) {
    if (runId !== activeRunId || (e && e.code === 'analysis_cancelled')) return;
    out.innerHTML = '<div class="card"><div class="disc">Unreadable: ' + esc(e.message) + '</div></div>';
  } finally {
    if (activePdfController === controller) activePdfController = null;
    if (runId === activeRunId) {
      button.disabled = !canEnableAnalyse();
    }
  }
});
