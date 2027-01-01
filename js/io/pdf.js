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

function makeCancelError(message = 'PDF reading cancelled.') {
  const err = new Error(message);
  err.name = 'AbortError';
  err.code = 'analysis_cancelled';
  return err;
}

function raceWithAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(makeCancelError());
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(makeCancelError());
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(
      val => { signal.removeEventListener('abort', onAbort); resolve(val); },
      err => { signal.removeEventListener('abort', onAbort); reject(err); }
    );
  });
}

export async function extractFromFile(file, opts = {}) {
  const signal = opts.signal || null;
  if (signal && signal.aborted) throw makeCancelError();
  if (!file) throw new Error('No file selected.');
  const maxBytes = opts.maxBytes ?? MAX_PDF_BYTES;
  const sizeCheck = validatePdfSize(file.size, maxBytes);
  if (!sizeCheck.ok) {
    const err = new Error(sizeCheck.error);
    err.code = sizeCheck.code;
    throw err;
  }
  const buf = await raceWithAbort(file.arrayBuffer(), signal);
  return extractFromBuffer(buf, opts);
}

export async function textFromFile(file, opts = {}) {
  const res = await extractFromFile(file, opts);
  return res.text;
}

export async function textFromUrl(url, opts = {}) {
  const res = await fetch(url, opts.signal ? { signal: opts.signal } : undefined);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const extracted = await extractFromBuffer(await raceWithAbort(res.arrayBuffer(), opts.signal || null), opts);
  return extracted.text;
}

export async function extractFromBuffer(buf, opts = {}) {
  const signal = opts.signal || null;
  const loadPdfjs = typeof opts.loadPdfjs === 'function' ? opts.loadPdfjs : lib;
  if (signal && signal.aborted) throw makeCancelError();

  const check = validatePdfBuffer(buf, opts);
  if (!check.ok) {
    const err = new Error(check.error);
    err.code = check.code;
    throw err;
  }
  const pdfjs = await raceWithAbort(loadPdfjs(), signal);
  if (signal && signal.aborted) throw makeCancelError();

  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buf) });
  const destroyLoadingTask = () => {
    if (loadingTask && typeof loadingTask.destroy === 'function') {
      return Promise.resolve(loadingTask.destroy()).catch(() => {});
    }
    return Promise.resolve();
  };
  const onAbort = () => { destroyLoadingTask(); };
  if (signal) signal.addEventListener('abort', onAbort, { once: true });

  let doc;
  try {
    doc = await raceWithAbort(loadingTask.promise, signal);
    if (signal && signal.aborted) throw makeCancelError();
  } catch (e) {
    if (signal) signal.removeEventListener('abort', onAbort);
    await destroyLoadingTask();
    if (signal && signal.aborted) throw makeCancelError();
    if (e && e.code === 'analysis_cancelled') throw e;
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
      onProgress: opts.onProgress,
      signal
    });
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort);
    if (typeof loadingTask.destroy === 'function') await Promise.resolve(loadingTask.destroy()).catch(() => {});
    else if (doc && typeof doc.destroy === 'function') await Promise.resolve(doc.destroy()).catch(() => {});
  }
}
