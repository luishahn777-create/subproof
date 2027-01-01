# M14 Manual Pilot Verification & Operator Checklist

**Workspace:** `luishahn777-create/subproof-ai-studio-staging-2026-12-30`  
**Prepared:** 2027-01-01  
**Pilot Status:** **NOT APPROVED YET.** Do not invite real customers until every **STOP** and **MANUAL CHECK** item below is verified and signed off by the project owner.  
**Cost Constraint:** Zero budget (Spark free plan; no billing, no Cloudflare R2, no paid services).

---

## 1. Facts vs. Assumptions vs. Unverified Settings

| Category | Item | Exact Status |
| --- | --- | --- |
| **Verified Fact (repo)** | Target config in `firebase-applet-config.json`: project `gen-lang-client-0775253430`, database `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05`, `authDomain` `gen-lang-client-0775253430.firebaseapp.com` | Verified locally (file inspected) |
| **Verified Fact (repo)** | `firebase-applet-config.json` also lists `storageBucket` (`gen-lang-client-0775253430.firebasestorage.app`) and `oAuthClientId` | Present in config, **unused by app** (no Firebase Storage uploads, no Google Sign-In UI) |
| **Verified Fact (repo)** | Local `firestore.rules` locks `/documents`, `/documentUploadIntents`, and `/documentAuditEvents` (`allow read, write: if false;`) and passes `eslint` | Verified locally; **NOT deployed from staging** |
| **Verified Fact (repo)** | Local `firestore.indexes.json` defines 4 composite indexes (`analysisSummaries` & `reportMetadata`, with and without `projectId`) | Verified locally; live index state unverified |
| **Verified Fact (repo)** | Runtime requirement is Node 24 (`.nvmrc`: `24`; `package.json` `engines`: `>=24.12.0`) | Fixed stale `NODE_VERSION=20` references in `README.md` and `DEPLOY.md` |
| **Verified Fact (repo)** | Staging snapshot lacks canonical `main` M5 (18-state catalog, 113 rules, 241 sources), M6.1/M6.2, M7 (`reviewTasks`), and the 5th M9 regression test (staging has **4** M9 tests) | Verified locally; **do NOT deploy rules from staging** |
| **Verified Fact (auto)** | Automated checks & headless Chromium QA (`1280×800`, `390×844`, `320×568`) passed in M13 (`docs/M13-release-acceptance-report.md`) | Automated evidence only (not real Firebase or human visual QA) |
| **Assumption** | Firebase project is intended to remain on the **Spark free plan** in region `us-west2` | **Unverified live** — confirm in Firebase Console |
| **Unverified Live Setting** | Live deployed Firestore Rules, live composite index status, Email/Password sign-in enabled, Anonymous auth disabled, Authorized domains list, Cloud Storage bucket disabled/unused, legacy projects missing `assignedUserIds` | Must be checked manually in Firebase Console |

---

## 2. Part A — Read-Only Inspection (Safe Now; Makes Zero Changes)

Do **not** click Publish, Save, Enable, Add, or Delete in this section.

### A1. Confirm Spark Free Plan & Billing Disabled
- **Where:** [Firebase Console](https://console.firebase.google.com) → project `gen-lang-client-0775253430` → bottom-left plan badge (**Usage and billing**).
- **Expected result:** Plan shows **Spark** (free tier). No active Blaze upgrade or payment method required.
- **Failure indicators:** Plan shows **Blaze**, paid usage alerts appear, or Storage/Functions show billable activity.
- **Safe evidence:** Write `Spark / billing OFF` + date (do **not** screenshot billing addresses or card digits).

### A2. Confirm Firestore Database ID & Region
- **Where:** Firebase Console → **Build → Firestore Database** → database selector dropdown near the top.
- **Expected result:** Database `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05` exists in region `us-west2`.
- **Failure indicators:** Database missing, app pointed at `(default)` instead, or unexpected customer documents present.
- **Safe evidence:** Write exact database ID, region, and `empty / test-only / contains real data` (no customer names or emails).

### A3. Read-Only Check of Deployed Firestore Rules
- **Where:** **Firestore Database → Rules** tab (with `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05` selected).
- **Expected result:** Compare side-by-side against **canonical `luishahn777-create/subproof` `main`** `firestore.rules` (NOT staging). Confirm it contains:
  - Global default deny (`allow read, write: if false;`)
  - Active-member tenant isolation & owner-only member management
  - `assignedUserIds` project-level checks
  - M7 `reviewTasks` access controls (canonical `main`)
  - Explicit deny on `/documents`, `/documentUploadIntents`, `/documentAuditEvents`
  - Email-verification check (`email_verified == true`) on writes
- **Failure indicators:** Open test-mode rule (`allow read, write: if true;`), missing `reviewTasks`, missing `assignedUserIds`, missing `/documents` deny blocks, or older 5-state staging rules deployed.
- **Safe evidence:** Note match/mismatch status and last published timestamp shown in Console.

### A4. Verify All 4 Composite Indexes Are Enabled
- **Where:** **Firestore Database → Indexes → Composite**.
- **Expected result:** All 4 indexes from `firestore.indexes.json` appear with status **Enabled**:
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

**STOP.** Do **not** perform any action below during read-only inspection. Each requires explicit project-owner approval and must use **canonical `main`**, not this staging snapshot.

| Action | Why Authorization Is Required | Prerequisite |
| --- | --- | --- |
| **B1. Reconcile staging fixes → canonical `main`** | Prevents overwriting canonical M5 (18 states), M6.1/M6.2, M7 (`reviewTasks`), and the 5th M9 regression test | Manual diff review PR into `luishahn777-create/subproof` |
| **B2. Run Node 24 CI on canonical `main`** | Verifies Emulator (`npm run test:firebase-emulator`) and real PDFs (`npm run test:parser`) | PR open / commit on canonical `main` |
| **B3. Publish Firestore Rules** | Changes live security boundary for `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05` | B1 + B2 green; **publish only from canonical `main`** |
| **B4. Create missing composite indexes** | Alters live database configuration | Explicit approval after A4 shows missing index |
| **B5. Enable Email/Password / adjust Authorized domains** | Changes who can authenticate against the live project | Explicit approval after A5/A6 |
| **B6. Create 2+ temporary test accounts & live test data** | Creates live records in Firebase Auth/Firestore | Explicit approval; use dedicated non-customer test addresses and delete afterward |
| **B7. Backfill `assignedUserIds` on legacy projects** | Modifies existing project documents | Only if A8 found `> 0`; follow `docs/legacy-project-access-migration.md` (creator-only, never auto-assign everyone) |

---

## 4. Part C — Manual Browser Verification (After Part B Authorized)

Use dedicated **non-customer test accounts** and **fictional/synthetic PDFs only**. Keep Browser DevTools open (`F12` → **Network** and **Console** tabs).

### C1. Owner, Member & Viewer Access + Tenant Isolation
- **Steps:**
  1. Sign up/sign in as **Test Owner** (verify email first), confirm mode badge reads `FIREBASE CLOUD (SUMMARIES ONLY)` and Workspace card says `Cloud PDF storage is disabled.`
  2. Create a project and subcontractor, save contract terms, analyse a synthetic PDF, save a summary, and download a PDF report.
  3. Add **Test Member** (using their Firebase UID) as `member` — do **not** assign them to the project yet. Sign in as **Test Member** in a private window: confirm the unassigned project, its subcontractors, and history are **invisible**.
  4. As **Test Owner**, assign **Test Member** to the project (confirm creator remains selected). Refresh **Test Member**: confirm project appears and can write.
  5. Downgrade **Test Member** to `viewer`. Refresh: confirm onboarding shows `Read-only access…` and project/sub/contract write buttons are disabled.
  6. Test an **unverified** email account: confirm verification banner appears and cloud writes are blocked.
  7. Confirm **cross-tenant isolation**: try switching Workspace ID to another tenant where the account is not a member → confirm rejection (`No active membership found…`).
- **Failure indicators:** Any unassigned project/history visible, viewer can create/save, unverified account can write to cloud, or cross-tenant data loads.
- **Safe evidence:** Pass/fail checkbox per sub-step (no real emails, UIDs, or PDFs).

### C2. Privacy & Sanitized Error-Message Checks
- **Steps:**
  1. Trigger a harmless expected error (e.g., attempt an invalid workspace ID or viewer write, or observe a real Firestore permission error in DevTools).
  2. Check `#ws-msg`, `#export-status`, and **Console** tab.
  3. Open **Support & report a defect**, paste `test@example.com`, `(555) 123-4567`, and `%PDF-1.7 FAKE`, click **Download .txt report**, and open the downloaded file.
- **Expected result:** Error messages are plain English (e.g., `Permission denied for this workspace action.`). **Zero** JSON blobs, user emails, UIDs, `providerData`, or internal Firestore paths appear in the UI or console. Support `.txt` replaces all 3 items with `[REDACTED_EMAIL]`, `[REDACTED_PHONE]`, and `[REDACTED PDF CONTENT]`.
- **Failure indicators:** Raw `{ "authInfo": ... }` JSON, email address, UID, or `%PDF-` bytes visible anywhere.
- **Safe evidence:** Pass/fail note + redacted snippet if a failure occurred.

### C3. PDF-Locality Check (Network Audit)
- **Steps:**
  1. Open DevTools → **Network** tab → click **Clear**.
  2. Select a local synthetic PDF (both text-based and scanned/OCR if available), click **Analyse**, save summary, export PDF report, and generate a support report.
  3. Inspect every request in **Network** (filter by `Method: POST` or `Fetch/XHR`).
- **Expected result:** Only small Firestore summary/metadata JSON payloads occur in Firebase mode (verdict, counts, filename, byte size, page count, contract snapshot). **Zero** requests carry PDF bytes, base64 data, OCR text, or policy numbers. In **Local Demo Mode**, **zero** POST requests occur after entering Demo Mode.
- **Failure indicators:** Any upload endpoint, Storage bucket request, or request body containing PDF text or `%PDF-`.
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
