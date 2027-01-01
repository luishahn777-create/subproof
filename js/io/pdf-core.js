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

function makeAnalysisAbortError(message = 'Analysis cancelled.') {
  const err = new Error(message);
  err.name = 'AbortError';
  err.code = 'analysis_cancelled';
  return err;
}

function raceWithAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(makeAnalysisAbortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(makeAnalysisAbortError());
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(
      val => { signal.removeEventListener('abort', onAbort); resolve(val); },
      err => { signal.removeEventListener('abort', onAbort); reject(err); }
    );
  });
}

function cleanupPageOnce(page) {
  let cleaned = false;
  return () => {
    if (!cleaned && page && typeof page.cleanup === 'function') {
      cleaned = true;
      try { page.cleanup(); } catch { /* ignore */ }
    }
  };
}

export async function extractTextFromDoc(doc, opts = {}) {
  const maxPages = opts.maxPages ?? DEFAULT_MAX_PAGES;
  const includePageMarkers = opts.includePageMarkers !== false;
  const yieldControl = !!opts.yieldControl;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const signal = opts.signal || null;

  if (signal && signal.aborted) throw makeAnalysisAbortError();

  const pageCount = Number(doc.numPages) || 0;
  const pagesProcessed = Math.min(pageCount, maxPages);
  const truncated = pageCount > maxPages;
  const pages = [];

  for (let i = 1; i <= pagesProcessed; i++) {
    if (signal && signal.aborted) throw makeAnalysisAbortError();
    if (onProgress) onProgress({ page: i, total: pagesProcessed, pageCount });
    const pagePromise = doc.getPage(i);
    // Ensure a late-resolving page after abort is cleaned up and late rejections are handled.
    Promise.resolve(pagePromise).then(latePage => {
      if (signal && signal.aborted && latePage && typeof latePage.cleanup === 'function') {
        try { latePage.cleanup(); } catch { /* ignore */ }
      }
    }, () => {});
    const page = await raceWithAbort(pagePromise, signal);
    const cleanupPage = cleanupPageOnce(page);
    try {
      if (signal && signal.aborted) throw makeAnalysisAbortError();
      const content = await raceWithAbort(page.getTextContent(), signal);
      if (signal && signal.aborted) throw makeAnalysisAbortError();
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
    } finally {
      cleanupPage();
    }
    if (yieldControl && i < pagesProcessed) {
      if (signal) {
        if (signal.aborted) throw makeAnalysisAbortError();
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            signal.removeEventListener('abort', onAbort);
            resolve();
          }, 0);
          const onAbort = () => {
            clearTimeout(timer);
            reject(makeAnalysisAbortError());
          };
          signal.addEventListener('abort', onAbort, { once: true });
        });
      } else {
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
  }

  return {
    text: pages.join('\n'),
    pageCount,
    pagesProcessed,
    truncated
  };
}
