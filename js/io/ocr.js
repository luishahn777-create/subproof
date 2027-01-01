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

function raceWithAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(createAbortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(createAbortError());
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(
      val => { signal.removeEventListener('abort', onAbort); resolve(val); },
      err => { signal.removeEventListener('abort', onAbort); reject(err); }
    );
  });
}

function abortableDelay(ms, signal) {
  if (!signal) return new Promise(resolve => setTimeout(resolve, ms));
  if (signal.aborted) return Promise.reject(createAbortError());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export async function runOcrOnFile(file, opts = {}) {
  const signal = opts.signal || null;
  if (signal && signal.aborted) throw createAbortError();
  if (!file) throw new Error('No file selected.');
  const sizeCheck = validatePdfSize(file.size, opts.maxBytes ?? MAX_PDF_BYTES);
  if (!sizeCheck.ok) {
    const err = new Error(sizeCheck.error);
    err.code = sizeCheck.code;
    throw err;
  }
  const buf = await raceWithAbort(file.arrayBuffer(), signal);
  return runOcrOnPdfBuffer(buf, opts);
}

export async function runOcrOnPdfBuffer(buf, opts = {}) {
  const signal = opts.signal || null;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const loadPdfjs = typeof opts.loadPdfjs === 'function' ? opts.loadPdfjs : getPdfjs;
  const loadCreateWorker = typeof opts.loadCreateWorker === 'function' ? opts.loadCreateWorker : getCreateWorker;
  const makeCanvas = typeof opts.createCanvas === 'function' ? opts.createCanvas : () => document.createElement('canvas');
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

  if (onProgress && !(signal && signal.aborted)) onProgress({ phase: 'load_pdf', page: 0, total: 0, pageProgress: 0 });
  const pdfjs = await raceWithAbort(loadPdfjs(), signal);
  if (signal && signal.aborted) throw createAbortError();

  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buf) });
  const destroyLoadingTask = () => {
    if (loadingTask && typeof loadingTask.destroy === 'function') {
      return Promise.resolve(loadingTask.destroy()).catch(() => {});
    }
    return Promise.resolve();
  };
  const onLoadAbort = () => { destroyLoadingTask(); };
  if (signal) signal.addEventListener('abort', onLoadAbort, { once: true });

  let doc;
  try {
    doc = await raceWithAbort(loadingTask.promise, signal);
    if (signal && signal.aborted) throw createAbortError();
  } catch (e) {
    await destroyLoadingTask();
    if (signal && signal.aborted) throw createAbortError();
    if (e && e.code === 'ocr_cancelled') throw e;
    const name = e && e.name ? e.name : '';
    if (name === 'PasswordException') {
      const err = new Error('This PDF is password-protected and cannot be analysed.');
      err.code = 'password_protected';
      throw err;
    }
    const err = new Error('PDF could not be parsed (file may be corrupted or unsupported).');
    err.code = 'corrupted_pdf';
    throw err;
  } finally {
    if (signal) signal.removeEventListener('abort', onLoadAbort);
  }

  const plan = computeOcrPagePlan(doc.numPages, maxPages);
  let worker = null;
  let activeRenderTask = null;
  let activePage = 0;

  const terminateWorker = () => {
    if (!worker) return Promise.resolve();
    const w = worker;
    worker = null;
    return typeof w.terminate === 'function' ? Promise.resolve(w.terminate()).catch(() => {}) : Promise.resolve();
  };
  const cancelRender = () => {
    if (!activeRenderTask) return;
    const task = activeRenderTask;
    activeRenderTask = null;
    if (typeof task.cancel === 'function') {
      try { task.cancel(); } catch { /* ignore */ }
    }
  };
  const onAbort = () => {
    cancelRender();
    terminateWorker();
  };
  if (signal) signal.addEventListener('abort', onAbort, { once: true });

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

    if (onProgress && !(signal && signal.aborted)) onProgress({ phase: 'load_ocr', page: 0, total: plan.pagesToOcr, pageProgress: 0 });
    const createWorker = await raceWithAbort(loadCreateWorker(), signal);
    if (signal && signal.aborted) throw createAbortError();

    const origin = typeof opts.origin === 'string'
      ? opts.origin
      : (typeof window !== 'undefined' && window.location ? window.location.origin : '');
    const workerPromise = createWorker('eng', 1, {
      workerPath: origin + TESSERACT_WORKER,
      corePath: origin + TESSERACT_CORE_DIR,
      langPath: origin + TESSERACT_LANG_DIR,
      cacheMethod: 'none',
      logger: m => {
        if (signal && signal.aborted) return;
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
    // Ensure a late-resolving worker after abort is terminated instead of leaking.
    Promise.resolve(workerPromise).then(w => {
      if (signal && signal.aborted && w && typeof w.terminate === 'function') {
        Promise.resolve(w.terminate()).catch(() => {});
      }
    }, () => {});
    worker = await raceWithAbort(workerPromise, signal);
    if (signal && signal.aborted) throw createAbortError();

    const parts = [];
    const confidences = [];
    for (let i = 1; i <= plan.pagesToOcr; i++) {
      if (signal && signal.aborted) throw createAbortError();
      activePage = i;
      if (onProgress) onProgress({ phase: 'render', page: i, total: plan.pagesToOcr, pageProgress: 0 });

      const pagePromise = doc.getPage(i);
      Promise.resolve(pagePromise).then(latePage => {
        if (signal && signal.aborted && latePage && typeof latePage.cleanup === 'function') {
          try { latePage.cleanup(); } catch { /* ignore */ }
        }
      }, () => {});
      const page = await raceWithAbort(pagePromise, signal);
      let pageCleaned = false;
      const cleanupPage = () => {
        if (!pageCleaned && page && typeof page.cleanup === 'function') {
          pageCleaned = true;
          try { page.cleanup(); } catch { /* ignore */ }
        }
      };
      let canvas = null;
      try {
        if (signal && signal.aborted) throw createAbortError();
        const baseViewport = page.getViewport({ scale: 1 });
        const desiredScale = 2.0;
        const maxSide = Math.max(baseViewport.width, baseViewport.height) * desiredScale;
        const scale = maxSide > MAX_RENDER_DIM ? (MAX_RENDER_DIM / Math.max(baseViewport.width, baseViewport.height)) : desiredScale;
        const viewport = page.getViewport({ scale });

        canvas = makeCanvas();
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          throw new Error('Could not initialize canvas context for OCR.');
        }

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const renderTask = page.render({ canvas, canvasContext: ctx, viewport });
        activeRenderTask = renderTask;
        await raceWithAbort(renderTask.promise, signal);
        activeRenderTask = null;
        if (signal && signal.aborted) throw createAbortError();
        if (onProgress) onProgress({ phase: 'ocr', page: i, total: plan.pagesToOcr, pageProgress: 0 });
        const res = await raceWithAbort(worker.recognize(canvas), signal);
        if (signal && signal.aborted) throw createAbortError();
        const pageText = (res && res.data && res.data.text) ? res.data.text.trim() : '';
        const conf = res && res.data && Number.isFinite(res.data.confidence) ? res.data.confidence : null;
        if (conf !== null) confidences.push(conf);
        parts.push('--- PAGE ' + i + ' ---\n' + pageText);
      } finally {
        activeRenderTask = null;
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
        cleanupPage();
      }

      if (i < plan.pagesToOcr) {
        await abortableDelay(0, signal);
      }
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
    if (signal) signal.removeEventListener('abort', onAbort);
    cancelRender();
    await terminateWorker();
    if (typeof loadingTask.destroy === 'function') {
      await Promise.resolve(loadingTask.destroy()).catch(() => {});
    } else if (doc && typeof doc.destroy === 'function') {
      await Promise.resolve(doc.destroy()).catch(() => {});
    }
  }
}
