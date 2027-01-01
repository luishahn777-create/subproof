import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { inflateRawSync } from 'node:zlib';

const execFileAsync = promisify(execFile);
const ROOT = resolve(new URL('..', import.meta.url).pathname);
const ZIP_PATH = join(ROOT, 'subproof.zip');

const REQUIRED_PATHS = [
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
  'package.json',
  'scripts/serve.mjs',
  'server.js',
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

const FORBIDDEN_PATTERNS = [
  /^tests\//i,
  /^\.github\//i,
  /^node_modules\//i,
  /^\.git\//i,
  /^\.env($|\.)/i,
  /\.pdf$/i,
  /\.(pem|key|p12|pfx)$/i,
  /secrets?/i
];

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

function parseZip(buf) {
  const entries = [];
  let off = 0;
  while (off + 30 <= buf.length && buf.readUInt32LE(off) === 0x04034b50) {
    const method = buf.readUInt16LE(off + 8);
    const modTime = buf.readUInt16LE(off + 10);
    const modDate = buf.readUInt16LE(off + 12);
    const crc = buf.readUInt32LE(off + 14);
    const compSize = buf.readUInt32LE(off + 18);
    const uncompSize = buf.readUInt32LE(off + 22);
    const nameLen = buf.readUInt16LE(off + 26);
    const extraLen = buf.readUInt16LE(off + 28);
    const name = buf.subarray(off + 30, off + 30 + nameLen).toString('utf8');
    const dataStart = off + 30 + nameLen + extraLen;
    const comp = buf.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) data = comp;
    else if (method === 8) data = inflateRawSync(comp);
    else throw new Error(`Unsupported ZIP method ${method} for ${name}`);
    assert.equal(data.length, uncompSize, `Size mismatch for ${name}`);
    assert.equal(crc32(data), crc, `CRC mismatch for ${name}`);
    entries.push({ name, method, modTime, modDate, crc, compSize, uncompSize, data });
    off = dataStart + compSize;
  }
  // Verify Central Directory header follows immediately
  assert.equal(buf.readUInt32LE(off), 0x02014b50, 'Missing ZIP central directory');
  return entries;
}

const sha256 = buf => createHash('sha256').update(buf).digest('hex');

async function waitForServer(url, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status > 0) return;
    } catch {
      await new Promise(r => setTimeout(r, 80));
    }
  }
  throw new Error(`Timed out waiting for ${url}`);
}

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('PASS ' + name);
  } catch (e) {
    failed++;
    console.log('FAIL ' + name + '\n      ' + e.message);
  }
}

let zipBuf;
let entries;
let tempDir;

try {
  await test('packaging: regenerates subproof.zip deterministically with identical SHA-256 and fixed timestamps', async () => {
    await execFileAsync(process.execPath, ['scripts/make-zip.mjs'], { cwd: ROOT });
    const first = await readFile(ZIP_PATH);
    await execFileAsync(process.execPath, ['scripts/make-zip.mjs'], { cwd: ROOT });
    const second = await readFile(ZIP_PATH);
    assert.equal(sha256(first), sha256(second), 'ZIP output must be byte-for-byte reproducible');
    zipBuf = second;
    entries = parseZip(zipBuf);
    const names = entries.map(e => e.name);
    const sorted = [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    assert.deepEqual(names, sorted, 'ZIP entries must be sorted deterministically');
    for (const e of entries) {
      assert.equal(e.modTime, 0x0000, `non-fixed time on ${e.name}`);
      assert.equal(e.modDate, 0x5C21, `non-fixed date on ${e.name}`);
    }
  });

  await test('packaging: contains every required runtime and bundled vendor/ asset (non-empty, valid CRC)', async () => {
    const map = new Map(entries.map(e => [e.name, e]));
    for (const req of REQUIRED_PATHS) {
      assert.ok(map.has(req), `missing required ZIP entry: ${req}`);
      assert.ok(map.get(req).uncompSize > 0, `empty ZIP entry: ${req}`);
    }
    const pkg = JSON.parse(map.get('package.json').data.toString('utf8'));
    for (const dep of ['express', 'pdfjs-dist', 'tesseract.js', '@tesseract.js-data/eng', 'jspdf']) {
      assert.ok(pkg.dependencies && pkg.dependencies[dep], `package.json missing dependency ${dep}`);
    }
  });

  await test('packaging: excludes tests/, test PDFs, .github/, .env, node_modules/, and secrets', async () => {
    for (const e of entries) {
      for (const re of FORBIDDEN_PATTERNS) {
        assert.ok(!re.test(e.name), `prohibited path found in ZIP: ${e.name} (matched ${re})`);
      }
    }
  });

  await test('packaging: extracts cleanly into a standalone temp directory without node_modules', async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'subproof-bundle-'));
    for (const e of entries) {
      const target = join(tempDir, e.name);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, e.data);
    }
    const hasNm = await stat(join(tempDir, 'node_modules')).then(() => true, () => false);
    assert.equal(hasNm, false, 'extracted bundle must not contain node_modules');
    const hasTests = await stat(join(tempDir, 'tests')).then(() => true, () => false);
    assert.equal(hasTests, false, 'extracted bundle must not contain tests/');

    // Verify JS syntax inside extracted standalone bundle
    for (const jsRel of REQUIRED_PATHS.filter(p => (p.startsWith('js/') || p === 'server.js' || p === 'scripts/serve.mjs') && p.endsWith('.js') || p.endsWith('.mjs'))) {
      if (jsRel.startsWith('vendor/')) continue;
      await execFileAsync(process.execPath, ['--check', jsRel], { cwd: tempDir });
    }
  });

  await test('packaging: standalone scripts/serve.mjs serves app + every bundled /vendor/* asset and blocks private files', async () => {
    const port = 4319;
    const child = spawn(process.execPath, ['scripts/serve.mjs'], {
      cwd: tempDir,
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
      stdio: 'ignore'
    });
    try {
      const base = `http://127.0.0.1:${port}`;
      await waitForServer(base + '/');
      const checks = [
        ['/', 'text/html'],
        ['/css/app.css', 'text/css'],
        ['/firebase-applet-config.json', 'application/json'],
        ['/js/ui/app.js', 'text/javascript'],
        ['/js/ui/support.js', 'text/javascript'],
        ['/js/ui/workspace.js', 'text/javascript'],
        ['/js/cloud/schema.js', 'text/javascript'],
        ['/js/cloud/synthetic-demo.js', 'text/javascript'],
        ['/js/cloud/auth-state.js', 'text/javascript'],
        ['/js/cloud/demo-store.js', 'text/javascript'],
        ['/js/cloud/firebase-client.js', 'text/javascript'],
        ['/js/io/ocr.js', 'text/javascript'],
        ['/js/report/pdf-export.js', 'text/javascript'],
        ['/vendor/pdfjs/pdf.min.mjs', 'text/javascript'],
        ['/vendor/pdfjs/pdf.worker.min.mjs', 'text/javascript'],
        ['/vendor/tesseract/tesseract.esm.min.js', 'text/javascript'],
        ['/vendor/tesseract/worker.min.js', 'text/javascript'],
        ['/vendor/tesseract-core/tesseract-core-lstm.wasm.js', 'text/javascript'],
        ['/vendor/tesseract-core/tesseract-core-simd-lstm.wasm.js', 'text/javascript'],
        ['/vendor/tesseract-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'text/javascript'],
        ['/vendor/tesseract-lang/eng.traineddata.gz', 'application/gzip'],
        ['/vendor/jspdf/jspdf.umd.min.js', 'text/javascript']
      ];
      for (const [urlPath, expectedMime] of checks) {
        const res = await fetch(base + urlPath);
        assert.equal(res.status, 200, `expected 200 for ${urlPath}, got ${res.status}`);
        assert.ok((res.headers.get('content-type') || '').includes(expectedMime), `bad MIME for ${urlPath}: ${res.headers.get('content-type')}`);
        assert.equal(res.headers.get('x-content-type-options'), 'nosniff', `missing nosniff header for ${urlPath}`);
        const body = await res.arrayBuffer();
        assert.ok(body.byteLength > 0, `empty response body for ${urlPath}`);
      }
      for (const blocked of ['/tests/unit.mjs', '/package.json', '/server.js', '/scripts/serve.mjs', '/.env', '/vendor/tesseract-core/package.json']) {
        const res = await fetch(base + blocked);
        assert.equal(res.status, 404, `expected 404 for ${blocked}, got ${res.status}`);
      }
      const badUri = await fetch(base + '/%E0%A4%A');
      assert.equal(badUri.status, 400, `expected 400 for malformed URI, got ${badUri.status}`);
    } finally {
      child.kill('SIGTERM');
      await new Promise(r => child.once('exit', r));
    }
  });
} finally {
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
}

console.log(`\nPackaging tests: ${passed} passed, ${failed} failed`);
if (zipBuf && entries) {
  console.log(`Bundle: ${zipBuf.length} bytes (${entries.length} files, sha256=${sha256(zipBuf)})`);
}
process.exit(failed ? 1 : 0);
