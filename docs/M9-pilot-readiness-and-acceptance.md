# M9 Pilot Readiness & Acceptance Checklist

**Canonical repository:** `luishahn777-create/subproof`  
**Last verified:** 2027-01-02 (canonical post-M15 GitHub Actions Node 24 run `53207576285`; all 33 workflow steps passed)  
**Cost constraint:** Zero budget (Spark free plan; no Cloudflare R2, no billing, no paid APIs)

## Acceptance Matrix

| ID | Area | Check | Expected Result | Status | Evidence / Notes |
| --- | --- | --- | --- | --- | --- |
| P-01 | Build | JS syntax check (`npm run build`) | All runtime modules parse cleanly with zero errors | **PASS** | Ran cleanly in container |
| P-02 | Security | Firestore rules lint (`npx eslint firestore.rules`) | Zero security-rules ESLint errors | **PASS** | Ran cleanly in container |
| P-03 | Security | Production dependency audit (`npm audit --omit=dev`) | 0 production vulnerabilities | **PASS** | `found 0 vulnerabilities` |
| P-04 | Intake | Local PDF validation (`npm run test:file-security`) | Rejects wrong MIME/ext, empty/oversized >15 MB, renamed non-PDFs | **PASS** | 6/6 passed |
| P-05 | Privacy | Private storage readiness (`npm run test:storage-readiness`) | Storage adapter disabled fail-closed; rules lock `/documents*` closed | **PASS** | 9/9 passed |
| P-06 | Engine | Unit & regression fixtures (`tests/unit.mjs`, `tests/regressions.mjs`) | Conservative verdicts, AI-checkbox never verified, contract validation | **PASS** | 31/31 unit, 45/45 regressions |
| P-07 | OCR / PDF | M2 OCR & PDF report suite (`tests/m2.mjs`) | Scanned detection, OCR forced `inferred`/`needs_review`, safe PDF export | **PASS** | 14/14 passed |
| P-08 | Workspace | M3 auth state, schema, minimization, pagination (`tests/m3.mjs`) | Exact keys, zero PDF/OCR leakage, tenant/RBAC demo isolation, ID sync | **PASS** | 13/13 passed in canonical CI |
| P-09 | M8 MVP | Verdict integrity, contract PDF basis, stale guard, a11y (`npm run test:m8`) | `not_compliant` persists as `non_compliant`, contract basis shown in PDF | **PASS** | 5/5 passed |
| P-10 | M9 Support | Safe local support/defect report (`npm run test:m9`) | No invented email, no network calls, redacts emails/phones/`%PDF-` | **PASS — automated** | `tests/m9-pilot.mjs` passed in canonical Node 24 CI; manual browser UX check still pending |
| P-11 | M9/M10 Demo | Fictional synthetic-data demo (`npm run test:m9`) | 100% fictional data, retry-safe idempotent seed, Redwood=`needs_review`, demo-only gating, zero leakage | **PASS — automated** | Canonical Node 24 CI plus M10 regression assertions; manual visual check still pending |
| P-12 | Packaging | Deterministic ZIP (`node tests/packaging.mjs`) | Identical SHA-256, serves all `/vendor/*` + M9 modules, blocks secrets | **PASS** | 5/5 passed |
| P-13 | Static Build | Cloudflare Pages dist check (`npm run test:static-build`) | All required assets present, no `server.js`/`tests`/`node_modules` | **PASS** | 33 required assets verified |
| P-14 | Emulator | Firebase Auth & Firestore emulator tests (`npm run test:firebase-emulator`) | All emulator auth & rules tests pass | **PASS — CI** | Canonical post-M15 Node 24 GitHub Actions run `53207576285` completed successfully |
| P-15 | Real PDFs | Real PDF parser fixtures (`npm run test:parser`) | Public sample PDFs parse with expected extraction | **PASS — CI** | CI downloaded and verified the three source PDFs; Tier B parser tests passed in run `53207576285` |
| P-16 | Live Rules | Deploy verified rules to `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05` | Canonical `main` rules (incl. `reviewTasks` & M5–M6) deployed | **BLOCKED — live verification** | Canonical `main` contains M5–M7 and CI validates the rules, but the currently deployed Console rules have not been compared or published. Complete checklist A3 first; publish only after explicit owner authorization. See `docs/M9-firebase-audit-evidence.md` |
| P-17 | Live Auth | Confirm Email/Password enabled & authorized domains in Console | Email/Password ON; only verified domains allowlisted | **BLOCKED** | Manual browser check required in Firebase Console |
| P-18 | Live Indexes | Confirm 4 composite indexes Enabled on target database | History pagination queries succeed without index errors | **BLOCKED** | Manual browser check required in Firebase Console |
| P-19 | Legal Scope | Preserve 18-state research, 113 catalog rules, 241 source records | No states added; legal thresholds untouched; research-only non-automated | **PASS — canonical source only** | Canonical `main` retains 18 researched states, 113 research-only catalog rules, and 241 source records; all remain human-review-only and are not activated as legal decisions |
| P-20 | Cloud Storage | Private cloud PDF storage (Cloudflare R2 / Worker API) | Original PDFs remain browser-local until funded | **DEFERRED** | Requires paid/external account; intentionally disabled |

## M10 Real-Browser QA Evidence (Headless Chromium vs `dist/`)

Executed via `playwright-core` using container Chromium (`chrome-headless-shell-linux64`) against `scripts/serve.mjs dist`:

| QA ID | Workflow | Result | Observed Evidence |
| --- | --- | --- | --- |
| QA-01 | Local Demo Mode entry & workspace creation | **PASS** | `#dashboard-view`, `#demo-banner`, `#ws-demo-tools` visible; tenant `ws_demo_local_owner`, role `OWNER` |
| QA-02 | Load fictional demo project & 3 subs (idempotent) | **PASS** | 1 project, 3 subs (`Pinecrest — NOT COMPLIANT`, `Redwood — NEEDS REVIEW`, `Cobalt — NOT COMPLIANT`); second click reports `already loaded` with no duplicates |
| QA-03 | Run all 3 synthetic samples in UI | **PASS** | Fixed in M10: `pinecrest_umb_gap` → `NOT COMPLIANT`, `redwood_ai_review` → `NEEDS HUMAN REVIEW`, `cobalt_expired` → `NOT COMPLIANT`; `#stale-banner` hidden immediately on load |
| QA-04 | Valid, invalid, malformed, oversized PDF uploads | **PASS** | Renamed non-PDF rejected (`#analyse` disabled), `.txt` rejected, >15 MB PDF rejected, corrupted PDF shows `Unreadable:` safely, valid text PDF extracts and analyses |
| QA-05 | Scanned PDF (image-only, no text layer) & local OCR | **PASS** | Detected `No embedded text layer`, ran local Tesseract.js WASM (`92%` avg confidence), tagged fields `inferred`, displayed OCR warning banner, never `VERIFIED` (`Verdict: NOT COMPLIANT`) |
| QA-06 | Stale-result guard after changing contract settings | **PASS** | Changing `#contract-gl-each` to `3000000` displayed `#stale-banner`, blocked `#save-summary`, and downloaded PDF without saving mismatched metadata |
| QA-07 | Real PDF report export + checklist copy | **PASS** | Downloaded 12,146-byte `%PDF-` report containing `SubProof Compliance Report`, `NOT COMPLIANT`, `User-entered contract terms`, `SYNTHETIC MSA`, `Findings summary:`, contract disclaimer (no false illustrative-only disclaimer), saved metadata, and copied checklist |
| QA-08 | Support report preview, copy, download & redaction | **PASS** | Redacted `victim@company.com` → `[REDACTED_EMAIL]`, `(555) 987-6543` → `[REDACTED_PHONE]`, `%PDF-1.7 SECRETBYTES` → `[REDACTED PDF CONTENT]`; clipboard & downloaded `.txt` exactly matched generated preview; no owner email/UID leaked |
| QA-09 | Browser network activity audit | **PASS** | 38 total requests, 0 local 404s, 0 console errors, 0 page errors; only 1 outbound POST occurred during initial page load (`firestore.googleapis.com/.../Listen/channel` connectivity check for `gen-lang-client-0775253430`). Zero POSTs and zero PDF/OCR/synthetic bytes transmitted during demo entry, analysis, OCR, PDF export, or support reporting |

### M10 Defects Reproduced & Fixed
1. **Redwood synthetic sample returned `NOT COMPLIANT` instead of `NEEDS HUMAN REVIEW`:** Its contract profile inherited all 6 endorsements (`ai`, `ai_umb`, `wos`, `pnc`, `notice`, `wc`) while the sample text only demonstrated the GL Additional Insured `Y` flag + CG 20 10 form mention without an endorsement page. Added a per-sample `contractProfile` (`endorsements: ['ai', 'wc']`, limits `1M/2M/2M`) in `js/cloud/synthetic-demo.js` so Redwood accurately yields `needs_review` (zero gaps, never verified). Tightened `tests/m9-pilot.mjs` to assert this.
2. **False stale-result warning after running a synthetic sample:** Clicking **Analyse synthetic sample** analysed `evaluated.job` without updating visible job/contract inputs, so if form values differed from the sample, `#stale-banner` immediately fired on a fresh result. Added `applyJobMetaToForm(evaluated.job)` in `js/ui/app.js` so visible controls match the analysed sample and subsequent user edits still trigger `#stale-banner`. Added regression assertion in `tests/m9-pilot.mjs`.

### Not Tested / Blocked in M10
- **Live Firebase Auth sign-up/sign-in & live Firestore writes:** **BLOCKED** (no live test credentials or console access; see `docs/M9-firebase-audit-evidence.md`).
- **OCR cancellation:** **AUTOMATED PASS — canonical CI pending** (M11/M11.1 cancellation and late-settlement regressions are included in `tests/m11-async.mjs`; real-world customer scanned PDFs remain **SKIPPED** because no customer fixtures are available).
- **AI Studio iframe preview UI visually inspected by a human:** **BLOCKED** (verified in headless Chromium against `dist/`, not interactively inside the live AI Studio iframe).

## M11 OCR Cancellation & Async Reliability Evidence

**Evidence provenance:** the results below were reported by Gemini from the Google AI Studio staging workspace. They are not yet canonical CI results; canonical Node 24 CI must pass on this integration branch before merge.

M11 staging verification reported 7/7 deterministic tests and headless Chromium scenarios covering cancellation during PDF extraction and OCR, stale analysis prevention, file switching, retry, and workspace asynchronous guards. Reported browser scenarios include:
- Delayed PDF extraction interrupted by a synthetic sample; the newer sample remained visible.
- Contract edits during extraction triggered the stale-result guard and blocked saving stale summaries.
- Clearing or switching files prevented late extraction results from replacing the current UI.
- OCR cancellation restored controls promptly even while the language asset was delayed; retry completed after the asset became available.

M11.1 staging verification reported `npm run test:m11`: **13 passed, 0 unhandled rejections**. Added behavioral and late-settlement regressions cover:
- Cancellation during pending `doc.getPage()` in PDF extraction and OCR, including late resolve/reject behavior and cleanup.
- Cancellation during pending `page.getTextContent()`, with page cleanup and loading-task destruction.
- Delayed Firebase initialization resolving after Local Demo Mode entry.
- Stale workspace reads, saves, member updates, and project-access updates after tenant/project changes.
- Preservation of the canonical fifth M9 retry-safe partial-seeding regression; staging's M9 suite has 4 tests while canonical main has 5.

Reported M11.1 staging verification:
| Command | Staging result |
| --- | --- |
| `npm run build` | PASS |
| `npx eslint firestore.rules` | PASS |
| `npm run test:m11` | 13 passed; 0 unhandled rejections |
| `npm run test:m9` | 4 passed (staging snapshot only) |
| `npm run test:m8` | 5 passed |
| `npm run test:unit` | 31 passed |
| `npm run test:regressions` | 45 passed |
| `npm run test:m2` | 14 passed |
| `npm run test:m3` | 11 passed |
| `npm run test:storage-readiness` | 9 passed |
| `npm run test:file-security` | 6 passed |
| `npm run test:packaging` | 5 passed |
| `npm run test:static-build` | PASS; 33 assets |
| `npm audit --omit=dev` | 0 vulnerabilities |
| Firebase emulator | SKIPPED: Java unavailable in staging container |
| PDF parser fixtures | SKIPPED: `tests/pdfs/*.pdf` absent in staging container |

**Canonical acceptance remains pending:** run the complete Node 24 CI suite against this branch. Human visual inspection in the AI Studio iframe, live Firebase Auth/Firestore verification, and real customer scanned-PDF QA remain outstanding. This evidence does not authorize a live multi-user pilot.

## M12 First Customer Workflow Hardening Evidence

**Evidence provenance:** Google AI Studio staging report; these M12 results are not yet canonical CI results. The 6 deterministic tests and headless Chromium journey were reported as passing in staging. Canonical Node 24 CI must pass before this milestone is accepted.

| ID | Check | Result | Observed Evidence |
| --- | --- | --- | --- |
| W12-01 | Clear mode badge & cloud PDF storage disabled notice | **PASS** | `#ws-mode-badge` renders `LOCAL DEMO (BROWSER ONLY)` vs `FIREBASE CLOUD (SUMMARIES ONLY)`; Workspace card states `Cloud PDF storage is disabled.`; save/download messages explicitly name destination (`Local Demo (this browser only)` vs `Firebase cloud`, zero PDF/OCR bytes stored) |
| W12-02 | Onboarding step progression & disabled states | **PASS** | Empty workspace shows `Step 1 of 3` with `#ws-sub-name`, `#ws-sub-create-btn`, and `#ws-save-contract-btn` disabled; creating a project advances to `Step 2 of 3` and enables them; adding a subcontractor hides `#ws-onboarding-hint`; viewer role shows read-only hint and unverified Firebase user shows email verification hint with write controls disabled |
| W12-03 | Whitespace validation & double-submit protection | **PASS** | Whitespace-only project name, subcontractor name, and member UID are rejected in `#ws-msg` with zero backend calls; submit buttons disable while pending and restore afterward |
| W12-04 | Unsaved PDF report `summaryId` isolation & cross-project reset | **PASS** | Fixed in M12: `saveReportMeta()` honors explicit empty `summaryId: ''` (unsaved Cert 2 does not inherit Cert 1's `lastSavedSummaryId`); omitted `summaryId` still falls back to `lastSavedSummaryId`; creating a new project clears `selectedSubId` and `lastSavedSummaryId` |
| W12-05 | Dynamic history counts & empty states | **PASS** | `#ws-history-summary` updates dynamically (`Analysis history (0) & report metadata (0)` → `(1)` / `(1)` → `(0)` on empty project) with actionable empty-state guidance |
| W12-06 | Real Chromium full first-customer journey E2E | **PASS** | First visit → Local Demo entry → whitespace rejection → `Oakwood Clinic` (`MSA § 4.1`, `1M/2M/2M`) → `Summit Roofing LLC` → local text PDF 1 (`NOT COMPLIANT`) → save summary → PDF report 1 (`9,087` bytes, `%PDF-`, `summaryId: sum_8f1a3a958eb24c5888c8`) → open history (zero leaked policy/PDF text) → unsaved PDF 2 report (`8,949` bytes, `%PDF-`, `summaryId: ''`); **0 console errors, 0 page errors, 0 POST requests after entering Demo Mode** |
| W12-07 | Zero forbidden cloud-storage SDKs or billing triggers | **PASS** | Verified `index.html`, `js/ui/app.js`, and `js/ui/workspace.js` contain no R2/S3/`firebase/storage`/Stripe SDKs or fake upload endpoints |

### M12 Defects Reported Fixed in Staging
1. **Ambiguous workspace mode & storage status (`index.html`, `css/app.css`, `js/ui/workspace.js`, `js/ui/app.js`):** Added `#ws-mode-badge`, explicit `Cloud PDF storage is disabled.` notice, and destination-specific save/download feedback (`Local Demo (this browser only)` vs `Firebase cloud`).
2. **Write controls stayed enabled when unavailable (`js/ui/workspace.js`):** Disabled `#ws-project-name`/`#ws-project-create-btn` when `!currentTenant || !isEditor`, and `#ws-sub-name`/`#ws-sub-create-btn`/`#ws-save-contract-btn` when `!selectedProjectId || !isEditor`.
3. **Stale `summaryId` inherited by unsaved second PDF report (`js/ui/workspace.js`):** Fixed `saveReportMeta()` from `summaryId || lastSavedSummaryId || ''` to `summaryId !== undefined ? (summaryId || '') : (lastSavedSummaryId || '')` and cleared `selectedSubId`/`lastSavedSummaryId` when creating a new project.
4. **Silent whitespace submissions & missing double-submit protection (`js/ui/workspace.js`):** Added explicit trim validation messages and pending button disable/restore on workspace switch, project create, contract save, subcontractor create, and member add forms (plus null guards in `applyProjectContractProfile()`).
5. **Missing first-run guidance & invisible history counts (`index.html`, `css/app.css`, `js/ui/workspace.js`):** Added `#ws-onboarding-hint` step progression, dynamic `#ws-history-summary` counts per active project/subcontractor, and improved empty-state copy.

### M13 Release Candidate Audit (canonical integration and CI verified)

- **Reported staging fixes:** Firestore error sanitization (no email/UID/providerData/path in thrown messages or logs), keyboard navigation for auth tabs, narrow-screen select overflow constraints, and explicit labels for eight controls.
- **Reported staging checks:** Headless Chromium at 1280×800, 390×844, and 320×568; `npm run test:m13` (3/3); full local Node/static suite. These are staging results, not canonical acceptance evidence.
- **Canonical reconciliation:** M13 changes were selectively integrated while preserving M12, M11/M11.1, M10, canonical M9 fifth retry-safe test, M5–M7 reviewTasks, and the 18-state/113-rule/241-source legal research catalog.
- **Canonical CI:** `test:m13` is included in the canonical workflow and passed in the full Node 24 run `53207576285`. Live Firebase verification and human visual/screen-reader checks remain blocked; no live rules deployment is authorized by this milestone.

### M14/M15 Canonical Evidence Refresh

- M14 added the manual operator checklist; M15 corrected it using a staging source review and integrated only the documentation into canonical `main`.
- PR #64 passed its pre-merge CI; the separate post-merge run `53207576285` also passed all 33 steps, including Firestore rules lint, M3 emulator tests, M5 legal-catalog/source-registry validation, real-PDF parser fixtures, packaging, and static build.
- This CI does not establish that the live Firebase project has matching rules, enabled indexes/authentication, or that physical-device/screen-reader checks passed.

## Pilot Go / No-Go Summary

- **Automated code/CI gate:** **PASS** — canonical post-M15 Node 24 CI run `53207576285` passed, including M9 tests, Firebase Emulator tests, real PDF fixtures, packaging, and static build.
- **Browser-local & Local Demo Mode pilot:** **NOT YET APPROVED** — M10 passed 9 headless-Chromium E2E scenarios against the built `dist/` bundle, but human visual inspection in the AI Studio iframe and OCR-cancel testing remain outstanding. Automated browser tests do not replace these checks.
- **Live multi-user Firebase pilot:** **BLOCKED** — live Firestore rules, Auth providers, authorized domains, and index state remain unverified in Firebase Console. No live Firebase changes were made. See `docs/M9-firebase-audit-evidence.md`.
- **Legal disclaimer:** SubProof is a screening aid only. It does **not** guarantee legal compliance, operative endorsement wording, or insurance coverage.
