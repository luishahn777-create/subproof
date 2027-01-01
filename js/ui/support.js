// M9 Safe Support & Defect-Reporting Route (zero-cost, strictly browser-local).
// Never invents a support email, never transmits data externally, and redacts accidental
// emails, PDF headers, or control characters before copying or downloading a report.

export const SUPPORT_CATEGORIES = Object.freeze([
  ['bug', 'Bug or unexpected error'],
  ['finding', 'Confusing or incorrect screening finding'],
  ['pdf_ocr', 'PDF reading or local OCR issue'],
  ['workspace_auth', 'Sign-in or workspace access issue'],
  ['feedback', 'Usability or pilot feedback'],
  ['question', 'General question']
]);

export const SUPPORT_SEVERITIES = Object.freeze([
  ['low', 'Low — minor inconvenience'],
  ['normal', 'Normal — workaround exists'],
  ['high', 'High — blocks pilot workflow']
]);

export const MAX_SUPPORT_DESC_LEN = 2000;
const MAX_SUPPORT_STEPS_LEN = 1200;

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_RE = /\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g;

export function sanitizeSupportText(raw, maxLen = MAX_SUPPORT_DESC_LEN) {
  let redactedCount = 0;
  let s = String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\r\n?/g, '\n')
    .trim();

  if (/%PDF-/i.test(s) || /data:application\/pdf/i.test(s)) {
    redactedCount++;
    s = s.replace(/%PDF-[\s\S]*/i, '[REDACTED PDF CONTENT]')
         .replace(/data:application\/pdf[^\s]*/gi, '[REDACTED PDF DATA]');
  }

  s = s.replace(EMAIL_RE, () => {
    redactedCount++;
    return '[REDACTED_EMAIL]';
  });

  s = s.replace(PHONE_RE, () => {
    redactedCount++;
    return '[REDACTED_PHONE]';
  });

  if (s.length > maxLen) {
    s = s.slice(0, maxLen) + '…';
  }
  return { text: s, redactedCount };
}

export function makeSupportFilename(now = new Date()) {
  const safe = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const stamp = safe.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `subproof-issue-report-${stamp}.txt`;
}

export function buildSupportReport({
  category = 'bug',
  severity = 'normal',
  description = '',
  steps = '',
  includeContext = true,
  context = null,
  now = new Date()
} = {}) {
  const validCategories = new Set(SUPPORT_CATEGORIES.map(c => c[0]));
  const validSeverities = new Set(SUPPORT_SEVERITIES.map(s => s[0]));
  const safeCategory = validCategories.has(category) ? category : 'bug';
  const safeSeverity = validSeverities.has(severity) ? severity : 'normal';
  const desc = sanitizeSupportText(description, MAX_SUPPORT_DESC_LEN);
  const stepsInfo = sanitizeSupportText(steps, MAX_SUPPORT_STEPS_LEN);

  if (!desc.text) {
    throw new Error('Describe the issue or feedback before creating a report.');
  }

  const stamp = now instanceof Date && Number.isFinite(now.getTime()) ? now.toISOString() : new Date().toISOString();
  const lines = [
    'SubProof Pilot Defect / Support Report',
    `Generated: ${stamp}`,
    `Category: ${safeCategory}`,
    `Severity: ${safeSeverity}`,
    'Privacy: No PDFs, OCR text, extracted certificate text, emails, or account UIDs are included automatically.',
    '',
    'Description:',
    desc.text
  ];

  if (stepsInfo.text) {
    lines.push('', 'Steps to reproduce:', stepsInfo.text);
  }

  if (includeContext && context && typeof context === 'object') {
    lines.push('', 'Non-sensitive app context:');
    const mode = ['firebase', 'demo', 'loading', 'signed_out'].includes(context.mode) ? context.mode : 'unknown';
    const role = ['owner', 'member', 'viewer'].includes(context.role) ? context.role : 'none';
    const view = ['auth', 'dashboard', 'loading'].includes(context.view) ? context.view : 'unknown';
    lines.push(`- Mode: ${mode}`);
    lines.push(`- View: ${view}`);
    lines.push(`- Workspace role: ${role}`);
    if (context.lastAnalysis && typeof context.lastAnalysis === 'object') {
      const a = context.lastAnalysis;
      const verdict = String(a.verdict || 'none').replace(/[^a-z_]/gi, '').slice(0, 32) || 'none';
      const ocr = a.ocrUsed ? 'yes' : 'no';
      const pages = Number.isFinite(Number(a.pagesProcessed)) ? Math.max(0, Math.round(Number(a.pagesProcessed))) : 0;
      const basis = a.basis === 'user_supplied_contract' ? 'user_supplied_contract' : 'illustrative_example';
      lines.push(`- Last screening verdict: ${verdict}`);
      lines.push(`- Last screening basis: ${basis}`);
      lines.push(`- Last screening OCR used: ${ocr}`);
      lines.push(`- Last screening pages processed: ${pages}`);
    }
    if (context.browserSummary) {
      lines.push(`- Browser: ${sanitizeSupportText(context.browserSummary, 140).text}`);
    }
  }

  const totalRedactions = desc.redactedCount + stepsInfo.redactedCount;
  lines.push(
    '',
    'Submission note:',
    'Share this text through your organization’s approved SubProof pilot channel. Do not attach real customer certificates containing sensitive data unless authorized.'
  );

  return {
    text: lines.join('\n'),
    filename: makeSupportFilename(now),
    redactedCount: totalRedactions
  };
}

function downloadTextLocally(text, filename) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyLocally(text) {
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

export function initSupportPanel({ getContext } = {}) {
  const categoryEl = document.getElementById('support-category');
  const severityEl = document.getElementById('support-severity');
  const descEl = document.getElementById('support-description');
  const stepsEl = document.getElementById('support-steps');
  const ctxEl = document.getElementById('support-include-context');
  const copyBtn = document.getElementById('support-copy-btn');
  const dlBtn = document.getElementById('support-download-btn');
  const clearBtn = document.getElementById('support-clear-btn');
  const statusEl = document.getElementById('support-status');
  const previewEl = document.getElementById('support-preview');

  if (!descEl || !copyBtn || !dlBtn) return null;

  const showStatus = (msg, isError = false) => {
    if (!statusEl) return;
    statusEl.textContent = msg;
    statusEl.hidden = !msg;
    statusEl.className = isError ? 'ws-msg ws-err' : 'ws-msg';
  };

  const generate = () => {
    const context = typeof getContext === 'function' ? getContext() : null;
    const report = buildSupportReport({
      category: categoryEl?.value || 'bug',
      severity: severityEl?.value || 'normal',
      description: descEl.value,
      steps: stepsEl?.value || '',
      includeContext: Boolean(ctxEl?.checked),
      context
    });
    if (previewEl) {
      previewEl.textContent = report.text;
      previewEl.hidden = false;
    }
    return report;
  };

  copyBtn.addEventListener('click', async () => {
    try {
      const report = generate();
      await copyLocally(report.text);
      const redactNote = report.redactedCount > 0
        ? ` (${report.redactedCount} possible sensitive item${report.redactedCount === 1 ? '' : 's'} automatically redacted.)`
        : '';
      showStatus(`Copied redacted report to clipboard.${redactNote} Share it through your approved pilot channel.`);
    } catch (err) {
      showStatus(err?.message || 'Could not copy report.', true);
    }
  });

  dlBtn.addEventListener('click', () => {
    try {
      const report = generate();
      downloadTextLocally(report.text, report.filename);
      const redactNote = report.redactedCount > 0
        ? ` (${report.redactedCount} possible sensitive item${report.redactedCount === 1 ? '' : 's'} automatically redacted.)`
        : '';
      showStatus(`Downloaded ${report.filename} locally.${redactNote}`);
    } catch (err) {
      showStatus(err?.message || 'Could not download report.', true);
    }
  });

  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      descEl.value = '';
      if (stepsEl) stepsEl.value = '';
      if (previewEl) {
        previewEl.textContent = '';
        previewEl.hidden = true;
      }
      showStatus('');
    });
  }

  return { build: generate };
}
