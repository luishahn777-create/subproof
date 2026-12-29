const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
let configured = false;

function lib() {
  const g = globalThis.pdfjsLib;
  if (!g) throw new Error('pdf.js not loaded');
  if (!configured) { g.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; configured = true; }
  return g;
}

export async function textFromFile(file) {
  return textFromBuffer(await file.arrayBuffer());
}

export async function textFromUrl(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return textFromBuffer(await res.arrayBuffer());
}

async function textFromBuffer(buf) {
  const doc = await lib().getDocument({ data: buf }).promise;
  const pages = [];
  for (let i = 1; i <= Math.min(doc.numPages, 10); i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    const rows = new Map();
    content.items.forEach(it => {
      const y = Math.round(it.transform[5]);
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push(it.str);
    });
    pages.push('--- PAGE ' + i + ' ---');
    [...rows.keys()].sort((a, b) => b - a).forEach(y => pages.push(rows.get(y).join(' ')));
  }
  return pages.join('\n');
}
