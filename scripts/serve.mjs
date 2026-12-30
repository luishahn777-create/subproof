import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const ROOT_PREFIX = ROOT.endsWith(sep) ? ROOT : ROOT + sep;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip'
};
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';

const VENDOR_MAP = {
  '/vendor/pdfjs/pdf.min.mjs': ['vendor/pdfjs/pdf.min.mjs', 'node_modules/pdfjs-dist/build/pdf.min.mjs'],
  '/vendor/pdfjs/pdf.worker.min.mjs': ['vendor/pdfjs/pdf.worker.min.mjs', 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'],
  '/vendor/tesseract/tesseract.esm.min.js': ['vendor/tesseract/tesseract.esm.min.js', 'node_modules/tesseract.js/dist/tesseract.esm.min.js'],
  '/vendor/tesseract/worker.min.js': ['vendor/tesseract/worker.min.js', 'node_modules/tesseract.js/dist/worker.min.js'],
  '/vendor/tesseract-lang/eng.traineddata.gz': ['vendor/tesseract-lang/eng.traineddata.gz', 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'],
  '/vendor/jspdf/jspdf.umd.min.js': ['vendor/jspdf/jspdf.umd.min.js', 'node_modules/jspdf/dist/jspdf.umd.min.js']
};

function resolveVendor(bundledRel, nodeModulesRel) {
  const bundled = join(ROOT, bundledRel);
  if (existsSync(bundled)) return bundled;
  return join(ROOT, nodeModulesRel);
}

function mapPath(urlPath) {
  if (urlPath === '/' || urlPath === '/index.html') return join(ROOT, 'index.html');
  if (urlPath === '/firebase-applet-config.json') return join(ROOT, 'firebase-applet-config.json');
  if (VENDOR_MAP[urlPath]) return resolveVendor(VENDOR_MAP[urlPath][0], VENDOR_MAP[urlPath][1]);
  if (urlPath.startsWith('/vendor/tesseract-core/')) {
    const coreFile = urlPath.slice('/vendor/tesseract-core/'.length);
    if (!/^tesseract-core(?:-[a-z]+)*\.(?:js|wasm|wasm\.js)$/.test(coreFile)) return null;
    return resolveVendor('vendor/tesseract-core/' + coreFile, 'node_modules/tesseract.js-core/' + coreFile);
  }
  if (urlPath.startsWith('/css/') || urlPath.startsWith('/js/')) {
    const rel = urlPath.slice(1);
    if (rel.split('/').some(seg => !seg || seg.startsWith('.'))) return null;
    return join(ROOT, rel);
  }
  return null;
}

createServer(async (req, res) => {
  let path;
  try {
    path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end('bad request');
    return;
  }
  const target = mapPath(path);
  if (!target) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' }).end('not found');
    return;
  }
  const file = resolve(target);
  if (!file.startsWith(ROOT_PREFIX)) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' }).end('forbidden');
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      'content-type': MIME[extname(file)] || 'application/octet-stream',
      'x-content-type-options': 'nosniff'
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' }).end('not found');
  }
}).listen(PORT, HOST, () => console.log(`http://${HOST}:${PORT}`));
