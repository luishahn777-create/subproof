import { createWriteStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { deflateRawSync } from 'node:zlib';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = resolve(process.argv[2] || join(ROOT, 'subproof.zip'));

// Exact mapping: ZIP path -> source path relative to project root.
// Browser vendor assets are copied directly from node_modules into vendor/ inside the ZIP
// so the extracted bundle runs standalone without node_modules on static hosts or scripts/serve.mjs.
const ASSET_MAP = [
  // App entry, styles, and runtime JS
  ['index.html', 'index.html'],
  ['css/app.css', 'css/app.css'],
  ['firebase-applet-config.json', 'firebase-applet-config.json'],
  ['js/cloud/auth-state.js', 'js/cloud/auth-state.js'],
  ['js/cloud/demo-store.js', 'js/cloud/demo-store.js'],
  ['js/cloud/firebase-client.js', 'js/cloud/firebase-client.js'],
  ['js/cloud/schema.js', 'js/cloud/schema.js'],
  ['js/cloud/synthetic-demo.js', 'js/cloud/synthetic-demo.js'],
  ['js/engine/compare.js', 'js/engine/compare.js'],
  ['js/engine/extract.js', 'js/engine/extract.js'],
  ['js/engine/guard.js', 'js/engine/guard.js'],
  ['js/engine/requirements.js', 'js/engine/requirements.js'],
  ['js/storage/document-store.js', 'js/storage/document-store.js'],
  ['js/storage/document-policy.js', 'js/storage/document-policy.js'],
  ['js/io/file-security.js', 'js/io/file-security.js'],
  ['js/io/ocr-core.js', 'js/io/ocr-core.js'],
  ['js/io/ocr.js', 'js/io/ocr.js'],
  ['js/io/pdf-core.js', 'js/io/pdf-core.js'],
  ['js/io/pdf.js', 'js/io/pdf.js'],
  ['js/report/pdf-export.js', 'js/report/pdf-export.js'],
  ['js/report/render.js', 'js/report/render.js'],
  ['js/ui/app.js', 'js/ui/app.js'],
  ['js/ui/support.js', 'js/ui/support.js'],
  ['js/ui/workspace.js', 'js/ui/workspace.js'],

  // Minimal Node runtime + deployment docs
  ['DEPLOY.md', 'DEPLOY.md'],
  ['README.md', 'README.md'],
  ['package.json', 'package.json'],
  ['scripts/serve.mjs', 'scripts/serve.mjs'],
  ['server.js', 'server.js'],

  // Self-hosted browser vendor assets (PDF.js, Tesseract.js + LSTM WASM cores + English model, jsPDF)
  ['vendor/jspdf/jspdf.umd.min.js', 'node_modules/jspdf/dist/jspdf.umd.min.js'],
  ['vendor/pdfjs/pdf.min.mjs', 'node_modules/pdfjs-dist/build/pdf.min.mjs'],
  ['vendor/pdfjs/pdf.worker.min.mjs', 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'],
  ['vendor/tesseract-core/tesseract-core-lstm.wasm.js', 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js'],
  ['vendor/tesseract-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['vendor/tesseract-core/tesseract-core-simd-lstm.wasm.js', 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js'],
  ['vendor/tesseract-lang/eng.traineddata.gz', 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'],
  ['vendor/tesseract/tesseract.esm.min.js', 'node_modules/tesseract.js/dist/tesseract.esm.min.js'],
  ['vendor/tesseract/worker.min.js', 'node_modules/tesseract.js/dist/worker.min.js']
];

const FORBIDDEN_ZIP_PATH = /^(?:tests\/|\.github\/|node_modules\/|\.git\/|\.env(?:$|\.)|.*\.pem$|.*\.key$)/i;

const TABLE = (() => {
  const t = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c;
  }
  return t;
})();

const crc32 = buf => {
  let c = 0xFFFFFFFF;
  for (const b of buf) c = TABLE[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
};

// Fixed DOS timestamp (2026-01-01 00:00:00) for reproducible builds
const FIXED_TIME = 0x0000;
const FIXED_DATE = (((2026 - 1980) << 9) | (1 << 5) | 1) & 0xFFFF;

const sortedAssets = [...ASSET_MAP].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
const seenNames = new Set();
const entries = [];
const rootPrefix = ROOT.endsWith(sep) ? ROOT : ROOT + sep;

for (const [zipPath, srcRel] of sortedAssets) {
  if (seenNames.has(zipPath)) throw new Error(`Duplicate ZIP entry: ${zipPath}`);
  seenNames.add(zipPath);
  if (FORBIDDEN_ZIP_PATH.test(zipPath) || zipPath.toLowerCase().endsWith('.pdf')) {
    throw new Error(`Forbidden path in production ZIP: ${zipPath}`);
  }
  const srcPath = resolve(join(ROOT, srcRel));
  if (!srcPath.startsWith(rootPrefix)) {
    throw new Error(`Source path escapes project root: ${srcRel}`);
  }
  const s = await stat(srcPath);
  if (!s.isFile() || s.size === 0) {
    throw new Error(`Required runtime asset missing or empty: ${srcRel}`);
  }
  const raw = await readFile(srcPath);
  const compressed = deflateRawSync(raw, { level: 6 });
  entries.push({
    name: zipPath,
    rawSize: raw.length,
    data: compressed,
    method: 8,
    crc: crc32(raw)
  });
}

await new Promise((resolveDone, rejectDone) => {
  const out = createWriteStream(OUT);
  out.on('error', rejectDone);
  out.on('finish', resolveDone);

  let offset = 0;
  const central = [];

  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);           // version needed
    local.writeUInt16LE(0, 6);            // flags
    local.writeUInt16LE(e.method, 8);     // DEFLATE (8)
    local.writeUInt16LE(FIXED_TIME, 10);
    local.writeUInt16LE(FIXED_DATE, 12);
    local.writeUInt32LE(e.crc, 14);
    local.writeUInt32LE(e.data.length, 18);
    local.writeUInt32LE(e.rawSize, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    out.write(local);
    out.write(name);
    out.write(e.data);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);              // version made by
    cd.writeUInt16LE(20, 6);              // version needed
    cd.writeUInt16LE(0, 8);               // flags
    cd.writeUInt16LE(e.method, 10);       // DEFLATE (8)
    cd.writeUInt16LE(FIXED_TIME, 12);
    cd.writeUInt16LE(FIXED_DATE, 14);
    cd.writeUInt32LE(e.crc, 16);
    cd.writeUInt32LE(e.data.length, 20);
    cd.writeUInt32LE(e.rawSize, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt16LE(0, 30);              // extra length
    cd.writeUInt16LE(0, 32);              // comment length
    cd.writeUInt16LE(0, 34);              // disk start
    cd.writeUInt16LE(0, 36);              // internal attrs
    cd.writeUInt32LE(0, 38);              // external attrs
    cd.writeUInt32LE(offset, 42);
    central.push({ cd, name });
    offset += local.length + name.length + e.data.length;
  }

  const cdStart = offset;
  for (const c of central) {
    out.write(c.cd);
    out.write(c.name);
    offset += c.cd.length + c.name.length;
  }

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(offset - cdStart, 12);
  eocd.writeUInt32LE(cdStart, 16);
  eocd.writeUInt16LE(0, 20);
  out.write(eocd);
  out.end();
});

const zipStat = await stat(OUT);
const totalRaw = entries.reduce((sum, e) => sum + e.rawSize, 0);
console.log(`${entries.length} files (${totalRaw} bytes raw -> ${zipStat.size} bytes zip) → ${relative(ROOT, OUT) || OUT}`);
