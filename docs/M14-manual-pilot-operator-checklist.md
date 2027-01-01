# M14 Manual Pilot Verification & Operator Checklist

**Canonical operator target:** `luishahn777-create/subproof` (`main`)  
**Prepared:** 2027-01-02  
**Pilot Status:** **NOT APPROVED YET.** Do not invite real customers until every **STOP** and **MANUAL CHECK** item below is verified and signed off by the project owner.  
**Cost Constraint:** Zero budget (Spark free plan; no billing, no Cloudflare R2, no paid services).

---

## 1. Facts vs. Assumptions vs. Unverified Settings

| Category | Item | Exact Status |
| --- | --- | --- |
| **Verified Fact (repo)** | Target config in `firebase-applet-config.json`: project `gen-lang-client-0775253430`, database `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05`, `authDomain` `gen-lang-client-0775253430.firebaseapp.com` | Verified locally (file inspected) |
| **Verified Fact (repo)** | `firebase-applet-config.json` also lists `storageBucket` (`gen-lang-client-0775253430.firebasestorage.app`), `oAuthClientId`, `messagingSenderId` (`898096304892`), `measurementId` (`""`), and `recaptchaSiteKey` (`""`); `apiKey` is a browser Web key (never copy into reports) | `storageBucket`, `oAuthClientId`, and FCM are **unused**; Analytics and App Check are **unconfigured** |
| **Verified Fact (repo)** | Canonical `main` `firestore.rules` contains global default-deny, `assignedUserIds` project isolation, `reviewTasks` access controls, contract-profile validation/snapshots, email-verification write checks, and explicit deny rules for `/documents`, `/documentUploadIntents`, `/documentAuditEvents` | Inspected directly from canonical `main`; source of truth for any future live Rules publication |
| **Verified Fact (repo)** | Local `firestore.indexes.json` defines 4 `COLLECTION`-scope composite indexes (`analysisSummaries` & `reportMetadata`, with and without `projectId`; `fieldOverrides: []`) | Verified locally; live index state unverified |
| **Verified Fact (repo)** | Runtime requirement is Node 24 (`.nvmrc`: `24`; `package.json` `engines`: `>=24.12.0`) | Fixed stale `NODE_VERSION=20` references in `README.md` and `DEPLOY.md` |
| **Historical staging limitation** | The AI Studio staging snapshot was behind canonical M5–M7 and the 5th M9 regression test during M15 review | Historical note only; do not use staging as the Firebase deployment source |
| **Verified Fact (auto)** | Automated checks & headless Chromium QA (`1280×800`, `390×844`, `320×568`) passed in M13 (`docs/M13-release-acceptance-report.md`) | Automated evidence only (not real Firebase or human visual QA) |
| **Verified Fact (live, 2027-01-02)** | Firebase project is on **Spark / No-cost ($0/month)**; Firestore database ID is `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05`, region `us-west2` | Confirmed from owner's Firebase Console screenshots; no billing upgrade was made |
| **Verified Fact (live, 2027-01-02)** | Firestore Indexes tab shows the empty-state panel; no composite indexes are listed | Confirmed from owner's screenshot; all 4 repo-defined composite indexes are currently absent from the visible list |
| **Unresolved Live Setting** | Exact active/published Firestore Rules revision; Email/Password provider, Anonymous provider, Authorized domains, Storage initialization, and legacy project data | Rules history shown in Console is dated Dec 30 and the previously pasted excerpt appears older than canonical `main`; exact active revision still needs final source-to-source confirmation |

---

## 2. Part A — Read-Only Inspection (Safe Now; Makes Zero Changes)

Do **not** click Publish, Save, Enable, Add, or Delete in this section.

### A1. Confirm Spark Free Plan & Billing Disabled
- **Where:** [Firebase Console](https://console.firebase.google.com) → project `gen-lang-client-0775253430` → bottom-left plan badge (**Usage and billing**).
- **Observed (2027-01-02):** Console shows **Spark — No-cost ($0/month)**. This check is complete; do not upgrade to Blaze.
- **Failure indicators:** Plan shows **Blaze**, paid usage alerts appear, or Storage/Functions show billable activity.
- **Safe evidence:** `Spark / No-cost ($0/month)` confirmed from owner's screenshot on 2027-01-02.

### A2. Confirm Firestore Database ID & Region
- **Where:** Firebase Console → **Build → Firestore Database** → database selector dropdown near the top.
- **Observed (2027-01-02):** Database `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05` is selected and its location is `us-west2`. This check is complete.
- **Failure indicators:** Database missing, app pointed at `(default)` instead, or unexpected customer documents present.
- **Safe evidence:** Database ID and region confirmed from owner's screenshot. Data inventory remains a separate read-only check.

### A3. Read-Only Check of Deployed Firestore Rules
- **Where:** **Firestore Database → Rules** tab (with `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05` selected).
- **Expected result:** Compare side-by-side against **canonical `luishahn777-create/subproof` `main`** `firestore.rules` (NOT staging). Confirm it contains:
  - Global default deny (`allow read, write: if false;`)
  - Active-member tenant isolation & owner-only member management
  - `assignedUserIds` project-level checks
  - M7 `reviewTasks` access controls (canonical `main`)
  - Explicit deny on `/documents`, `/documentUploadIntents`, `/documentAuditEvents`
  - Email-verification check (`email_verified == true`) on writes
- **Observed (2027-01-02):** Console history entries shown were dated Dec 30. The Rules excerpt previously pasted appears to omit newer canonical protections (including `reviewTasks` and contract-profile snapshot validation). Because the full active/published source and selected revision were not captured in one complete view, treat this as a **suspected rules drift / deployment blocker**, not a fully confirmed line-by-line diff.
- **Required next check:** Confirm the editor is displaying the currently published revision, then compare the complete Rules source against canonical `main` `firestore.rules`. Do not click Publish until that comparison is complete and the project owner explicitly authorizes it.
- **Safe evidence:** Record selected revision, last-published timestamp, and exact match/mismatch for the full source.

### A4. Verify All 4 Composite Indexes Are Enabled
- **Where:** **Firestore Database → Indexes → Composite**.
- **Observed (2027-01-02):** The Indexes tab displays the empty-state panel and no composite-index rows. Therefore all four required indexes are currently absent from the visible list. Do not treat the application as pilot-ready until all four are created and reach **Enabled**.
- **Required definitions** from canonical `firestore.indexes.json` (`fieldOverrides: []`):
  1. `analysisSummaries`: `tenantId` (ASC), `createdAt` (DESC), `__name__` (DESC)
  2. `analysisSummaries`: `tenantId` (ASC), `projectId` (ASC), `createdAt` (DESC), `__name__` (DESC)
  3. `reportMetadata`: `tenantId` (ASC), `generatedAt` (DESC), `__name__` (DESC)
  4. `reportMetadata`: `tenantId` (ASC), `projectId` (ASC), `generatedAt` (DESC), `__name__` (DESC)
- **Failure indicators:** Any index missing, stuck in **Building**, or showing **Error**.
- **Safe evidence:** Screenshot or note of the 4 index collection names + statuses (no user data appears on this screen).

### A5. Check Authentication Sign-In Methods
- **Where:** **Build → Authentication → Sign-in method**.
- **Expected result:** **Email/Password** is **Enabled** (Email link/passwordless off unless explicitly wanted). **Anonymous** is **Disabled**. Note that `oAuthClientId` in config is unused; Google provider does not need to be enabled.
- **Failure indicators:** Email/Password is Disabled (app will show `auth/operation-not-allowed`), or Anonymous Auth is unexpectedly Enabled.
- **Safe evidence:** Write `Email/Password: Enabled/Disabled; Anonymous: Enabled/Disabled; other providers: none/list`.

### A6. Check Authorized Domains
- **Where:** **Build → Authentication → Settings → Authorized domains**.
- **Expected result:** Only real, approved domains appear (e.g., `gen-lang-client-0775253430.firebaseapp.com`, the actual AI Studio app hostname, and your real Cloudflare Pages hostname once connected).
- **Failure indicators:** Wildcards, unknown third-party domains, or missing production/preview host (causes sign-in failures).
- **Safe evidence:** Count of domains and confirmation each domain is recognized (do not paste private tokens).

### A7. Confirm Firebase Cloud Storage Is Unused / Locked
- **Where:** **Build → Storage** (if initialized at all).
- **Expected result:** Either Storage is **not set up** ("Get started" screen shown — best zero-cost state), OR if initialized, Rules deny all access (`allow read, write: if false;`) and zero files exist. Remember: `storageBucket` in `firebase-applet-config.json` is an auto-generated placeholder unused by SubProof.
- **Failure indicators:** Public read/write rules or uploaded PDF files present.
- **Safe evidence:** Write `Not initialized` or `Initialized — 0 files, rules deny all`.

### A8. Inventory Legacy Projects Without `assignedUserIds` (If Any Data Exists)
- **Where:** **Firestore Database → Data** → inspect `tenants/{tenantId}/projects` (read-only).
- **Expected result:** Zero projects exist yet, or every project has an `assignedUserIds` array containing its `createdBy` UID.
- **Failure indicators:** Older pre-PR #16 project documents lack `assignedUserIds` (non-owners will see zero access to them).
- **Safe evidence:** Count of legacy projects only (`0` or `N` — do **not** record customer project names, emails, or UIDs in shared reports).

---

## 3. Part B — Actions Requiring Explicit Owner Authorization

**STOP.** Do **not** perform any action below during read-only inspection. Each requires explicit project-owner approval. Use **canonical `main`** as the source of truth; never deploy the older staging snapshot.

| Action | Why Authorization Is Required | Prerequisite |
| --- | --- | --- |
| **B1. Reconcile any remaining staging fixes → canonical `main`** | Prevents overwriting canonical M5–M7, M9 regression coverage, and later milestones | Only if a specific staging change is still needed; manual diff review PR into `luishahn777-create/subproof` |
| **B2. Run Node 24 CI on canonical `main`** | Verifies Emulator (`npm run test:firebase-emulator`) and real PDFs (`npm run test:parser`) | PR open / commit on canonical `main` |
| **B3. Publish Firestore Rules** | Changes the live security boundary for `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05` | Complete full published-source comparison; canonical `main` CI green; verify no destructive impact on existing data; explicit owner approval; publish only canonical `main` rules |
| **B4. Create the 4 missing composite indexes** | Alters live database configuration; the Console currently shows none | Explicit owner approval; use exact field order/scope in A4; wait until every index status is **Enabled** |
| **B5. Enable Email/Password / adjust Authorized domains** | Changes who can authenticate against the live project | Explicit approval after A5/A6 |
| **B6. Create 2+ temporary test accounts & live test data** | Creates live records in Firebase Auth/Firestore | Explicit approval; use dedicated non-customer test addresses and delete afterward |
| **B7. Backfill `assignedUserIds` on legacy projects** | Modifies existing project documents | Only if A8 found `> 0`; follow `docs/legacy-project-access-migration.md` (creator-only, never auto-assign everyone) |

---

## 4. Part C — Manual Browser Verification (After Part B Authorized)

Use dedicated **non-customer test accounts** and **fictional/synthetic PDFs only**. Keep Browser DevTools open (`F12` → **Network** and **Console** tabs).

### C1. Owner, Member & Viewer Access + Tenant Isolation
- **Steps:**
  1. Sign up/sign in as **Test Owner** (verify email first), confirm mode badge reads `FIREBASE CLOUD (SUMMARIES ONLY)` and Workspace card says `Cloud PDF storage is disabled.` Note the **Owner's Workspace ID** shown in the top bar.
  2. Create a project and subcontractor, save contract terms, analyse a synthetic PDF, save a summary, and download a PDF report (note: if job/contract settings are changed after analysis, **Download PDF report** downloads locally *without* saving `reportMetadata`).
  3. Add **Test Member** (using their Firebase UID) as `member` — do **not** assign them to the project yet. Sign in as **Test Member** in a private window (this initially creates their own personal workspace `ws_<memberUid>`). Paste the **Owner's Workspace ID** into **Switch workspace ID (if invited)** → **Open**: confirm the unassigned project, its subcontractors, and history are **invisible**, and the **Workspace members** panel is hidden (members cannot list/get other members' emails/docs).
  4. As **Test Owner**, assign **Test Member** to the project (confirm creator remains selected). Refresh **Test Member**: confirm project appears, member can edit contract terms / add subcontractors / save summaries, and **cannot** change `assignedUserIds` or delete records (owner-only).
  5. Downgrade **Test Member** to `viewer`. Refresh: confirm onboarding shows `Read-only access…` and project/sub/contract write buttons are disabled.
  6. Test a brand-new **unverified** email account: confirm `#verify-banner` appears, `#ws-msg` reads `Verify your email address to create and write to your cloud workspace.`, and project/sub/contract controls are disabled (note: because no workspace exists yet, `#ws-onboarding-hint` currently shows `Loading workspace…` until the email is verified and refreshed).
  7. Confirm **cross-tenant isolation**: try switching Workspace ID to another tenant where the account is not a member → confirm rejection (`No active membership found for workspace "<id>".`). Note: invalid characters return `Enter a valid Workspace ID (letters, numbers, _ or -).`. Because a failed switch clears the active workspace state and hides **My workspace**, **refresh the page** (or re-enter your own Workspace ID) to return.
- **Failure indicators:** Any unassigned project/history visible, viewer can create/save, member can delete or view other members' docs, unverified account can write to cloud, or cross-tenant data loads.
- **Safe evidence:** Pass/fail checkbox per sub-step (no real emails, UIDs, or PDFs).

### C2. Privacy & Sanitized Error-Message Checks
- **Steps:**
  1. Trigger a harmless expected error (e.g., attempt an invalid workspace ID or viewer write, or observe a real Firestore permission error in DevTools).
  2. Check `#ws-msg`, `#export-status`, and **Console** tab.
  3. Open **Support & report a defect**, paste `test@example.com`, `(555) 123-4567`, and `%PDF-1.7 FAKE` (in that order), click **Download .txt report**, and open the downloaded file.
- **Expected result:** Application error messages are plain English (e.g., `Permission denied for this workspace action.`). **Zero** JSON blobs, user emails, UIDs, `providerData`, or internal Firestore paths appear in the UI or app console logs (note: the initial `testConnection()` probe against `test/connection` under default-deny rules may emit a normal browser/SDK permission-denied network message on page load before sign-in). Support `.txt` replaces the email, US phone pattern, and `%PDF-1.7 FAKE` with `[REDACTED_EMAIL]`, `[REDACTED_PHONE]`, and `[REDACTED PDF CONTENT]`. **Important:** `%PDF-` truncates everything after it in that field, and `support.js` does **not** auto-redact arbitrary customer names, street addresses, or policy numbers — never paste those. When context is included, only `{ mode, view, role, lastAnalysis, browserSummary }` (user-agent string) is appended.
- **Failure indicators:** Raw `{ "authInfo": ... }` JSON, email address, UID, or `%PDF-` bytes visible in UI or downloaded report.
- **Safe evidence:** Pass/fail note + redacted snippet if a failure occurred.

### C3. PDF-Locality Check (Network Audit)
- **Steps:**
  1. Open DevTools → **Network** tab → click **Clear**.
  2. Select a local synthetic PDF (both text-based and scanned/OCR if available), click **Analyse**, save summary, export PDF report, and generate a support report.
  3. Inspect requests in **Network** (filter by `Method: POST` or `Fetch/XHR`).
- **Expected result:** Local OCR fetches self-hosted `/vendor/tesseract/*`, `/vendor/tesseract-core/*`, and `/vendor/tesseract-lang/eng.traineddata.gz` via **same-origin `GET`** requests (no external CDN, no PDF bytes sent). In **Local Demo Mode**, **zero** `POST` requests occur after entering Demo Mode. In **Firebase mode**, the SDK loads via `GET` from `https://www.gstatic.com/firebasejs/13.5.1/...` and uses `POST` requests to `firestore.googleapis.com` — inspect their **payloads** to confirm only small summary/metadata JSON (verdict, counts, filename, byte size, page count, contract snapshot) is sent, with **zero** PDF bytes, base64 data, OCR text, or policy numbers.
- **Failure indicators:** Any upload endpoint, Storage bucket request, third-party OCR host, or request body containing PDF text or `%PDF-`.
- **Safe evidence:** Confirm `0 PDF/OCR payloads transmitted` + list only request hostnames if flagging an issue.

### C4. Desktop & Mobile Visual Inspection (Real Devices)
- **Steps:**
  1. Open the app on a desktop browser (Chrome/Safari/Firefox) and at least one **physical phone** (iOS Safari or Android Chrome). Also inspect inside the AI Studio preview iframe.
  2. Expand **Workspace history**, **Members**, **Contract limits**, **Support**, and run a synthetic sample.
  3. Scroll vertically and swipe horizontally.
- **Expected result:** Clean readability, no clipped text, no sideways page wobble/scroll, tappable buttons, readable banners (`LOCAL DEMO` vs `FIREBASE CLOUD`).
- **Failure indicators:** Horizontal page scroll, overlapping buttons, cut-off dropdown labels, or broken iframe layout.
- **Safe evidence:** Device + browser name + OS version + pass/fail (avoid screenshots containing real emails or customer data).

### C5. Keyboard & Screen-Reader Checks
- **Steps:**
  1. Using **only keyboard** (no mouse): tab to the **Sign in** tab → press `ArrowRight` (**Create account** focuses & opens), `End` (**Reset password**), `Home` (**Sign in**). Tab through the dashboard verifying visible focus outlines on every button, input, select, and `<summary>`.
  2. Turn on **VoiceOver** (macOS/iOS) or **NVDA** (Windows): verify every input/select announces a meaningful name (project name, subcontractor name, workspace ID, member UID/email/name/role, certificate PDF file) and status messages (`#ws-msg`, `#hint`, `#export-status`, `#support-status`) are announced automatically.
- **Expected result:** Every interactive control is reachable, visibly focused, properly named, and status updates announce without stealing focus.
- **Failure indicators:** Trapped focus, invisible focus ring, "unlabeled edit text", or unreachable tabs.
- **Safe evidence:** Assistive tech name/version + pass/fail note.

---

## 5. Documentation Gaps & Contradictions Fixed in M14 (Docs Only)

1. **`README.md` & `DEPLOY.md` Node version mismatch:** Updated stale `NODE_VERSION=20` / `Node.js 20+` to **`24`**, matching `.nvmrc` (`24`) and `package.json` (`>=24.12.0`).
2. **`DEPLOY.md` formatting & stale manifest:** Fixed literal `\n\n` escapes on line 17, updated stale `(M2)` / `(27 files)` summary to note the current M13 bundle (`38 files`), and clarified that `storageBucket` / `oAuthClientId` in `firebase-applet-config.json` are unused.
3. **`security_spec.md` scope drift:** Added concise updates noting `assignedUserIds` project-level isolation, M4.2 default-deny `/documents*` collections, sanitized `handleFirestoreError()`, and canonical `main`'s M7 `reviewTasks` + 18-state schema.
4. **`docs/M9-firebase-audit-evidence.md`:** Added cross-reference to this M14 operator checklist and clarified unused `storageBucket` / `oAuthClientId` config fields.
5. **No application code, legal rules, Firebase rules, or live data were modified.**

## 6. M15 Validation Against Staging Source Code
- **Validated against:** staging `firestore.rules` (561 lines), `firestore.indexes.json`, `firebase-applet-config.json`, `js/cloud/firebase-client.js`, `js/cloud/auth-state.js`, `js/io/ocr.js`, `js/ui/workspace.js`, `js/ui/app.js`, `js/ui/support.js`, and `index.html`.
- **Confirmed inaccuracies fixed above:** (1) added `Switch workspace ID` step for Test Member in C1; (2) clarified unverified new-account behavior (`currentTenant === null`, `#ws-onboarding-hint` shows `Loading workspace…`) in C1; (3) added refresh-to-recover instruction after failed cross-tenant switch in C1; (4) clarified `support.js` redaction limits (`%PDF-` truncates remainder; names/policy numbers are not auto-redacted) and initial `testConnection()` probe note in C2; (5) clarified self-hosted `/vendor/*` `GET`s during OCR and `gstatic`/Firestore payloads in C3; (6) specified `COLLECTION` scope/`fieldOverrides: []` in A4 and all remaining `firebase-applet-config.json` fields in Section 1.
- **Historical staging limitation:** At the time of the M15 source review, the connected staging snapshot did not contain canonical M5–M7 or the 5th M9 regression. Those canonical changes were deliberately preserved during integration.
- **Canonical integration check:** canonical `main` contains the M5 legal catalog, M7 `reviewTasks` rules, `assignedUserIds` project isolation, and explicit default-deny `/documents*` collections. The M15 PR and separate post-merge Node 24 CI run `53207576285` passed all 33 workflow steps.
- **Still unverified live:** deployed Firebase Console rules, Auth providers, authorized domains, composite index state, Storage initialization, and existing project data. Complete Part A read-only checks before any authorized live change.


## 7. M15 Canonical Integration Verification
- **Canonical commit:** `b00101b796cb6562a50148d69bd008e6a6d11ced` (M15 checklist-only reconciliation).
- **Post-merge CI:** GitHub Actions run `53207576285` completed successfully; all 33 steps passed on Node 24.
- **Scope:** Only this checklist document was changed in the M15 PR. No application code, legal catalog, Firestore rules, live Firebase settings, user data, billing, Cloudflare, or R2 were changed.
- **Pilot status remains NOT APPROVED:** CI success does not replace live Console inspection or human browser/accessibility verification.


## 8. M17 Live Firebase Console Evidence (2027-01-02)

- **Spark plan:** confirmed as Spark / No-cost ($0/month) in the owner's Console.
- **Firestore database:** confirmed database ID `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05`, location `us-west2`.
- **Composite indexes:** the Indexes page showed the empty-state panel; none of the four canonical composite indexes were listed. Creation is still a separately authorized live change.
- **Security Rules:** Console history shown by the owner contained Dec 30 entries. The previously pasted Rules excerpt appears older than canonical `main`, but the exact active/published revision was not captured in full; treat this as a blocker pending complete comparison. Do not publish yet.
- **No live changes:** no index was created, no Rules were published, no billing was enabled, and no Storage/Cloudflare service was initialized.
- **Remaining Console checks:** Email/Password and Anonymous provider states, authorized domains, Storage state, and existing project-data inventory.
