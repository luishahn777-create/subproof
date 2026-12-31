import { MAX_PDF_BYTES, DEFAULT_MAX_PAGES, validatePdfSize, validatePdfBuffer } from './pdf-core.js';
import { DEFAULT_MAX_OCR_PAGES, computeOcrPagePlan, createAbortError } from './ocr-core.js';

const PDFJS_MODULE = '/vendor/pdfjs/pdf.min.mjs';
const PDFJS_WORKER = '/vendor/pdfjs/pdf.worker.min.mjs';
const TESSERACT_MODULE = '/vendor/tesseract/tesseract.esm.min.js';
const TESSERACT_WORKER = '/vendor/tesseract/worker.min.js';
const TESSERACT_CORE_DIR = '/vendor/tesseract-core/';
const TESSERACT_LANG_DIR = '/vendor/tesseract-lang';
const MAX_RENDER_DIM = 2400;

let pdfjsPromise = null;
let tesseractPromise = null;

async function getPdfjs() {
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

async function getCreateWorker() {
  if (!tesseractPromise) {
    tesseractPromise = import(TESSERACT_MODULE).then(mod => {
      const fn = mod?.createWorker || mod?.default?.createWorker;
      if (typeof fn !== 'function') throw new Error('Tesseract.js failed to load.');
      return fn;
    }).catch(err => {
      tesseractPromise = null;
      throw err;
    });
  }
  return tesseractPromise;
}

export async function runOcrOnFile(file, opts = {}) {
  if (!file) throw new Error('No file selected.');
  const sizeCheck = validatePdfSize(file.size, opts.maxBytes ?? MAX_PDF_BYTES);
  if (!sizeCheck.ok) {
    const err = new Error(sizeCheck.error);
    err.code = sizeCheck.code;
    throw err;
  }
  const buf = await file.arrayBuffer();
  return runOcrOnPdfBuffer(buf, opts);
}

export async function runOcrOnPdfBuffer(buf, opts = {}) {
  const signal = opts.signal || null;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const rawOcrCap = Number(opts.maxOcrPages);
  const rawPdfCap = Number(opts.maxPages);
  const ocrCap = Number.isFinite(rawOcrCap) && rawOcrCap > 0 ? Math.floor(rawOcrCap) : DEFAULT_MAX_OCR_PAGES;
  const pdfCap = Number.isFinite(rawPdfCap) && rawPdfCap > 0 ? Math.min(Math.floor(rawPdfCap), DEFAULT_MAX_PAGES) : DEFAULT_MAX_PAGES;
  const maxPages = Math.min(ocrCap, pdfCap);

  if (signal && signal.aborted) throw createAbortError();

  const check = validatePdfBuffer(buf, opts);
  if (!check.ok) {
    const err = new Error(check.error);
    err.code = check.code;
    throw err;
  }

  if (onProgress) onProgress({ phase: 'load_pdf', page: 0, total: 0, pageProgress: 0 });
  const pdfjs = await getPdfjs();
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

  const plan = computeOcrPagePlan(doc.numPages, maxPages);
  let worker = null;
  let activePage = 0;

  try {
    if (signal && signal.aborted) throw createAbortError();
    if (plan.pagesToOcr === 0) {
      return {
        text: '',
        pageCount: plan.pageCount,
        pagesProcessed: 0,
        pagesOcr: 0,
        truncated: false,
        ocrTruncated: false,
        meanConfidence: null,
        source: 'ocr'
      };
    }

    if (onProgress) onProgress({ phase: 'load_ocr', page: 0, total: plan.pagesToOcr, pageProgress: 0 });
    const createWorker = await getCreateWorker();
    const origin = window.location.origin;
    worker = await createWorker('eng', 1, {
      workerPath: origin + TESSERACT_WORKER,
      corePath: origin + TESSERACT_CORE_DIR,
      langPath: origin + TESSERACT_LANG_DIR,
      cacheMethod: 'none',
      logger: m => {
        if (onProgress && m && m.status === 'recognizing text' && activePage > 0) {
          onProgress({
            phase: 'ocr',
            page: activePage,
            total: plan.pagesToOcr,
            pageProgress: Math.round((Number(m.progress) || 0) * 100)
          });
        }
      }
    });

    if (signal && signal.aborted) throw createAbortError();

    const terminateWorker = () => {
      if (!worker) return Promise.resolve();
      const w = worker;
      worker = null;
      return typeof w.terminate === 'function' ? w.terminate().catch(() => {}) : Promise.resolve();
    };
    const onAbort = () => { terminateWorker(); };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    const parts = [];
    const confidences = [];
    try {
      for (let i = 1; i <= plan.pagesToOcr; i++) {
        if (signal && signal.aborted) throw createAbortError();
        activePage = i;
        if (onProgress) onProgress({ phase: 'render', page: i, total: plan.pagesToOcr, pageProgress: 0 });

        const page = await doc.getPage(i);
        const baseViewport = page.getViewport({ scale: 1 });
        const desiredScale = 2.0;
        const maxSide = Math.max(baseViewport.width, baseViewport.height) * desiredScale;
        const scale = maxSide > MAX_RENDER_DIM ? (MAX_RENDER_DIM / Math.max(baseViewport.width, baseViewport.height)) : desiredScale;
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          canvas.width = 0;
          canvas.height = 0;
          throw new Error('Could not initialize canvas context for OCR.');
        }

        try {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          if (signal && signal.aborted) throw createAbortError();
          if (onProgress) onProgress({ phase: 'ocr', page: i, total: plan.pagesToOcr, pageProgress: 0 });
          const res = await worker.recognize(canvas);
          if (signal && signal.aborted) throw createAbortError();
          const pageText = (res && res.data && res.data.text) ? res.data.text.trim() : '';
          const conf = res && res.data && Number.isFinite(res.data.confidence) ? res.data.confidence : null;
          if (conf !== null) confidences.push(conf);
          parts.push('--- PAGE ' + i + ' ---\n' + pageText);
        } finally {
          canvas.width = 0;
          canvas.height = 0;
          if (typeof page.cleanup === 'function') page.cleanup();
        }

        if (i < plan.pagesToOcr) {
          await new Promise(resolve => setTimeout(resolve, 0));
        }
      }
    } finally {
      if (signal) signal.removeEventListener('abort', onAbort);
    }

    const meanConfidence = confidences.length
      ? Math.round(confidences.reduce((sum, n) => sum + n, 0) / confidences.length)
      : null;

    return {
      text: parts.join('\n'),
      pageCount: plan.pageCount,
      pagesProcessed: plan.pagesToOcr,
      pagesOcr: plan.pagesToOcr,
      truncated: plan.ocrTruncated,
      ocrTruncated: plan.ocrTruncated,
      meanConfidence,
      source: 'ocr'
    };
  } catch (e) {
    if (signal && signal.aborted) throw createAbortError();
    if (e && e.code === 'ocr_cancelled') throw e;
    const msg = e && e.message ? e.message : 'Unexpected OCR failure.';
    const err = new Error('Local OCR failed: ' + msg);
    err.code = 'ocr_failed';
    throw err;
  } finally {
    if (worker) {
      const w = worker;
      worker = null;
      if (typeof w.terminate === 'function') await w.terminate().catch(() => {});
    }
    if (typeof loadingTask.destroy === 'function') {
      await loadingTask.destroy();
    } else if (doc && typeof doc.destroy === 'function') {
      await doc.destroy();
    }
  }
}
