import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, readFile, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { resolve, join } from 'node:path';

const execFileAsync = promisify(execFile);
const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DIST = join(ROOT, 'dist');
const REQUIRED = [
  'index.html', 'css/app.css', 'firebase-applet-config.json',
  'js/cloud/auth-state.js', 'js/cloud/demo-store.js', 'js/cloud/firebase-client.js', 'js/cloud/schema.js', 'js/cloud/synthetic-demo.js',
  'js/engine/compare.js', 'js/engine/extract.js', 'js/engine/guard.js', 'js/engine/requirements.js',
  'js/io/file-security.js', 'js/io/ocr-core.js', 'js/io/ocr.js', 'js/io/pdf-core.js', 'js/io/pdf.js',
  'js/report/pdf-export.js', 'js/report/render.js', 'js/storage/document-policy.js', 'js/storage/document-store.js', 'js/ui/app.js', 'js/ui/support.js', 'js/ui/workspace.js',
  'vendor/jspdf/jspdf.umd.min.js', 'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs',
  'vendor/tesseract-core/tesseract-core-lstm.wasm.js',
  'vendor/tesseract-core/tesseract-core-relaxedsimd-lstm.wasm.js',
  'vendor/tesseract-core/tesseract-core-simd-lstm.wasm.js',
  'vendor/tesseract-lang/eng.traineddata.gz',
  'vendor/tesseract/tesseract.esm.min.js', 'vendor/tesseract/worker.min.js'
];

await execFileAsync(process.execPath, ['scripts/build-static.mjs'], { cwd: ROOT });
for (const rel of REQUIRED) {
  const file = join(DIST, rel);
  await access(file);
  const info = await stat(file);
  assert.ok(info.isFile() && info.size > 0, 'missing or empty: ' + rel);
}
const html = await readFile(join(DIST, 'index.html'), 'utf8');
assert.match(html, /\/css\/app\.css/);
assert.match(html, /\/js\/ui\/app\.js/);
const config = JSON.parse(await readFile(join(DIST, 'firebase-applet-config.json'), 'utf8'));
assert.ok(config && typeof config === 'object' && Object.keys(config).length > 0);
for (const forbidden of ['node_modules', 'tests', '.git', 'server.js', 'package.json']) {
  await assert.rejects(access(join(DIST, forbidden)));
}
console.log('Cloudflare Pages static build: ' + REQUIRED.length + ' required assets verified, no server/tests/dependencies included.');
