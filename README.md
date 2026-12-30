# SubProof — M2 Local OCR & PDF Report Export

Certificate-of-insurance (ACORD 25) requirement checker. Browser-side PDF parsing, optional local OCR, and downloadable PDF compliance reports with no backend analysis, no uploaded document transmission, and no paid services.

## Current Status (Milestone M2)
- Deterministic engine (`guard`, `extract`, `requirements`, `compare`, `render`) active.
- Self-hosted open-source browser assets (no external CDN at runtime):
  - `pdfjs-dist` (`4.x`, Apache-2.0) at `/vendor/pdfjs/`
  - `tesseract.js` (`7.x`, Apache-2.0), `tesseract.js-core` LSTM WASM cores (`7.x`, Apache-2.0), and `@tesseract.js-data/eng` (`4.0.0_best_int`, 2.9 MB, MIT) at `/vendor/tesseract/`, `/vendor/tesseract-core/`, and `/vendor/tesseract-lang/`
  - `jspdf` (`4.x`, MIT) at `/vendor/jspdf/`
- Enforces 15 MB upload limit, `%PDF-` signature validation, corrupted/password error handling, and yielding multi-page processing up to 50 pages with explicit truncation warning.
- **Scanned PDF detection & local OCR:** when a PDF has no or minimal embedded text (`< 40` non-space chars or `< 25` alphanumeric chars), SubProof offers an explicit **Run local OCR (stays in browser)** action with progress display, cancellation, and a 10-page OCR cap. All OCR-derived fields are downgraded to `provenance: 'inferred'` (`low` or `medium` confidence) and cannot produce `verified` outcomes.
- **Downloadable PDF compliance report:** exports a local multi-page PDF containing verdict, timestamp, filename, page count, extraction mode (text vs. OCR + average confidence), job profile, grouped findings with basis/provenance/confidence/evidence, limitations, and legal disclaimer.
- **Self-contained deployment bundle:** `npm run zip` produces a deterministic, reproducible `subproof.zip` with bundled `vendor/` assets and zero `tests/`, `.github/`, `.env`, test PDFs, or `node_modules/`.
- Preliminary requirement thresholds are examples only and do not constitute legal advice. State selection does not yet modify requirements.

## Run (Development)
    npm install
    npm run dev        → http://localhost:3000  (Express server.js)
    npm run serve      → http://localhost:4173  (zero-dependency Node server)

## Build & Deploy (Self-Contained ZIP)
    npm run zip        → builds deterministic subproof.zip with bundled vendor/ assets

Extract `subproof.zip` and choose any deployment mode (see `DEPLOY.md` for full details):
- **Static host:** upload `index.html`, `css/`, `js/`, and `vendor/` directly (no Node required).
- **Zero-install Node server:** `node scripts/serve.mjs` (no `npm install` required; serves bundled `vendor/`).
- **Express server:** `npm install --omit=dev && npm start` (runs `server.js`, serves bundled `vendor/`).

## Tests & Checks
- Build syntax: `npm run build`
- Tier A (unit, 31 fixtures): `npm run test:unit`
- Regressions: `node tests/regressions.mjs`
- M2 (OCR fallback, provenance, PDF report export, offline assets): `node tests/m2.mjs`
- Packaging bundle & standalone serve smoke check: `node tests/packaging.mjs`
- Tier B (real PDFs in `tests/pdfs/*.pdf`; exits non-zero if missing/skipped): `npm run test:parser`
- Tier C (browser harness, synthetic PDFs, self-hosted jsPDF): open `/tests/run.html` in a browser
- M2 browser OCR smoke test: open `/tests/m2-browser.html` in a browser

## Real PDF Sample Sources (not committed to Git)
- https://www.insureon.com/-/media/pdf-downloads/sample-acord-certificate-of-liability-insurance.pdf
- https://fittsandgoodwin.com/wp-content/uploads/2021/12/Subcontractor-Insurance-Sample.pdf
- https://moval.org/departments/media/pdf/SampleInsuranceCertsEndorsements.pdf

## Not Built Yet (Later Milestones)
User authentication, multi-tenant database, private document storage, alerts, billing, admin dashboard, and verified 50-state statutory rules.
