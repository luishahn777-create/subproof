# M13 Release Candidate Acceptance Report

**Workspace:** `luishahn777-create/subproof-ai-studio-staging-2026-12-30`  
**Audit Date:** 2027-01-01 (container Node `v22.24.0`; target CI Node 24)  
**Cost Constraint:** Zero budget (Spark free plan; no Cloudflare R2, no billing, no paid dependencies)  
**Release Candidate Verdict:** **NOT YET APPROVED FOR LIVE MULTI-USER PILOT** (browser-local / Local Demo automated checks **PASS**; live Firebase, manual review queue reconciliation, emulator CI, real customer PDFs, and human visual inspection remain **BLOCKED** / **SKIPPED** / **DEFERRED**).

## 1. Evidence Separation

| Evidence Class | What Was Tested | Status |
| --- | --- | --- |
| **Automated Node & Static Checks** | `npm run build`, `eslint firestore.rules`, M13/M12/M11/M9/M8/M3/M2, unit, regressions, file-security, storage-readiness, packaging, static-build, `npm audit --omit=dev` | **PASS** |
| **Automated Browser Evidence (Headless Chromium vs `dist/`)** | Desktop (`1280×800`), mobile (`390×844`), and narrow mobile (`320×568`): auth screen, keyboard tablist navigation, Local Demo entry, synthetic project & 3 samples, PDF report download, support redaction, invalid member UID rejection, layout overflow, control labeling, zero console/page errors, zero POSTs after Demo entry | **PASS** |
| **Real Firebase Verification** | Live Auth sign-up/sign-in/email verification, live Firestore writes/indexes/rules on `gen-lang-client-0775253430` / `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05`, live multi-tab RBAC & tenant isolation | **BLOCKED** (no authenticated CLI/console access; live deploy intentionally stopped) |
| **Human Visual Inspection** | Interactive human review inside desktop Safari/Chrome/Firefox, real mobile phones, and live AI Studio iframe preview; screen-reader walkthrough (VoiceOver / NVDA) | **BLOCKED** (requires human operator) |

## 2. M13 Acceptance Matrix

| Area | Check | Status | Evidence / Notes |
| --- | --- | --- | --- |
| Onboarding & Mode Clarity | Auth fallback, `LOCAL DEMO (BROWSER ONLY)` vs `FIREBASE CLOUD (SUMMARIES ONLY)` badge, `Cloud PDF storage is disabled.`, `Step 1/2 of 3` guidance | **PASS** | Automated Chromium + `npm run test:m12` (6/6) |
| Desktop & Mobile Layout | `1280×800`, `390×844`, `320×568` expanded dashboard & auth view | **PASS** | Fixed in M13 (`css/app.css`); `overflowX: false`, `clipped: []` across all 3 viewports |
| Accessibility | Keyboard `ArrowRight`/`ArrowLeft`/`Home`/`End` on auth tablist; all visible inputs/selects labeled | **PASS** | Fixed in M13 (`js/ui/workspace.js`, `index.html`); `unlabeled: 0` across all 3 viewports |
| Projects & Subcontractors | Create, switch, whitespace validation, double-submit guards, disabled controls when read-only/unverified | **PASS** | `npm run test:m12` (6/6) + Chromium E2E |
| PDF Analysis & Local OCR | Valid/invalid/malformed/oversized PDFs, synthetic samples (`Pinecrest` NOT COMPLIANT, `Redwood` NEEDS HUMAN REVIEW, `Cobalt` NOT COMPLIANT), AbortSignal cancellation | **PASS** | Chromium + `npm run test:m11` (13/13) + `npm run test:m2` (14/14) + `npm run test:file-security` (6/6) |
| Reports & History | PDF report export (`%PDF-`, 12,363 bytes), contract snapshot, unsaved cert 2 `summaryId: ''` isolation, zero leaked policy/PDF text | **PASS** | Chromium + `npm run test:m12` (6/6) + `npm run test:m8` (5/5) |
| Support Reporting | Local preview, download `.txt`, email/phone/`%PDF-` redaction, zero external transmission | **PASS** | Chromium (`supportRedacted: true`) + `npm run test:m9` (4/4) |
| Privacy & Error Handling | No PDF/OCR bytes leave browser; `handleFirestoreError()` sanitized (no email/UID/providerData/path PII leak) | **PASS** | Fixed in M13 (`js/cloud/firebase-client.js`); `npm run test:m13` (3/3); 0 POSTs after Demo entry |
| Tenant Isolation & RBAC | Local Demo owner/member/viewer/inactive isolation, invalid UID rejection, `firestore.rules` static lint & assertions | **PASS (local)** | `npm run test:m3` (11/11) + Chromium invalid UID rejection |
| Manual Review Queue (`reviewTasks`) | M7 `reviewTasks` workflow & rules | **BLOCKED / CANONICAL-ONLY** | Not present in this staging snapshot; preserved untouched on canonical `main` |
| 18-State Research & Legal Scope | 18 states, 113 catalog rules, 241 sources; zero threshold changes | **BLOCKED / CANONICAL-ONLY** | Staging snapshot holds only 5-state schema (`TX`, `FL`, `NC`, `NY`, `CA`); untouched here, preserved on canonical `main` |
| Canonical 5th M9 Regression | Retry-safe partial-seeding regression test | **BLOCKED / CANONICAL-ONLY** | Staging has **4** M9 tests (4/4 **PASS**); canonical `main` has **5** — never overwrite the 5th test |
| Firebase Emulator CI Suite | `npm run test:firebase-emulator` | **SKIPPED** | Container lacks `java`; must run in Node 24 CI |
| Real Customer / Public PDFs | `npm run test:parser` | **SKIPPED** | `tests/pdfs/*.pdf` absent in container; runs in CI |
| Live Firebase Rules / Auth / Indexes | Target `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05` | **BLOCKED** | Deploy stopped intentionally; see `docs/M9-firebase-audit-evidence.md` |
| Cloud Private PDF Storage | Cloudflare R2 / Worker API | **DEFERRED** | Zero-budget constraint; intentionally disabled (`allow read, write: if false;`) |
| Production Hosting / Billing | Paid plans, monitoring, custom domain, attorney-reviewed 50-state rules | **DEFERRED** | Outside zero-cost pilot scope |

## 3. Defects Reproduced & Fixed in M13

1. **PII & internal path leak in `handleFirestoreError()` (`js/cloud/firebase-client.js`):** Previously threw and logged raw JSON containing `userId`, `email`, `providerData`, and internal Firestore `path`, which `#ws-msg` displayed directly to users on Firestore errors. Replaced with sanitized code-aware user-facing messages and minimal `{ code, operationType }` logging while preserving the function signature and `err.code`.
2. **Keyboard accessibility blocker on auth tablist (`js/ui/workspace.js`):** `ArrowRight` left focus on `#tab-login`, leaving `tab-signup` and `tab-reset` (`tabindex="-1"`) unreachable via keyboard. Added `ArrowRight`, `ArrowLeft`, `Home`, and `End` roving-tabindex navigation.
3. **Mobile horizontal overflow (`css/app.css`):** `#demo-sample-select` overflowed right viewport edges on both `390×844` and `320×568` (`scrollW: 447`). Added `max-width:100%;min-width:0` to `.ws-inline-sel`. Re-verified: `0` overflow across `1280×800`, `390×844`, and `320×568`.
4. **8 unlabeled form controls (`index.html`):** Added explicit `aria-label` attributes to `#ws-project-name`, `#ws-sub-name`, `#ws-switch-input`, `#ws-member-uid`, `#ws-member-email`, `#ws-member-name`, `#ws-member-role`, and `#file`. Re-verified: `unlabeled: 0` across all 3 viewports.

## 4. Exact Full Verification Suite Results

- `npx eslint firestore.rules`: **PASS**
- `npm run build`: **PASS**
- `npm run test:m13`: **3 passed**
- `npm run test:m12`: **6 passed**
- `npm run test:m11`: **13 passed**
- `npm run test:m9`: **4 passed, 0 failed** *(staging has 4; canonical `main` has 5)*
- `npm run test:m8`: **5 passed, 0 failed**
- `npm run test:unit`: **31 passed, 0 failed, 0 assertion failures, 31 fixtures**
- `npm run test:regressions`: **45 passed, 0 failed**
- `npm run test:m2`: **14 passed, 0 failed**
- `npm run test:m3`: **11 passed, 0 failed**
- `npm run test:storage-readiness`: **9 passed, 0 failed**
- `npm run test:file-security`: **6 passed, 0 failed**
- `npm run test:packaging`: **5 passed, 0 failed** (`8,110,331` bytes, 38 files, `sha256=5e68a8b9b7436d16d6fd1a1897e6af277d817e6846d7a2c9767a3df3bd6c1ea0`)
- `npm run test:static-build`: **PASS** (`33` required assets verified)
- `npm audit --omit=dev`: **found 0 vulnerabilities**
- `npm run test:firebase-emulator`: **SKIPPED** (no `java` in container)
- `npm run test:parser`: **SKIPPED** (no `tests/pdfs/*.pdf` fixtures)

## 5. Exact Remaining Manual Steps Before Pilot Approval

1. **Reconcile staging fixes onto canonical `main`** (preserving canonical M5 18-state catalog, M6.1/M6.2, M7 `reviewTasks`, canonical `firestore.rules`, and all **5** canonical M9 tests).
2. **Run Node 24 CI on canonical `main`** including `npm run test:firebase-emulator` and `npm run test:parser`.
3. **Complete Firebase Console browser checks** listed in `docs/M9-firebase-audit-evidence.md` (rules comparison/deploy from canonical `main` only, 4 composite indexes Enabled, Email/Password ON, authorized domains allowlisted, Spark free plan confirmed).
4. **Execute live Firebase smoke test** with two real accounts (owner + viewer/member): sign-up, email verification, project creation, contract save, summary save, report export, access restriction, and clean error banner (confirm zero raw JSON/PII).
5. **Complete human visual & assistive-tech inspection** on desktop browser, physical phone (iOS/Android), AI Studio iframe, and a real screen reader (VoiceOver/NVDA), including a small set of real scanned/text ACORD certificates kept strictly local.
