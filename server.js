import express from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

function resolveAsset(bundledRel, nodeModulesRel) {
  const bundled = join(__dirname, bundledRel);
  if (existsSync(bundled)) return bundled;
  return join(__dirname, nodeModulesRel);
}

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});
app.use('/css', express.static(join(__dirname, 'css')));
app.use('/js', express.static(join(__dirname, 'js')));
if (existsSync(join(__dirname, 'tests'))) {
  app.use('/tests', express.static(join(__dirname, 'tests')));
}

app.get('/vendor/pdfjs/pdf.min.mjs', (req, res) => {
  res.type('text/javascript').sendFile(resolveAsset('vendor/pdfjs/pdf.min.mjs', 'node_modules/pdfjs-dist/build/pdf.min.mjs'));
});
app.get('/vendor/pdfjs/pdf.worker.min.mjs', (req, res) => {
  res.type('text/javascript').sendFile(resolveAsset('vendor/pdfjs/pdf.worker.min.mjs', 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'));
});
app.get('/vendor/tesseract/tesseract.esm.min.js', (req, res) => {
  res.type('text/javascript').sendFile(resolveAsset('vendor/tesseract/tesseract.esm.min.js', 'node_modules/tesseract.js/dist/tesseract.esm.min.js'));
});
app.get('/vendor/tesseract/worker.min.js', (req, res) => {
  res.type('text/javascript').sendFile(resolveAsset('vendor/tesseract/worker.min.js', 'node_modules/tesseract.js/dist/worker.min.js'));
});
app.get('/vendor/tesseract-lang/eng.traineddata.gz', (req, res) => {
  res.type('application/gzip').sendFile(resolveAsset('vendor/tesseract-lang/eng.traineddata.gz', 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'));
});
app.get('/vendor/tesseract-core/:file', (req, res) => {
  const file = req.params.file;
  if (!/^tesseract-core(?:-[a-z]+)*\.(?:js|wasm|wasm\.js)$/.test(file)) {
    res.status(404).type('text/plain').send('not found');
    return;
  }
  const target = resolveAsset('vendor/tesseract-core/' + file, 'node_modules/tesseract.js-core/' + file);
  if (!existsSync(target)) {
    res.status(404).type('text/plain').send('not found');
    return;
  }
  if (file.endsWith('.wasm')) res.type('application/wasm');
  else res.type('text/javascript');
  res.sendFile(target);
});
app.get('/vendor/jspdf/jspdf.umd.min.js', (req, res) => {
  res.type('text/javascript').sendFile(resolveAsset('vendor/jspdf/jspdf.umd.min.js', 'node_modules/jspdf/dist/jspdf.umd.min.js'));
});

app.get('/firebase-applet-config.json', (req, res) => {
  const cfgPath = join(__dirname, 'firebase-applet-config.json');
  if (!existsSync(cfgPath)) {
    res.status(404).type('text/plain').send('not found');
    return;
  }
  res.type('application/json').sendFile(cfgPath);
});

app.get('/', (req, res) => {
  res.sendFile(join(__dirname, 'index.html'));
});

app.get('/index.html', (req, res) => {
  res.sendFile(join(__dirname, 'index.html'));
});

app.use((req, res) => {
  res.status(404).type('text/plain').send('not found');
});

app.listen(PORT, HOST, () => {
  console.log(`SubProof running at http://${HOST}:${PORT}`);
});
