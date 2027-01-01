# SubProof — Run & Deploy Notes

## Local Development
- Install dependencies: `npm install`
- Primary Express server (`0.0.0.0:3000`): `npm run dev` (or `npm start`)
- Zero-dependency static Node server (`127.0.0.1:4173`): `npm run serve`
- Syntax check: `npm run build`
- Cloudflare Pages output: `npm run build:static` (writes `dist/`)
- Static output test: `npm run test:static-build`
- Unit suite: `npm run test:unit`
- Regression suite: `node tests/regressions.mjs`
- M2 suite: `node tests/m2.mjs`
- Packaging suite: `node tests/packaging.mjs`
- Real-PDF parser suite: `node tests/parser.mjs` (or `npm run test:parser` for full text dump)
- Browser harnesses (while `npm run dev` is running): `/tests/run.html` (Tier C) and `/tests/m2-browser.html` (OCR + report smoke)

## Firebase Emulator Tests (M3.1)\n\nThe Auth and Firestore emulator tests run locally without touching the production Firebase project:\n\n    npm install\n    npm run test:firebase-emulator\n\nThe command starts local Auth (port 9099) and Firestore (port 8080) emulators, runs `tests/firebase-emulator.mjs`, then stops them. Test users and documents exist only in the local emulators. Java is required by the Firebase Emulator Suite.\n\nThis validates emulator behavior only. It does not publish `firestore.rules`, change Firebase Console settings, or prove that the live Firebase project has matching rules.\n\n## M4.1 Local PDF intake security tests

    npm run test:file-security

The browser validates PDF metadata and inspects the file signature locally before enabling analysis. This is input hardening, not cloud storage, encryption at rest, or a substitute for server-side validation if a future upload API is introduced.

## Cloudflare Pages (recommended static deployment)

The repository now has a dedicated static build. It copies only the browser app and the exact self-hosted PDF.js, Tesseract.js, language, and jsPDF runtime files into `dist/`; it does not expose the Node server, tests, or `node_modules/`.

Build locally or in CI:

    npm install --omit=dev
    npm run build:static

Cloudflare Pages Git integration settings:
- Connect the canonical GitHub repository: `luishahn777-create/subproof`.
- Production branch: `main`.
- Framework preset: `None`.
- Build command: `npm install --omit=dev && npm run build:static`.
- Build output directory: `dist`.
- Set the build environment variable `NODE_VERSION` to `24`.

The pull request CI also runs `npm run test:static-build` and uploads the generated `dist/` directory as the `cloudflare-pages-dist` artifact. This validates the build output; it does not deploy the site or connect a Cloudflare account.

## Self-Contained Production Bundle (`subproof.zip`)
Build the reproducible deployment ZIP:

    npm run zip

`scripts/make-zip.mjs` sorts entries lexicographically, uses a fixed DOS timestamp (`2026-01-01 00:00:00`), compresses with DEFLATE (level 6), and copies exact browser runtime assets from `node_modules` into `vendor/` inside the archive.

### Included Runtime Files (27 files)
- App: `index.html`, `css/app.css`, `js/engine/*.js`, `js/io/*.js`, `js/report/*.js`, `js/ui/app.js`
- Node runtime & docs: `server.js`, `scripts/serve.mjs`, `package.json`, `README.md`, `DEPLOY.md`
- Bundled `vendor/` assets:
  - `vendor/pdfjs/pdf.min.mjs`, `vendor/pdfjs/pdf.worker.min.mjs`
  - `vendor/tesseract/tesseract.esm.min.js`, `vendor/tesseract/worker.min.js`
  - `vendor/tesseract-core/tesseract-core-lstm.wasm.js`
  - `vendor/tesseract-core/tesseract-core-simd-lstm.wasm.js`
  - `vendor/tesseract-core/tesseract-core-relaxedsimd-lstm.wasm.js`
  - `vendor/tesseract-lang/eng.traineddata.gz`
  - `vendor/jspdf/jspdf.umd.min.js`

### Excluded From `subproof.zip`
- `tests/` (all test scripts, harnesses, and real-PDF fixtures)
- `*.pdf` (no sample or uploaded PDFs)
- `.github/` (CI workflow files)
- `node_modules/`
- `.git/`, `.gitignore`, `.env`, `.env.*`, `*.pem`, `*.key`, and any secrets

## Deployment Steps (From Extracted `subproof.zip`)
Extract into a clean directory:

    unzip subproof.zip -d subproof-deploy
    cd subproof-deploy

Choose one of three hosting modes:

### Option A — Pure Static Host (S3, Netlify, Cloudflare Pages, nginx)
Upload `index.html`, `css/`, `js/`, and `vendor/` as-is.
- Serve `.mjs` and `.js` as `text/javascript`, `.wasm` as `application/wasm`, `.gz` as `application/gzip`.
- Do not double-compress or strip `eng.traineddata.gz` as `Content-Encoding: gzip` (Tesseract.js fetches the `.gz` bytes and decompresses them in the browser worker).
- No Node.js runtime or `npm install` is required.

### Option B — Zero-Install Node Static Server
    PORT=8080 HOST=0.0.0.0 node scripts/serve.mjs

- Requires Node.js 20+ only — **no `npm install` needed**.
- Serves `/`, `/index.html`, `/css/*`, `/js/*`, and bundled `/vendor/*` with `X-Content-Type-Options: nosniff`.
- Blocks `/server.js`, `/package.json`, `/scripts/*`, and dotfiles (`404`).

### Option C — Express Server (`server.js`)
    npm install --omit=dev
    PORT=8080 npm start

- Prefers bundled `vendor/` assets when present (falling back to `node_modules/` in development).
- Mounts `/tests` only if a `tests/` directory exists (absent in the production bundle).
- No environment variables or API keys are required.

## Privacy & Runtime Model
All PDF parsing, local OCR, compliance checks, and PDF report generation execute locally in the browser; uploaded documents are never transmitted to the server or any external SaaS/API.


## M14 manual pilot verification checklist
See [the operator checklist](docs/M14-manual-pilot-operator-checklist.md). It is a read-only preparation guide first; do not publish rules, create indexes/accounts, modify live data, enable billing, or connect Cloudflare/R2 without separate explicit authorization. The live Firebase configuration remains unverified.
