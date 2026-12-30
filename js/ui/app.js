import { fromText } from '../engine/extract.js';
import { build } from '../engine/requirements.js';
import { run } from '../engine/compare.js';
import { render } from '../report/render.js';
import { downloadReportPdf } from '../report/pdf-export.js';
import { extractFromFile, MAX_PDF_BYTES, validatePdfSize } from '../io/pdf.js';
import { validatePdfFile, sanitizePdfFilename } from '../io/file-security.js';
import { DEFAULT_MAX_OCR_PAGES, needsOcr, markOcrCert } from '../io/ocr-core.js';
import { runOcrOnFile } from '../io/ocr.js';
import { createWorkspaceController } from './workspace.js';

const $ = id => document.getElementById(id);
const fileInput = $('file'), button = $('analyse'), out = $('out'), hint = $('hint');
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const DEFAULT_HINT = 'Text-based or scanned PDF (max 15 MB, up to 50 pages; local OCR up to 10 pages). Nothing leaves the browser.';

let activeOcrController = null;

function cancelActiveOcr() {
  if (activeOcrController) {
    activeOcrController.abort();
    activeOcrController = null;
  }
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

const contractToggle = $('contract-profile-enabled');
if (contractToggle) {
  contractToggle.addEventListener('change', () => {
    const fields = $('contract-profile-fields');
    if (fields) fields.open = contractToggle.checked;
  });
}

const workspace = createWorkspaceController({ getJobMeta });
workspace.start();

function renderResultView({ result, text, file, extracted, job, ocrUsed, ocrConfidence, ocrTruncated }) {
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
  const textLabel = ocrUsed
    ? `OCR-recognized text (${extracted.pagesProcessed} of ${extracted.pageCount} pages)`
    : `Extracted text (${extracted.pagesProcessed} of ${extracted.pageCount} pages)`;

  out.innerHTML =
    '<div class="card">' +
      ocrBanner +
      truncNote +
      render(result) +
      '<div class="actions">' +
        '<button type="button" id="download-pdf" class="secondary">Download PDF report</button>' +
        '<button type="button" id="save-summary" class="secondary">Save summary to workspace</button>' +
      '</div>' +
      '<p class="hint" id="export-status" hidden></p>' +
    '</div>' +
    '<div class="card"><h2>' + esc(textLabel) + '</h2><pre>' + esc(text) + '</pre></div>';

  let savedSummaryId = '';
  const saveBtn = document.getElementById('save-summary');
  const dlBtn = document.getElementById('download-pdf');
  const exportStatus = document.getElementById('export-status');

  if (saveBtn) {
    saveBtn.addEventListener('click', async () => {
      const ctx = workspace.getContext();
      exportStatus.hidden = false;
      if (!ctx.projectId || !ctx.subId) {
        exportStatus.textContent = 'Select or create a project and subcontractor in Workspace first.';
        return;
      }
      if (!ctx.canWrite) {
        exportStatus.textContent = 'Read-only or unverified account cannot save workspace summaries.';
        return;
      }
      saveBtn.disabled = true;
      exportStatus.textContent = 'Saving minimized summary (no PDF/OCR text)…';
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
        savedSummaryId = saved.id;
        exportStatus.textContent = `Saved summary ${saved.id} (verdict & metrics only; original PDF/text stayed in browser).`;
      } catch (err) {
        exportStatus.textContent = 'Could not save summary: ' + (err?.message || 'unknown error');
      } finally {
        saveBtn.disabled = false;
      }
    });
  }

  if (dlBtn) {
    dlBtn.addEventListener('click', async () => {
      dlBtn.disabled = true;
      exportStatus.hidden = false;
      exportStatus.textContent = 'Generating PDF report locally…';
      try {
        const info = await downloadReportPdf(result, {
          filename: file.name,
          generatedAt: new Date(),
          job,
          pageCount: extracted.pageCount,
          pagesProcessed: extracted.pagesProcessed,
          truncated: extracted.truncated,
          ocrUsed,
          ocrConfidence
        });
        let msg = `Downloaded ${info.filename} (${info.pageCount} page${info.pageCount === 1 ? '' : 's'}, ${Math.round(info.byteLength / 1024)} KB).`;
        const ctx = workspace.getContext();
        if (ctx.projectId && ctx.subId && ctx.canWrite) {
          try {
            await workspace.saveReportMeta({
              filename: info.filename,
              reportSizeBytes: info.byteLength,
              pageCount: info.pageCount,
              ocrUsed,
              verdict: result.verdict,
              summaryId: savedSummaryId
            });
            msg += ' Report metadata saved (no PDF bytes stored).';
          } catch {
            msg += ' (Report downloaded; metadata could not be saved.)';
          }
        }
        exportStatus.textContent = msg;
      } catch (err) {
        exportStatus.textContent = 'Could not generate PDF report: ' + (err && err.message ? err.message : 'unknown error');
      } finally {
        dlBtn.disabled = false;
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

async function startLocalOcr(file) {
  cancelActiveOcr();
  const controller = new AbortController();
  activeOcrController = controller;
  button.disabled = true;
  fileInput.disabled = true;

  out.innerHTML =
    '<div class="card">' +
      '<p class="hint" id="progress">Loading local OCR engine…</p>' +
      '<div class="prog"><div id="prog-bar" style="width:2%"></div></div>' +
      '<div class="actions">' +
        '<button type="button" id="cancel-ocr" class="danger">Cancel OCR</button>' +
      '</div>' +
    '</div>';

  const cancelBtn = document.getElementById('cancel-ocr');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      cancelBtn.disabled = true;
      cancelBtn.textContent = 'Cancelling…';
      controller.abort();
    });
  }

  const updateProgress = ({ phase, page, total, pageProgress }) => {
    const el = document.getElementById('progress');
    const bar = document.getElementById('prog-bar');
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
    if (bar) bar.style.width = `${Math.max(2, Math.min(100, pct))}%`;
  };

  try {
    const ocrResult = await runOcrOnFile(file, {
      signal: controller.signal,
      maxOcrPages: DEFAULT_MAX_OCR_PAGES,
      onProgress: updateProgress
    });
    const ocrCoverage = needsOcr(ocrResult);
    if (ocrCoverage.reason === 'no_text_layer') {
      out.innerHTML = '<div class="card"><div class="disc">Local OCR completed across ' + ocrResult.pagesProcessed + ' page(s), but no readable text could be recognized. Please upload a clearer scan or a text-based PDF.</div></div>';
      return;
    }
    const job = getJobMeta();
    const req = build({ state: job.state, trade: job.trade, value: job.value, tier: job.tier, contractProfile: job.contractProfile });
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
      job,
      ocrUsed: true,
      ocrConfidence: ocrResult.meanConfidence,
      ocrTruncated: ocrResult.ocrTruncated
    });
  } catch (e) {
    if (e && e.code === 'ocr_cancelled') {
      out.innerHTML =
        '<div class="card">' +
          '<div class="disc">Local OCR cancelled. No document left your browser.</div>' +
          '<div class="actions"><button type="button" id="retry-ocr" class="secondary">Retry local OCR</button></div>' +
        '</div>';
      const retry = document.getElementById('retry-ocr');
      if (retry) retry.addEventListener('click', () => startLocalOcr(file));
    } else {
      out.innerHTML = '<div class="card"><div class="disc">' + esc(e && e.message ? e.message : 'Local OCR failed.') + '</div></div>';
    }
  } finally {
    if (activeOcrController === controller) activeOcrController = null;
    fileInput.disabled = false;
    const has = fileInput.files.length > 0 && validatePdfSize(fileInput.files[0].size, MAX_PDF_BYTES).ok;
    button.disabled = !has;
  }
}

let fileSelectionVersion = 0;

fileInput.addEventListener('change', async () => {
  const version = ++fileSelectionVersion;
  cancelActiveOcr();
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
    hint.textContent = sanitizePdfFilename(file.name) + ' — ' + check.error;
    return;
  }
  button.disabled = false;
  hint.textContent = sanitizePdfFilename(file.name) + ' — ' + Math.round(file.size / 1024) + ' KB · validated locally';
});

button.addEventListener('click', async () => {
  cancelActiveOcr();
  button.disabled = true;
  out.hidden = false;
  out.innerHTML = '<div class="card"><p class="hint" id="progress">Reading PDF…</p></div>';
  const progress = () => document.getElementById('progress');
  try {
    const file = fileInput.files[0];
    const extracted = await extractFromFile(file, {
      onProgress: ({ page, total }) => {
        const el = progress();
        if (el) el.textContent = `Reading page ${page} of ${total}…`;
      }
    });
    const coverage = needsOcr(extracted);
    if (coverage.needsOcr) {
      showOcrPrompt(file, extracted, coverage);
      return;
    }
    const job = getJobMeta();
    const req = build({ state: job.state, trade: job.trade, value: job.value, tier: job.tier, contractProfile: job.contractProfile });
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
      job,
      ocrUsed: false,
      ocrConfidence: null,
      ocrTruncated: false
    });
  } catch (e) {
    out.innerHTML = '<div class="card"><div class="disc">Unreadable: ' + esc(e.message) + '</div></div>';
  } finally {
    const has = fileInput.files.length > 0 && validatePdfSize(fileInput.files[0].size, MAX_PDF_BYTES).ok;
    button.disabled = !has;
  }
});
