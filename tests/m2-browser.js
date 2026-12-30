import { runOcrOnPdfBuffer } from '/js/io/ocr.js';
import { markOcrCert } from '/js/io/ocr-core.js';
import { fromText } from '/js/engine/extract.js';
import { build } from '/js/engine/requirements.js';
import { run } from '/js/engine/compare.js';
import { buildReportPdfBytes, makeReportFilename } from '/js/report/pdf-export.js';

const SYNTHETIC_BANNER = 'SYNTHETIC - NOT A REAL CERTIFICATE';
const SYNTHETIC_PHRASE = 'SYNTHETIC TEST PHRASE M2 BROWSER SMOKE 12345';

function makeSyntheticImagePdf(JsPdfCtor) {
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 600;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#111111';
  ctx.font = 'bold 48px Helvetica, Arial, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText(SYNTHETIC_BANNER, 60, 80);

  ctx.font = 'bold 42px Helvetica, Arial, sans-serif';
  ctx.fillText('SYNTHETIC TEST PHRASE', 60, 210);
  ctx.fillText('M2 BROWSER SMOKE 12345', 60, 285);

  ctx.strokeStyle = '#333333';
  ctx.lineWidth = 4;
  ctx.strokeRect(30, 30, canvas.width - 60, canvas.height - 60);

  const dataUrl = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;

  const doc = new JsPdfCtor({ orientation: 'landscape', unit: 'pt', format: 'letter' });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 36;
  const imgW = pageW - margin * 2;
  const imgH = imgW * (600 / 1600);
  doc.addImage(dataUrl, 'PNG', margin, 80, imgW, imgH);
  return doc.output('arraybuffer');
}

function firstFiveAscii(bytes) {
  return String.fromCharCode(...bytes.subarray(0, 5));
}

export async function runM2SmokeTest(logEl, summaryEl) {
  const lines = [];
  let passed = 0;
  let failed = 0;
  const controller = new AbortController();

  const log = msg => {
    lines.push(msg);
    if (logEl) logEl.textContent = lines.join('\n');
  };

  const record = (ok, label, detail) => {
    if (ok) passed++;
    else failed++;
    log(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  };

  if (summaryEl) {
    summaryEl.textContent = 'Running M2 browser smoke test…';
    summaryEl.className = 'hint';
  }
  if (logEl) logEl.textContent = '';

  try {
    const JsPdfCtor = window.jspdf && window.jspdf.jsPDF;
    if (!JsPdfCtor) {
      record(false, 'jsPDF loaded locally', 'window.jspdf.jsPDF is missing');
      return { passed, failed };
    }
    record(true, 'jsPDF loaded locally', 'self-hosted /vendor/jspdf/jspdf.umd.min.js');

    // 1. Generate synthetic image-only PDF (NOT a real insurance certificate)
    const pdfBuf = makeSyntheticImagePdf(JsPdfCtor);
    const pdfBytes = new Uint8Array(pdfBuf);
    const magic = firstFiveAscii(pdfBytes);
    record(
      pdfBytes.byteLength > 0 && magic === '%PDF-',
      'Synthetic image-only PDF generated',
      `${pdfBytes.byteLength} bytes, header="${magic}" (${SYNTHETIC_BANNER})`
    );

    // 2. Run local browser OCR (Tesseract.js worker is terminated in runOcrOnPdfBuffer finally)
    let lastProgressMsg = '';
    const ocrResult = await runOcrOnPdfBuffer(pdfBuf, {
      signal: controller.signal,
      maxOcrPages: 1,
      onProgress: ({ phase, page, total, pageProgress }) => {
        const msg = phase === 'ocr'
          ? `OCR progress: page ${page}/${total} (${pageProgress}%)`
          : `OCR phase: ${phase}`;
        if (msg !== lastProgressMsg && summaryEl) {
          lastProgressMsg = msg;
          summaryEl.textContent = msg;
        }
      }
    });

    const recognized = String(ocrResult.text || '').replace(/\s+/g, ' ').trim();
    const upper = recognized.toUpperCase();
    const matchedTokens = ['SYNTHETIC', 'SMOKE', '12345'].filter(tok => upper.includes(tok));
    record(
      ocrResult.source === 'ocr' && ocrResult.pagesOcr === 1 && matchedTokens.length >= 2,
      'Local Tesseract.js OCR recognized synthetic text',
      `source=${ocrResult.source}, pagesOcr=${ocrResult.pagesOcr}, confidence=${ocrResult.meanConfidence ?? 'n/a'}%, matched=${matchedTokens.join(',') || 'none'}, text="${recognized.slice(0, 140)}"`
    );

    // 3. Verify OCR provenance / conservative non-verified status
    const cert = markOcrCert(fromText(ocrResult.text), {
      pagesOcr: ocrResult.pagesOcr,
      meanConfidence: ocrResult.meanConfidence,
      ocrTruncated: ocrResult.ocrTruncated
    });
    const extractedFields = Object.entries(cert.fields || {})
      .filter(([, f]) => f && f.value !== null && f.value !== '' && f.value !== 'absent' && f.value !== 'n/a' && f.provenance === 'extracted')
      .map(([k]) => k);
    const inferredFields = Object.entries(cert.fields || {})
      .filter(([, f]) => f && f.provenance === 'inferred')
      .map(([k]) => k);
    const req = build({ state: 'TX', trade: 'Roofing', value: 'b', tier: 'p' });
    const guardRun = run(cert, req, {
      ocrUsed: true,
      pageCount: ocrResult.pageCount,
      pagesProcessed: ocrResult.pagesProcessed,
      truncated: ocrResult.truncated,
      ocrTruncated: ocrResult.ocrTruncated
    });
    record(
      cert.source === 'ocr' && extractedFields.length === 0 && guardRun.verdict !== 'verified',
      'OCR provenance downgraded and never verified',
      `cert.source=${cert.source}, inferredCount=${inferredFields.length}, remainingExtracted=${extractedFields.length}, verdict=${guardRun.verdict}`
    );

    // 4. Generate downloadable PDF report from a synthetic OCR result (explicitly tagged inferred / needs_review)
    const now = new Date();
    const syntheticResult = {
      verdict: 'needs_review',
      findings: [
        {
          id: 'ocr',
          label: 'OCR text recognition (synthetic smoke test)',
          status: 'needs_review',
          detail: `${SYNTHETIC_BANNER}. Recognized locally via Tesseract.js (avg confidence ${ocrResult.meanConfidence ?? 'n/a'}%).`,
          evidence: recognized.slice(0, 120) || SYNTHETIC_PHRASE,
          basis: 'certificate',
          provenance: 'inferred',
          confidence: ocrResult.meanConfidence !== null && ocrResult.meanConfidence >= 60 ? 'medium' : 'low'
        }
      ]
    };

    const reportMeta = {
      filename: 'synthetic-m2-browser-smoke.pdf',
      generatedAt: now,
      filenameOut: makeReportFilename(now),
      pageCount: ocrResult.pageCount,
      pagesProcessed: ocrResult.pagesProcessed,
      truncated: ocrResult.truncated,
      ocrUsed: true,
      ocrConfidence: ocrResult.meanConfidence,
      job: { state: 'TX', trade: 'Roofing', valueLabel: 'Synthetic smoke test', tierLabel: 'N/A' }
    };
    const report = buildReportPdfBytes(JsPdfCtor, syntheticResult, reportMeta);
    const reportMagic = firstFiveAscii(report.bytes);
    record(
      report.bytes instanceof Uint8Array && report.bytes.byteLength > 0 && reportMagic === '%PDF-' && report.filename.endsWith('.pdf'),
      'Report PDF generated locally with %PDF- signature',
      `${report.bytes.byteLength} bytes, pages=${report.pageCount}, header="${reportMagic}", filename="${report.filename}"`
    );

    return { passed, failed, ocrResult, reportByteLength: report.bytes.byteLength };
  } catch (err) {
    record(false, 'Unhandled smoke test error', err && err.message ? err.message : String(err));
    return { passed, failed };
  } finally {
    controller.abort();
    const status = failed === 0 ? 'PASS' : 'FAIL';
    if (summaryEl) {
      summaryEl.textContent = `${status} — ${passed} passed, ${failed} failed`;
      summaryEl.className = failed === 0 ? 'verdict v-verified' : 'verdict v-non';
    }
  }
}
