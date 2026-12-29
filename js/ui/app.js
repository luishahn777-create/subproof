import { fromText } from '../engine/extract.js';
import { build } from '../engine/requirements.js';
import { run } from '../engine/compare.js';
import { render } from '../report/render.js';
import { textFromFile } from '../io/pdf.js';

const $ = id => document.getElementById(id);
const fileInput = $('file'), button = $('analyse'), out = $('out'), hint = $('hint');
const esc = s => String(s).replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));

fileInput.addEventListener('change', () => {
  const has = fileInput.files.length > 0;
  button.disabled = !has;
  hint.textContent = has
    ? fileInput.files[0].name + ' — ' + Math.round(fileInput.files[0].size / 1024) + ' KB'
    : 'Text-based PDF only. Scanned documents are not supported yet.';
});

button.addEventListener('click', async () => {
  button.disabled = true;
  out.hidden = false;
  out.innerHTML = '<div class="card"><p class="hint">Reading…</p></div>';
  try {
    const text = await textFromFile(fileInput.files[0]);
    if (!text.replace(/--- PAGE \d+ ---/g, '').trim()) {
      out.innerHTML = '<div class="card"><div class="disc">No text layer found. This is a scanned PDF; OCR is not implemented.</div></div>';
      return;
    }
    const req = build({ state: $('state').value, trade: $('trade').value, value: $('value').value, tier: $('tier').value });
    const result = run(fromText(text), req, {});
    out.innerHTML = '<div class="card">' + render(result) + '</div><div class="card"><h2>Extracted text</h2><pre>' + esc(text) + '</pre></div>';
  } catch (e) {
    out.innerHTML = '<div class="card"><div class="disc">Unreadable: ' + esc(e.message) + '</div></div>';
  } finally { button.disabled = false; }
});
