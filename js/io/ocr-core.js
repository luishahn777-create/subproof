export const OCR_MIN_CHARS = 40;
export const OCR_MIN_ALNUM = 25;
export const DEFAULT_MAX_OCR_PAGES = 10;

const stripPageMarkers = text => String(text || '').replace(/---\s*PAGE\s+\d+\s*---/gi, ' ');

export function analyzeTextCoverage(extracted, opts = {}) {
  const minChars = opts.minChars ?? OCR_MIN_CHARS;
  const minAlnum = opts.minAlnum ?? OCR_MIN_ALNUM;
  const raw = typeof extracted === 'string' ? extracted : (extracted && extracted.text) || '';
  const body = stripPageMarkers(raw);
  const compact = body.replace(/\s+/g, '');
  const chars = compact.length;
  const alnum = (body.match(/[a-z0-9]/gi) || []).length;
  const pageCount = typeof extracted === 'object' && extracted ? Number(extracted.pageCount) || 0 : 0;
  const pagesProcessed = typeof extracted === 'object' && extracted ? Number(extracted.pagesProcessed) || pageCount : 0;

  let reason = 'sufficient_text';
  let needsOcr = false;
  if (chars === 0) {
    needsOcr = true;
    reason = 'no_text_layer';
  } else if (chars < minChars || alnum < minAlnum) {
    needsOcr = true;
    reason = 'minimal_text_layer';
  }

  return { needsOcr, chars, alnum, pageCount, pagesProcessed, reason };
}

export function needsOcr(extracted, opts = {}) {
  return analyzeTextCoverage(extracted, opts);
}

export function markOcrCert(cert, meta = {}) {
  if (!cert || !cert.fields) return cert;
  const meanConfidence = Number.isFinite(meta.meanConfidence)
    ? Math.max(0, Math.min(100, Math.round(meta.meanConfidence)))
    : null;
  const ocrConfidenceLabel = meanConfidence !== null && meanConfidence >= 60 ? 'medium' : 'low';
  const pagesOcr = Number.isFinite(meta.pagesOcr) ? meta.pagesOcr : null;
  const ocrTruncated = !!meta.ocrTruncated;

  cert.source = 'ocr';
  cert.ocr = {
    used: true,
    pagesOcr,
    meanConfidence,
    ocrTruncated
  };

  for (const key of Object.keys(cert.fields)) {
    const fld = cert.fields[key];
    if (!fld || typeof fld !== 'object') continue;
    const hasValue = fld.value !== null && fld.value !== '' && fld.value !== 'absent' && fld.value !== 'n/a';
    fld.source = 'ocr';
    if (!hasValue || fld.provenance === 'unresolved') {
      fld.provenance = 'unresolved';
      continue;
    }
    if (fld.provenance === 'extracted') {
      fld.provenance = 'inferred';
    }
    fld.confidence = ocrConfidenceLabel;
  }

  return cert;
}

export function createAbortError(message = 'OCR cancelled.') {
  const err = new Error(message);
  err.name = 'AbortError';
  err.code = 'ocr_cancelled';
  return err;
}

export function computeOcrPagePlan(totalPages, maxOcrPages = DEFAULT_MAX_OCR_PAGES) {
  const count = Math.max(0, Number(totalPages) || 0);
  const cap = Math.max(1, Number(maxOcrPages) || DEFAULT_MAX_OCR_PAGES);
  const pagesToOcr = Math.min(count, cap);
  return {
    pageCount: count,
    pagesToOcr,
    ocrTruncated: count > cap
  };
}
