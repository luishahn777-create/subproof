# M9 Firebase Live Audit & Deployment Evidence

**Target Firebase Project:** `gen-lang-client-0775253430`  
**Target Firestore Database:** `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05`  
**Target Region / Plan:** `us-west2` — Spark free plan  
**Repository source of truth:** canonical `luishahn777-create/subproof` (`main`)  \n**Initial audit date:** 2027-01-01 (AI Studio staging workspace)  \n**Live Console update:** 2027-01-02

## 1. Live Access Status

| Check | Status | Evidence |
| --- | --- | --- |
| `firebase-applet-config.json` matches target project & database | **PASS** | `projectId: "gen-lang-client-0775253430"`, `firestoreDatabaseId: "ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05"`, `authDomain: "gen-lang-client-0775253430.firebaseapp.com"` |
| `firebase-tools` CLI authenticated session | **BLOCKED (No credentials)** | `firebase-tools` v16.0.1 is installed, but `~/.config/configstore/firebase-tools.json` is empty (`2` bytes) and no `FIREBASE_*` / `GOOGLE_APPLICATION_*` / `GCLOUD_*` env vars are present |
| Read-only inspection of live Firestore rules | **BLOCKED (Not available)** | The AI Studio Firebase RPC integration exposes `GetFirebaseTos`, `ProvisionFirebase`, and `DeployRules` only — no read-only RPC exists to fetch live deployed rules, indexes, Auth providers, or authorized domains |
| Read-only inspection of live Firestore indexes | **BLOCKED (Not available)** | Same limitation — cannot inspect live composite index build states from this container |
| Read-only inspection / enablement of Email/Password Auth | **BLOCKED (Manual console action)** | Cannot inspect or toggle Firebase Auth sign-in providers from this container; must be checked in Firebase Console |
| Authorized domains inspection | **BLOCKED (Manual console action)** | Cannot read or modify Authentication → Settings → Authorized domains from this container |

## 2. Deployment Gate Decision — **DEPLOYMENT STOPPED**

**Live `DeployRules` was intentionally NOT executed. Zero live changes were made to Firebase.**

Reason required by safety gate:
- The prompt requires preserving **review-task access controls (`reviewTasks`)**, **18-state research coverage (113 catalog rules, 241 source records)**, tenant isolation, project-assignment checks, and explicit denial of private document collections — and explicitly states: *"Never deploy outdated or weaker rules. If the source is incomplete or inconsistent, stop deployment and explain the exact issue."*
- Inspecting this staging workspace confirms it is based on an **earlier M4.2 snapshot**:
  - `firestore.rules` (561 lines) does **NOT** include `reviewTasks` access-control rules (M7).
  - `firestore.rules` and `firebase-blueprint.json` allow only **5 states** (`TX`, `FL`, `NC`, `NY`, `CA`), not the 18-state / M6.1–M6.2 schema present on canonical `main`.
  - `docs/` in this staging workspace contains only M4.2 and legacy-migration docs — **no** M5 (18 states / 113 rules / 241 sources), M6.1/M6.2, or M7 docs.
- Calling `DeployRules` from this staging workspace would deploy outdated rules missing M7 `reviewTasks` protections and M6/M5 schema updates.

## 3. Source Rules Verification (What IS Verified Locally)

- `npx eslint firestore.rules` passed with zero errors.
- `firestore.rules` in this staging workspace enforces:
  - Global default deny (`match /{document=**} { allow read, write: if false; }`).
  - Active-member tenant isolation, owner-only member management, and project assignment checks (`assignedUserIds`).
  - Explicit denial of private document collections (`/documents`, `/documentUploadIntents`, `/documentAuditEvents` all `allow read, write: if false;`).
  - Immutable minimized `/analysisSummaries` and `/reportMetadata` (no PDFs or OCR text).
- `firestore.indexes.json` defines the 4 composite indexes used for deterministic newest-first pagination on `analysisSummaries` and `reportMetadata`.

## 4. Exact Manual Browser Steps (No Desktop Software or PowerShell Required)

All steps below are performed directly in your web browser inside Firebase Console for project `gen-lang-client-0775253430`:

1. **Reconcile source before deploying rules:**
   - Open canonical `luishahn777-create/subproof` `main` (which holds M5 18-state research, M6.1/M6.2 project location metadata, and M7 `reviewTasks` rules).
   - Compare canonical `firestore.rules` against the staging M8/M9 edits (do **not** overwrite canonical `firestore.rules` with this staging workspace's older 5-state file).
2. **Inspect and publish Firestore Rules:**
   - In Firebase Console → **Firestore Database** → select database `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05` (`us-west2`).
   - Open **Rules** tab and compare the live rules against canonical `main`'s verified `firestore.rules` (confirm `reviewTasks`, tenant isolation, `assignedUserIds`, and `allow read, write: if false;` on `/documents`, `/documentUploadIntents`, `/documentAuditEvents`).
   - Publish only from canonical `main`'s complete, CI-verified `firestore.rules` (never from this staging snapshot).
3. **Verify Firestore Composite Indexes:**
   - In **Firestore Database → Indexes → Composite**, confirm the 4 indexes from `firestore.indexes.json` exist with status **Enabled** for `analysisSummaries` (`tenantId` ASC, `createdAt` DESC, `__name__` DESC — and with `projectId` ASC) and `reportMetadata` (`tenantId` ASC, `generatedAt` DESC, `__name__` DESC — and with `projectId` ASC). Add any missing index directly in the console UI.
4. **Check Email/Password Authentication:**
   - Open **Authentication → Sign-in method**.
   - Verify **Email/Password** is **Enabled** (Email link / passwordless sign-in can stay off unless desired).
   - Confirm no unintended anonymous auth provider is enabled.
5. **Verify Authorized Domains:**
   - Open **Authentication → Settings → Authorized domains**.
   - Confirm only legitimate domains for your app are listed (e.g., `gen-lang-client-0775253430.firebaseapp.com`, your actual AI Studio app host, and your real Cloudflare Pages domain once connected). Do not add wildcard or guessed domains.
6. **Confirm Spark Free Plan Safety:**
   - Confirm the project remains on the **Spark** plan with billing disabled (no Cloud Storage bucket uploads, no Blaze-only triggers).


## M14 Manual Pilot Verification
The read-only operator walkthrough and separately gated actions are documented in [M14 Manual Pilot Verification & Operator Checklist](M14-manual-pilot-operator-checklist.md). Live rules, indexes, Auth providers, authorized domains, billing plan, and Storage state remain unverified until inspected in Firebase Console. No live Firebase changes are authorized by this document.


## 5. Owner-Provided Live Console Evidence — 2027-01-02

This section supersedes the earlier "unverified live" status only for the specific checks listed below. Evidence is based on screenshots supplied by the project owner; no Firebase administrative API or CLI credentials were used.

| Check | Live status | Evidence / limitation |
| --- | --- | --- |
| Billing plan | **PASS — Spark / No-cost ($0/month)** | Firebase Usage and billing page showed Spark and $0/month. No upgrade or billing activation performed. |
| Firestore database | **PASS — ID and region confirmed** | Database ID `ai-studio-subproof-077fd220-60a0-44d5-963c-2bef73cbbb05`, region `us-west2`. |
| Composite indexes | **FAIL / MISSING — 0 listed** | Indexes page showed the empty-state panel with no composite index rows. Canonical `firestore.indexes.json` defines four required collection-scope indexes. |
| Published Firestore Rules | **BLOCKED — suspected drift** | Console history entries shown were dated Dec 30. A previously pasted Rules excerpt appeared older than canonical `main`, but the complete active/published source and selected revision were not captured together. Do not publish until the exact live source is compared with canonical `main`. |
| Auth providers / authorized domains | **NOT YET CHECKED** | Must be inspected in Firebase Console. |
| Cloud Storage initialization / existing project data | **NOT YET CHECKED** | Must be inspected read-only. |

### Canonical composite index definitions

The authoritative definitions are in the repository's `firestore.indexes.json` (collection scope; `fieldOverrides: []`):

1. `analysisSummaries`: `tenantId ASCENDING`, `createdAt DESCENDING`, `__name__ DESCENDING`.
2. `reportMetadata`: `tenantId ASCENDING`, `generatedAt DESCENDING`, `__name__ DESCENDING`.
3. `analysisSummaries`: `tenantId ASCENDING`, `projectId ASCENDING`, `createdAt DESCENDING`, `__name__ DESCENDING`.
4. `reportMetadata`: `tenantId ASCENDING`, `projectId ASCENDING`, `generatedAt DESCENDING`, `__name__ DESCENDING`.

Firestore index creation is a live database configuration change. The owner must explicitly approve it; after creation, wait for each index to reach **Enabled** before pilot testing. Firebase documents that index builds can take several minutes or longer depending on setup and backfill: https://firebase.google.com/docs/firestore/query-data/indexing.

### Safety decision

**Pilot remains NOT APPROVED.** No Rules publication, index creation, Auth change, Storage initialization, billing activation, or customer-data operation was performed during this audit. Continue with read-only checks, then request explicit authorization before live mutations.
