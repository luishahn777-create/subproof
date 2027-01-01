import { cp, mkdir, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = resolve(process.argv[2] || join(ROOT, 'dist'));
const ASSETS = [
  'index.html',
  'css/app.css',
  'firebase-applet-config.json',
  'js/cloud/auth-state.js',
  'js/cloud/demo-store.js',
  'js/cloud/firebase-client.js',
  'js/cloud/schema.js',
  'js/cloud/synthetic-demo.js',
  'js/engine/compare.js',
  'js/engine/extract.js',
  'js/engine/guard.js',
  'js/engine/requirements.js',
  'js/storage/document-store.js',
  'js/storage/document-policy.js',
  'js/io/file-security.js',
  'js/io/ocr-core.js',
  'js/io/ocr.js',
  'js/io/pdf-core.js',
  'js/io/pdf.js',
  'js/report/pdf-export.js',
  'js/report/render.js',
  'js/ui/app.js',
  'js/ui/support.js',
  'js/ui/workspace.js',
  'vendor/jspdf/jspdf.umd.min.js',
  'vendor/pdfjs/pdf.min.mjs',
  'vendor/pdfjs/pdf.worker.min.mjs',
  'vendor/tesseract-core/tesseract-core-lstm.wasm.js',
  'vendor/tesseract-core/tesseract-core-relaxedsimd-lstm.wasm.js',
  'vendor/tesseract-core/tesseract-core-simd-lstm.wasm.js',
  'vendor/tesseract-lang/eng.traineddata.gz',
  'vendor/tesseract/tesseract.esm.min.js',
  'vendor/tesseract/worker.min.js'
];

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

for (const rel of ASSETS) {
  const source = resolve(ROOT, 'node_modules', rel.startsWith('vendor/') ? vendorSource(rel) : rel);
  const localSource = rel.startsWith('vendor/') ? source : resolve(ROOT, rel);
  const target = resolve(OUT, rel);
  if (!localSource.startsWith(ROOT + '/') || !target.startsWith(OUT + '/')) {
    throw new Error('Unsafe build path: ' + rel);
  }
  const info = await stat(localSource).catch(() => null);
  if (!info?.isFile() || info.size === 0) {
    throw new Error('Required Cloudflare Pages asset missing or empty: ' + localSource);
  }
  await mkdir(dirname(target), { recursive: true });
  await cp(localSource, target);
}

function vendorSource(rel) {
  const map = {
    'vendor/jspdf/jspdf.umd.min.js': 'jspdf/dist/jspdf.umd.min.js',
    'vendor/pdfjs/pdf.min.mjs': 'pdfjs-dist/build/pdf.min.mjs',
    'vendor/pdfjs/pdf.worker.min.mjs': 'pdfjs-dist/build/pdf.worker.min.mjs',
    'vendor/tesseract-core/tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
    'vendor/tesseract-core/tesseract-core-relaxedsimd-lstm.wasm.js': 'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
    'vendor/tesseract-core/tesseract-core-simd-lstm.wasm.js': 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
    'vendor/tesseract-lang/eng.traineddata.gz': '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
    'vendor/tesseract/tesseract.esm.min.js': 'tesseract.js/dist/tesseract.esm.min.js',
    'vendor/tesseract/worker.min.js': 'tesseract.js/dist/worker.min.js'
  };
  const mapped = map[rel];
  if (!mapped) throw new Error('Unmapped vendor asset: ' + rel);
  return mapped;
}

console.log('Cloudflare Pages static build complete: ' + ASSETS.length + ' files → ' + OUT);
