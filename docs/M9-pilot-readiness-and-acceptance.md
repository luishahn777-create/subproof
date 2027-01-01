# M9 Pilot Readiness & Acceptance Checklist

**Workspace:** `luishahn777-create/subproof-ai-studio-staging-2026-12-30`  
**Last verified:** 2027-01-01 (local Gemini container Node `v22.24.0`; canonical GitHub Actions Node 24 run `53193625147` completed successfully)  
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
| P-08 | Workspace | M3 auth state, schema, minimization, pagination (`tests/m3.mjs`) | Exact keys, zero PDF/OCR leakage, tenant/RBAC demo isolation, ID sync | **PASS** | 11/11 passed |
| P-09 | M8 MVP | Verdict integrity, contract PDF basis, stale guard, a11y (`npm run test:m8`) | `not_compliant` persists as `non_compliant`, contract basis shown in PDF | **PASS** | 5/5 passed |
| P-10 | M9 Support | Safe local support/defect report (`npm run test:m9`) | No invented email, no network calls, redacts emails/phones/`%PDF-` | **PASS — automated** | `tests/m9-pilot.mjs` passed in canonical Node 24 CI; manual browser UX check still pending |
| P-11 | M9 Demo | Fictional synthetic-data demo (`npm run test:m9`) | 100% fictional data, retry-safe idempotent seed, demo-only gating, zero leakage | **PASS — automated** | `tests/m9-pilot.mjs` passed in canonical Node 24 CI; manual browser UX check still pending |
| P-12 | Packaging | Deterministic ZIP (`node tests/packaging.mjs`) | Identical SHA-256, serves all `/vendor/*` + M9 modules, blocks secrets | **PASS** | 5/5 passed |
| P-13 | Static Build | Cloudflare Pages dist check (`npm run test:static-build`) | All required assets present, no `server.js`/`tests`/`node_modules` | **PASS** | 33 required assets verified |
| P-14 | Emulator | Firebase Auth & Firestore emulator tests (`npm run test:firebase-emulator`) | All emulator auth & rules tests pass | **PASS — CI** | Canonical Node 24 GitHub Actions run `53193625147` completed successfully |
| P-15 | Real PDFs | Real PDF parser fixtures (`npm run test:parser`) | Public sample PDFs parse with expected extraction | **PASS — CI** | CI downloaded and verified the three source PDFs; Tier B parser tests passed in run `53193625147` |
| P-16 | Live Rules | Deploy verified rules to `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05` | Canonical `main` rules (incl. `reviewTasks` & M5–M6) deployed | **BLOCKED** | Staging workspace lacks M5–M7; live deploy stopped intentionally. See `docs/M9-firebase-audit-evidence.md` |
| P-17 | Live Auth | Confirm Email/Password enabled & authorized domains in Console | Email/Password ON; only verified domains allowlisted | **BLOCKED** | Manual browser check required in Firebase Console |
| P-18 | Live Indexes | Confirm 4 composite indexes Enabled on target database | History pagination queries succeed without index errors | **BLOCKED** | Manual browser check required in Firebase Console |
| P-19 | Legal Scope | Preserve 18-state research, 113 catalog rules, 241 source records | No states added; legal thresholds untouched; research-only non-automated | **DEFERRED / CANONICAL** | Not present in this staging snapshot; **no** legal rules or thresholds were modified here |
| P-20 | Cloud Storage | Private cloud PDF storage (Cloudflare R2 / Worker API) | Original PDFs remain browser-local until funded | **DEFERRED** | Requires paid/external account; intentionally disabled |

## Pilot Go / No-Go Summary

- **Automated code/CI gate:** **PASS** — canonical Node 24 CI run `53193625147` passed, including M9 tests, Firebase Emulator tests, real PDF fixtures, packaging, and static build.
- **Browser-local & Local Demo Mode pilot:** **NOT YET APPROVED** — manual browser QA of sign-in fallback, PDF intake, OCR, synthetic demo controls, exports, and support report copy/download remains outstanding. Automated tests do not replace this check.
- **Live multi-user Firebase pilot:** **BLOCKED** — live Firestore rules, Auth providers, authorized domains, and index state remain unverified in Firebase Console. No live Firebase changes were made. See `docs/M9-firebase-audit-evidence.md`.
- **Legal disclaimer:** SubProof is a screening aid only. It does **not** guarantee legal compliance, operative endorsement wording, or insurance coverage.

## M10 Headless Chromium QA Evidence (reported by Google AI Studio)

The M10 staging run reports that Playwright with headless Chromium tested the built `dist/` bundle served locally. This is automated browser evidence, **not** a human visual review of the live Google AI Studio iframe.

| QA ID | Workflow | Reported result | Evidence reported |
| --- | --- | --- | --- |
| M10-QA-01 | Local Demo Mode and workspace creation | PASS | Demo workspace opened with OWNER role. |
| M10-QA-02 | Synthetic project and three subcontractors | PASS | One fictional project and three subcontractors; repeat seed showed no duplicates. |
| M10-QA-03 | Run each synthetic sample | PASS after fix | Pinecrest and Cobalt were NOT COMPLIANT; Redwood was NEEDS HUMAN REVIEW; stale banner hidden on fresh sample result. |
| M10-QA-04 | PDF intake | PASS | Renamed non-PDF, text file, oversized PDF rejected; malformed PDF handled safely; valid text PDF analysed. |
| M10-QA-05 | Scanned PDF and local OCR | PASS | Generated image-only PDF triggered local Tesseract.js OCR; extracted fields remained inferred and no VERIFIED verdict was produced. |
| M10-QA-06 | Stale-result protection | PASS | Editing contract limits showed stale warning, blocked summary save, and prevented saving mismatched metadata. |
| M10-QA-07 | PDF report and checklist | PASS | Report downloaded and its text checked; checklist copied. |
| M10-QA-08 | Support report redaction | PASS | Email, phone, and PDF-header/content markers were redacted in preview, clipboard, and download. |
| M10-QA-09 | Network audit | PASS | 38 requests; one Firestore Listen connectivity POST on initial load; no PDF/OCR/certificate content was reported transmitted during the tested workflows. |

### M10 defects addressed

1. **Redwood synthetic verdict:** Its sample now uses its own fictional contract profile, requiring only AI and WC endorsements for the test case. With no attached endorsement evidence, the expected result is `needs_review`, not a false gap verdict and never `verified`.
2. **False stale-result warning:** Before rendering a synthetic sample result, the UI now applies that sample's job and contract profile to the visible form. Later user edits still trigger the stale-result guard.

### M10 limitations and remaining gates

- The M10 report says the tests ran in headless Chromium against the built `dist/` bundle. Human visual QA inside the Google AI Studio iframe remains **BLOCKED / NOT DONE**.
- Live Firebase Auth and Firestore writes remain **BLOCKED** pending manual Console verification and an authorized test account.
- OCR cancellation and real customer scanned-PDF coverage remain **NOT TESTED**.
- The reported Chromium run was performed in the Gemini staging container; canonical Node 24 CI must independently pass after these changes are integrated.
- **Browser-local pilot remains NOT YET APPROVED** until the remaining human QA is completed. **Live multi-user Firebase pilot remains BLOCKED.**

No Firebase rules/configuration, legal rules, state coverage, storage provider, billing, Cloudflare, or paid service is changed by M10.
