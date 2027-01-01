const VERDICT_LABELS = {
  verified: 'VERIFIED',
  needs_review: 'NEEDS HUMAN REVIEW',
  not_compliant: 'NOT COMPLIANT',
  non_compliant: 'NOT COMPLIANT',
  not_a_certificate: 'NOT A CERTIFICATE',
  unreadable: 'UNREADABLE',
  invalid_requirements: 'INVALID REQUIREMENTS'
};

const ENDORSEMENT_LABELS = {
  ai: 'Additional insured - GL',
  ai_umb: 'Additional insured - umbrella',
  wos: 'Waiver of subrogation',
  pnc: 'Primary and non-contributory',
  notice: 'Cancellation notice',
  wc: "Workers' compensation",
  co: 'Completed operations',
  ppa: 'Per-project aggregate'
};

const GROUPS = [
  ['verified', 'Verified on the certificate', [21, 128, 61]],
  ['gap', 'Gaps', [185, 28, 28]],
  ['expired', 'Expired', [185, 28, 28]],
  ['missing', 'Missing information', [100, 116, 139]],
  ['needs_review', 'Requires human review', [180, 83, 9]]
];

const VERDICT_COLORS = {
  verified: { bg: [220, 252, 231], fg: [21, 128, 61] },
  needs_review: { bg: [254, 243, 199], fg: [180, 83, 9] },
  not_compliant: { bg: [254, 226, 226], fg: [185, 28, 28] },
  non_compliant: { bg: [254, 226, 226], fg: [185, 28, 28] },
  not_a_certificate: { bg: [226, 232, 240], fg: [51, 65, 85] },
  unreadable: { bg: [226, 232, 240], fg: [51, 65, 85] },
  invalid_requirements: { bg: [226, 232, 240], fg: [51, 65, 85] }
};

const cleanPdfText = (value, maxLen = 1000) => {
  const cleaned = String(value ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\s+/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?')
    .trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) + '...' : cleaned;
};

const safeDate = value => (value instanceof Date && Number.isFinite(value.getTime())) ? value : new Date();

const sanitizeReportFilename = (raw, fallbackDate) => {
  const base = String(raw ?? '')
    .replace(/[\\/\0-\x1F\x7F<>:"|?*]+/g, '-')
    .replace(/\.{2,}/g, '-')
    .replace(/^[.-]+/, '')
    .trim()
    .slice(0, 120);
  if (!base) return makeReportFilename(fallbackDate);
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
};

export function makeReportFilename(now = new Date()) {
  const stamp = safeDate(now).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `subproof-report-${stamp}.pdf`;
}

export function renderReportToDoc(doc, result, meta = {}) {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 40;
  const maxW = pageW - margin * 2;
  const bottomLimit = pageH - 46;
  const generatedAt = safeDate(meta.generatedAt);
  let y = 40;

  const ensureSpace = needed => {
    if (y + needed > bottomLimit) {
      doc.addPage();
      y = 44;
    }
  };

  const writeWrapped = (text, size, color, opts = {}) => {
    doc.setFont('helvetica', opts.bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(color[0], color[1], color[2]);
    const indent = opts.indent || 0;
    const lines = doc.splitTextToSize(cleanPdfText(text), maxW - indent);
    const lineH = opts.lineH || size * 1.35;
    for (const line of lines) {
      ensureSpace(lineH);
      doc.text(line, margin + indent, y);
      y += lineH;
    }
  };

  // Header bar
  doc.setFillColor(14, 28, 48);
  doc.rect(0, 0, pageW, 64, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text('SubProof Compliance Report', margin, 30);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(169, 189, 214);
  doc.text('Generated locally in browser - no uploaded document transmitted to external services', margin, 48);
  y = 84;

  // Verdict banner
  const vc = VERDICT_COLORS[result.verdict] || VERDICT_COLORS.unreadable;
  const vl = VERDICT_LABELS[result.verdict] || String(result.verdict || 'UNKNOWN').toUpperCase();
  doc.setFillColor(vc.bg[0], vc.bg[1], vc.bg[2]);
  doc.roundedRect(margin, y - 14, maxW, 28, 4, 4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(vc.fg[0], vc.fg[1], vc.fg[2]);
  doc.text(`Verdict: ${vl}`, margin + 10, y + 4);
  y += 30;

  // Metadata summary
  const modeText = meta.ocrUsed
    ? `Local browser OCR (Tesseract.js)${meta.ocrConfidence !== null && meta.ocrConfidence !== undefined ? `, avg confidence ${meta.ocrConfidence}%` : ''}`
    : 'Embedded PDF text layer (PDF.js)';
  const pagesText = meta.pageCount
    ? `${meta.pagesProcessed ?? meta.pageCount} of ${meta.pageCount} page(s)${meta.truncated ? ' (TRUNCATED)' : ''}`
    : 'Not recorded';
  const jobParts = [];
  if (meta.job) {
    if (meta.job.state) jobParts.push(`State: ${meta.job.state}`);
    if (meta.job.trade) jobParts.push(`Trade: ${meta.job.trade}`);
    if (meta.job.valueLabel) jobParts.push(`Value: ${meta.job.valueLabel}`);
    if (meta.job.tierLabel) jobParts.push(`Tier: ${meta.job.tierLabel}`);
  }

  const metaLines = [
    `Generated: ${generatedAt.toISOString()}`,
    `File: ${cleanPdfText(meta.filename || 'Unnamed PDF', 180)}`,
    `Pages analysed: ${pagesText}`,
    `Extraction mode: ${modeText}`
  ];
  if (jobParts.length) metaLines.push(`Job profile: ${jobParts.join(' | ')}`);
  const reqMeta = result.requirements || {};
  const isContractBasis = reqMeta.basis === 'user_supplied_contract';
  const fmtMoney = value => '$' + Number(value || 0).toLocaleString('en-US');
  if (isContractBasis) {
    metaLines.push(`Requirements basis: User-entered contract terms (human verification required)`);
    metaLines.push(`Contract reference: ${cleanPdfText(reqMeta.source || 'not specified', 180)} | Effective date: ${cleanPdfText(reqMeta.effectiveDate || 'not stated', 40)}`);
    const contractLimits = meta.job?.contractProfile?.limits;
    if (contractLimits) {
      const limitParts = [
        `GL each: ${fmtMoney(contractLimits.glEach)}`,
        `GL agg: ${fmtMoney(contractLimits.glAgg)}`
      ];
      if (Number(contractLimits.umb || 0) > 0) limitParts.push(`Umbrella: ${fmtMoney(contractLimits.umb)}`);
      metaLines.push(`Contract limits: ${limitParts.join(' | ')}`);
    }
    const contractEndorsements = Array.isArray(meta.job?.contractProfile?.endorsements) ? meta.job.contractProfile.endorsements : null;
    if (contractEndorsements) {
      const labelList = contractEndorsements.length
        ? contractEndorsements.map(id => ENDORSEMENT_LABELS[id] || id).join(', ')
        : 'None selected';
      metaLines.push(`Contract endorsements: ${labelList}`);
    }
  } else {
    metaLines.push(`Requirements basis: Preliminary illustrative example only (jurisdiction: ${cleanPdfText(reqMeta.jurisdiction || meta.job?.state || 'not specified', 40)}; state-specific legal rules not loaded)`);
  }
  const findingsList = Array.isArray(result.findings) ? result.findings : [];
  if (!['not_a_certificate', 'unreadable', 'invalid_requirements'].includes(result.verdict)) {
    const countOf = status => findingsList.filter(f => f.status === status).length;
    metaLines.push(`Findings summary: ${countOf('verified')} verified | ${countOf('gap')} gaps | ${countOf('expired')} expired | ${countOf('missing')} missing | ${countOf('needs_review')} needs review`);
  }
  for (const line of metaLines) {
    writeWrapped(line, 9, [51, 65, 85], { lineH: 13 });
  }
  y += 8;

  // Guard / rejection details
  if (['not_a_certificate', 'unreadable', 'invalid_requirements'].includes(result.verdict)) {
    if (result.guard) {
      writeWrapped(
        `Document guard: anchor=${Boolean(result.guard.m?.heading || result.guard.m?.acord)}, structural=${result.guard.structural}, reasons=${(result.guard.reasons || []).join('; ') || 'none'}`,
        9, [71, 85, 105], { lineH: 13 }
      );
      y += 4;
    }
    for (const f of result.findings || []) {
      ensureSpace(24);
      writeWrapped(`${f.label} [${f.status}]`, 10, [185, 28, 28], { bold: true, lineH: 13 });
      writeWrapped(f.detail || '', 9, [71, 85, 105], { indent: 10, lineH: 12 });
      y += 4;
    }
  } else {
    for (const [status, title, rgb] of GROUPS) {
      const rows = (result.findings || []).filter(f => f.status === status);
      if (!rows.length) continue;
      ensureSpace(26);
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y - 4, pageW - margin, y - 4);
      y += 8;
      writeWrapped(`${title.toUpperCase()} (${rows.length})`, 9.5, rgb, { bold: true, lineH: 14 });
      for (const f of rows) {
        const tags = [`status: ${f.status}`, `basis: ${f.basis || 'certificate'}`, `provenance: ${f.provenance || 'unresolved'}`];
        if (f.confidence) tags.push(`confidence: ${f.confidence}`);
        ensureSpace(26);
        writeWrapped(f.label, 10, [15, 26, 43], { bold: true, indent: 6, lineH: 13 });
        writeWrapped(`[${tags.join(' | ')}]`, 8, [100, 116, 139], { indent: 12, lineH: 11 });
        const detailText = f.evidence ? `${f.detail} - "${f.evidence}"` : (f.detail || '');
        if (detailText) writeWrapped(detailText, 8.8, [71, 85, 105], { indent: 12, lineH: 12 });
        y += 4;
      }
      y += 4;
    }
  }

  // Limitations & disclaimer
  ensureSpace(72);
  y += 6;
  doc.setFillColor(241, 245, 249);
  const disclaimerText = [
    'Limitations & Disclaimer:',
    '1. Only items tagged basis: endorsement come from an attached endorsement page. Name and policy matches do not prove operative endorsement wording or active coverage.',
    '2. If local browser OCR was used, recognized text may contain character errors; all OCR-derived fields are downgraded to inferred / needs_review and must be verified against the original scanned document.',
    isContractBasis
      ? '3. Requirements shown were entered by the user from a referenced contract and were not independently verified against the complete agreement, amendments, current law, or insurer policy.'
      : '3. Preliminary requirement thresholds shown are configurable examples only, not state-specific legal advice. State selection does not currently alter requirements.'
  ];
  const wrappedDisc = disclaimerText.flatMap(p => doc.splitTextToSize(cleanPdfText(p), maxW - 16));
  const boxH = wrappedDisc.length * 11 + 14;
  ensureSpace(boxH + 4);
  doc.rect(margin, y, maxW, boxH, 'F');
  doc.setFillColor(148, 163, 184);
  doc.rect(margin, y, 3, boxH, 'F');
  let dy = y + 12;
  doc.setFontSize(8.2);
  wrappedDisc.forEach((line, idx) => {
    doc.setFont('helvetica', idx === 0 ? 'bold' : 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(line, margin + 10, dy);
    dy += 11;
  });

  // Page numbering footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(`SubProof local compliance report - Page ${p} of ${totalPages}`, margin, pageH - 20);
  }

  return doc;
}

export function buildReportPdfBytes(JsPdfCtor, result, meta = {}) {
  const doc = new JsPdfCtor({ unit: 'pt', format: 'letter' });
  const generatedAt = safeDate(meta.generatedAt);
  renderReportToDoc(doc, result, { ...meta, generatedAt });
  const bytes = new Uint8Array(doc.output('arraybuffer'));
  const filename = meta.filenameOut
    ? sanitizeReportFilename(meta.filenameOut, generatedAt)
    : makeReportFilename(generatedAt);
  return { bytes, filename, pageCount: doc.getNumberOfPages() };
}

let jspdfLoadPromise = null;
function loadBrowserJsPdf() {
  if (typeof window !== 'undefined' && window.jspdf && window.jspdf.jsPDF) {
    return Promise.resolve(window.jspdf.jsPDF);
  }
  if (!jspdfLoadPromise) {
    jspdfLoadPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/vendor/jspdf/jspdf.umd.min.js';
      s.async = true;
      s.onload = () => {
        if (window.jspdf && window.jspdf.jsPDF) resolve(window.jspdf.jsPDF);
        else reject(new Error('jsPDF failed to initialize.'));
      };
      s.onerror = () => {
        jspdfLoadPromise = null;
        reject(new Error('Could not load local jsPDF library.'));
      };
      document.head.appendChild(s);
    });
  }
  return jspdfLoadPromise;
}

export async function downloadReportPdf(result, meta = {}) {
  const JsPdfCtor = await loadBrowserJsPdf();
  const { bytes, filename, pageCount } = buildReportPdfBytes(JsPdfCtor, result, meta);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { filename, pageCount, byteLength: bytes.byteLength };
}
