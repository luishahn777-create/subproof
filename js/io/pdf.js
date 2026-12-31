import { MAX_PDF_BYTES, DEFAULT_MAX_PAGES, validatePdfSize, validatePdfBuffer, extractTextFromDoc } from './pdf-core.js';

export { MAX_PDF_BYTES, DEFAULT_MAX_PAGES, validatePdfSize, validatePdfBuffer };

const PDFJS_MODULE = '/vendor/pdfjs/pdf.min.mjs';
const PDFJS_WORKER = '/vendor/pdfjs/pdf.worker.min.mjs';
let pdfjsPromise = null;

async function lib() {
  if (!pdfjsPromise) {
    pdfjsPromise = import(PDFJS_MODULE).then(mod => {
      if (!mod || !mod.getDocument) throw new Error('PDF.js module failed to load.');
      mod.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
      return mod;
    }).catch(err => {
      pdfjsPromise = null;
      throw err;
    });
  }
  return pdfjsPromise;
}

export async function extractFromFile(file, opts = {}) {
  if (!file) throw new Error('No file selected.');
  const maxBytes = opts.maxBytes ?? MAX_PDF_BYTES;
  const sizeCheck = validatePdfSize(file.size, maxBytes);
  if (!sizeCheck.ok) {
    const err = new Error(sizeCheck.error);
    err.code = sizeCheck.code;
    throw err;
  }
  const buf = await file.arrayBuffer();
  return extractFromBuffer(buf, opts);
}

export async function textFromFile(file, opts = {}) {
  const res = await extractFromFile(file, opts);
  return res.text;
}

export async function textFromUrl(url, opts = {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const extracted = await extractFromBuffer(await res.arrayBuffer(), opts);
  return extracted.text;
}

async function extractFromBuffer(buf, opts = {}) {
  const check = validatePdfBuffer(buf, opts);
  if (!check.ok) {
    const err = new Error(check.error);
    err.code = check.code;
    throw err;
  }
  const pdfjs = await lib();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buf) });
  let doc;
  try {
    doc = await loadingTask.promise;
  } catch (e) {
    if (typeof loadingTask.destroy === 'function') await loadingTask.destroy().catch(() => {});
    const name = e && e.name ? e.name : '';
    if (name === 'PasswordException') {
      const err = new Error('This PDF is password-protected and cannot be analysed.');
      err.code = 'password_protected';
      throw err;
    }
    const err = new Error('PDF could not be parsed (file may be corrupted or unsupported).');
    err.code = 'corrupted_pdf';
    throw err;
  }
  try {
    return await extractTextFromDoc(doc, {
      maxPages: opts.maxPages ?? DEFAULT_MAX_PAGES,
      includePageMarkers: true,
      yieldControl: opts.yieldControl !== false,
      onProgress: opts.onProgress
    });
  } finally {
    if (typeof loadingTask.destroy === 'function') await loadingTask.destroy();
    else if (doc && typeof doc.destroy === 'function') await doc.destroy();
  }
}
