export const MAX_PDF_BYTES = 15 * 1024 * 1024; // 15 MB
export const DEFAULT_MAX_PAGES = 50;

export function validatePdfSize(byteLength, maxBytes = MAX_PDF_BYTES) {
  if (!Number.isFinite(byteLength) || byteLength <= 0) {
    return { ok: false, code: 'empty_file', error: 'The selected file is empty.' };
  }
  if (byteLength > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    const got = (byteLength / (1024 * 1024)).toFixed(1);
    return { ok: false, code: 'file_too_large', error: `File is ${got} MB, exceeding the ${mb} MB upload limit.` };
  }
  return { ok: true, code: null, error: null };
}

export function hasPdfSignature(bytes) {
  if (!bytes || bytes.length < 5) return false;
  // PDF spec allows header within the first 1024 bytes
  const scanLen = Math.min(bytes.length, 1024);
  for (let i = 0; i <= scanLen - 5; i++) {
    if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) {
      return true;
    }
  }
  return false;
}

export function validatePdfBuffer(buf, opts = {}) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const sizeCheck = validatePdfSize(bytes.byteLength, opts.maxBytes ?? MAX_PDF_BYTES);
  if (!sizeCheck.ok) return sizeCheck;
  if (!hasPdfSignature(bytes)) {
    return { ok: false, code: 'invalid_pdf', error: 'Not a valid PDF document (missing %PDF- signature).' };
  }
  return { ok: true, code: null, error: null };
}

export async function extractTextFromDoc(doc, opts = {}) {
  const maxPages = opts.maxPages ?? DEFAULT_MAX_PAGES;
  const includePageMarkers = opts.includePageMarkers !== false;
  const yieldControl = !!opts.yieldControl;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;

  const pageCount = Number(doc.numPages) || 0;
  const pagesProcessed = Math.min(pageCount, maxPages);
  const truncated = pageCount > maxPages;
  const pages = [];

  for (let i = 1; i <= pagesProcessed; i++) {
    if (onProgress) onProgress({ page: i, total: pagesProcessed, pageCount });
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const rows = new Map();
    const seen = new Set();
    content.items.forEach(it => {
      const s = it.str;
      if (!s) return;
      const y = Math.round(it.transform[5]);
      const x = Math.round(it.transform[4] / 2) * 2;
      const trimmed = s.trim();
      const key = `${y}:${x}:${trimmed}`;
      if (trimmed && seen.has(key)) return;
      if (trimmed) seen.add(key);
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push(s);
    });
    if (includePageMarkers) pages.push('--- PAGE ' + i + ' ---');
    [...rows.keys()].sort((a, b) => b - a).forEach(y => pages.push(rows.get(y).join(' ')));
    if (typeof page.cleanup === 'function') page.cleanup();
    if (yieldControl && i < pagesProcessed) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  return {
    text: pages.join('\n'),
    pageCount,
    pagesProcessed,
    truncated
  };
}
