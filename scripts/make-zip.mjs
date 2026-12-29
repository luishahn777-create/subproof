import { createWriteStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, 'subproof.zip');

const INCLUDE = [
  'index.html', 'css/app.css',
  'js/engine/guard.js', 'js/engine/extract.js', 'js/engine/requirements.js',
  'js/engine/compare.js', 'js/report/render.js', 'js/io/pdf.js', 'js/ui/app.js',
  'tests/synthetic.mjs', 'tests/real.mjs', 'tests/unit.mjs', 'tests/parser.mjs',
  'tests/run.html', 'tests/tier-c.js', 'tests/pdfs/.gitkeep',
  'scripts/serve.mjs', 'scripts/make-zip.mjs',
  'package.json', 'README.md', 'DEPLOY.md', '.gitignore',
  '.github/workflows/test.yml'
];

const TABLE = (() => {
  const t = new Int32Array(256);
  for (let i = 0; i < 256; i++) { let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c; }
  return t;
})();

const crc32 = buf => {
  let c = 0xFFFFFFFF;
  for (const b of buf) c = TABLE[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
};

const d = new Date();
const TIME = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() / 2)) & 0xFFFF;
const DATE = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;

const entries = [];
for (const rel of INCLUDE) {
  try {
    const s = await stat(join(ROOT, rel));
    if (!s.isFile()) continue;
    const data = await readFile(join(ROOT, rel));
    entries.push({ name: rel.split(sep).join('/'), data, crc: crc32(data) });
  } catch { console.warn('missing, skipped:', rel); }
}

const out = createWriteStream(OUT);
let offset = 0;
const central = [];

for (const e of entries) {
  const name = Buffer.from(e.name, 'utf8');
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 6); local.writeUInt16LE(0, 8);
  local.writeUInt16LE(TIME, 10); local.writeUInt16LE(DATE, 12);
  local.writeUInt32LE(e.crc, 14); local.writeUInt32LE(e.data.length, 18);
  local.writeUInt32LE(e.data.length, 22); local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28);
  out.write(local); out.write(name); out.write(e.data);

  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6);
  cd.writeUInt16LE(0, 8); cd.writeUInt16LE(0, 10);
  cd.writeUInt16LE(TIME, 12); cd.writeUInt16LE(DATE, 14);
  cd.writeUInt32LE(e.crc, 16); cd.writeUInt32LE(e.data.length, 20);
  cd.writeUInt32LE(e.data.length, 24); cd.writeUInt16LE(name.length, 28);
  cd.writeUInt32LE(offset, 42);
  central.push({ cd, name });
  offset += local.length + name.length + e.data.length;
}

const cdStart = offset;
for (const c of central) { out.write(c.cd); out.write(c.name); offset += c.cd.length + c.name.length; }

const eocd = Buffer.alloc(22);
eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8);
eocd.writeUInt16LE(entries.length, 10); eocd.writeUInt32LE(offset - cdStart, 12);
eocd.writeUInt32LE(cdStart, 16);
out.write(eocd); out.end();

console.log(`${entries.length} files → ${relative(ROOT, OUT)}`);
