import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const html = await readFile(new URL('index.html', root), 'utf8');
const css = await readFile(new URL('css/app.css', root), 'utf8');
const readme = await readFile(new URL('README.md', root), 'utf8');

assert.match(html, /<section id="pilot-notice"[^>]*aria-labelledby="pilot-notice-title"/);
assert.match(html, /Early pilot — informational review only/);
assert.match(html, /does not confirm insurance coverage/);
assert.match(html, /Original PDFs and OCR text are processed in this browser/);
assert.match(html, /are not uploaded to SubProof/);
assert.match(html, /minimized analysis summaries/);
assert.match(html, /contract-requirement snapshots/);
assert.match(html, /Private cloud PDF storage is not enabled/);
assert.match(html, /Local Demo Mode keeps its workspace data in this browser only/);
assert.match(css, /\.pilot-notice/);
assert.match(readme, /M9 zero-cost pilot readiness/);

console.log('M9 pilot notice checks: 10 passed, 0 failed');
