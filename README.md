# SubProof — implementation status (M1–M15 zero-cost pilot readiness)

SubProof is a browser-based assistant for reviewing subcontractor Certificates of Insurance (ACORD 25) against configurable project requirements. It is an informational workflow tool, not legal advice and not a determination that an insurer will provide coverage.

## Current implementation

### M1 — PDF parsing and conservative comparison
- Browser-side PDF text extraction with a 15 MB upload limit, PDF signature checks, corrupted/password-protected file handling, and a 50-page processing cap.
- Structured findings retain provenance and confidence; unresolved or inferred values are not promoted to verified.
- Additional Insured status is not verified from a certificate checkbox or form number alone. Endorsement evidence remains subject to review.
- Preliminary example requirements are not a complete legal or contractual rule set. Selecting a state does not yet load state-specific requirements.

### M2 — Local OCR and PDF report export
- Scanned-PDF detection and optional local OCR using self-hosted Tesseract.js assets; OCR is capped at 10 pages.
- OCR-derived fields are marked inferred and cannot produce a verified outcome.
- Local PDF reports include findings, provenance, confidence, extraction details, limitations, and a disclaimer.
- PDF parsing, OCR, comparison, and report generation run in the browser. Original PDFs and OCR text are not uploaded to the application server.

### M3 — Accounts and workspace persistence (implementation)
- Firebase Authentication flows for email/password sign-up, sign-in, sign-out, and password reset.
- Firestore tenant/workspace schema and security rules for owner/member/viewer access.
- Only minimized analysis summaries and report metadata are designed to be stored; original PDFs and extracted/OCR text are excluded.
- Local Demo Mode is available as a separate browser-only fallback.
- Automated M3 tests cover schema, data minimization, and local tenant isolation. Firebase Auth and Firestore emulator end-to-end tests run in CI; they do not prove live-project configuration.
- The Firestore rules in this repository are source code only. They have not been deployed from this repository; compare with the currently deployed Firebase rules before publishing any change.

### M4.1 — Local PDF intake hardening
- Validate file extension, browser MIME (when available), file size, and PDF signature before analysis is enabled.
- Sanitize displayed filenames and discard stale analysis output when a new file is selected.
- Files remain in the browser; this does not add cloud file storage or imply that local browser memory is encrypted.

### M4.2 — Private document storage readiness (implemented locally; provider disabled)
- Security architecture, threat invariants, local readiness implementation, and provider activation checklist: [docs/M4-private-document-storage-design.md](docs/M4-private-document-storage-design.md).
- Provider comparison and conditional recommendation (**Cloudflare R2 Standard + Worker R2 binding**, not activated): [docs/M4-storage-provider-decision.md](docs/M4-storage-provider-decision.md).
- Local modules provide opaque tenant/project-scoped object keys, upload/finalize validation, role and membership authorization policy, lifecycle state machines, minimized metadata/audit allowlists, safe error handling, provider-neutral adapter contract, and a disabled fail-closed default.
- Local Web Crypto SHA-256 support is available for future integrity checks. Static and ZIP packaging manifests include the required storage and file-security modules.
- Firestore client access to `/documents`, `/documentUploadIntents`, and `/documentAuditEvents` is explicitly denied in source rules; rules have not been deployed.
- `npm run test:storage-readiness` verifies the disabled adapter, policy, authorization, validation, minimization, and repository invariants.
- No storage provider, bucket, Worker, billing, secret, or upload API is connected. No fake upload flow exists; original PDFs remain browser-local.
- A conservative, research-only legal catalog covering federal requirements and eighteen states (TX, FL, CA, NY, NC, GA, IL, OH, PA, WA, NJ, VA, TN, CO, AZ, MI, MA and MD) is available at [docs/legal-rule-catalog-v1.0.json](docs/legal-rule-catalog-v1.0.json). The linked official source inventory and per-source review queue are in [docs/legal-source-registry-v1.0.json](docs/legal-source-registry-v1.0.json), with the process in [docs/legal-source-review-workflow.md](docs/legal-source-review-workflow.md). Sources are not treated as full-text verified merely because a URL is recorded. These files are not connected to the application decision engine; unresolved legal questions remain human-review-only.
- The source-text review memoranda cover [Federal FAR](docs/legal-source-review-federal-far-2027-01-01.md), [Texas Insurance/Labor Codes](docs/legal-source-review-texas-2027-01-01.md), [Florida workers' compensation](docs/legal-source-review-florida-2027-01-01.md), [California workers' compensation](docs/legal-source-review-california-2027-01-01.md), [New York workers' compensation / DB-PFL](docs/legal-source-review-new-york-2027-01-01.md), [North Carolina workers' compensation](docs/legal-source-review-north-carolina-2027-01-01.md), [Georgia workers' compensation](docs/legal-source-review-georgia-2027-01-01.md), [Illinois workers' compensation / construction classification](docs/legal-source-review-illinois-2027-01-01.md), [Ohio workers' compensation / subcontractor liability](docs/legal-source-review-ohio-2027-01-01.md), [Pennsylvania workers' compensation / subcontractor proof](docs/legal-source-review-pennsylvania-2027-01-01.md), [Washington workers' compensation / prime-contractor liability](docs/legal-source-review-washington-2027-01-01.md), [New Jersey workers' compensation / subcontractor liability](docs/legal-source-review-new-jersey-2027-01-01.md), [Virginia workers' compensation / statutory employer liability](docs/legal-source-review-virginia-2027-01-01.md), [Tennessee construction workers' compensation / exemption registry](docs/legal-source-review-tennessee-2027-01-01.md), and [Colorado construction workers' compensation / permit declarations](docs/legal-source-review-colorado-2027-01-01.md), and [Arizona workers' compensation / contractor coverage](docs/legal-source-review-arizona-2027-01-01.md), and [Michigan workers' compensation / construction contractor liability](docs/legal-source-review-michigan-2027-01-01.md), and [Massachusetts workers' compensation / construction subcontractor compliance](docs/legal-source-review-massachusetts-2027-01-01.md), and [Maryland workers' compensation / statutory employer rules](docs/legal-source-review-maryland-2027-01-01.md). They record exact sections, corrected scope and evidence requirements; they are AI-assisted research, not qualified legal approval. The registry remains research-only and no rule is active.
- No cloud storage provider has been selected or connected. No upload endpoint, bucket, storage SDK, service credential, or production configuration has been added.
- Until a provider and server-side authorization implementation are reviewed and tested, original PDFs must remain browser-local.

### M6.2 — Nationwide project location metadata (50 states + DC)
- Project state selection, shared schema validation, Firestore rules and the Firebase blueprint support all 50 U.S. states plus the District of Columbia.
- State is project metadata only. Selecting a state does not apply legal rules or generate a state-specific compliance decision. The legal research catalog currently covers 18 researched states and remains research-only and human-review-only.
- The Firestore rules in this repository are source code only and have not been deployed to the live Firebase project.
- Scope and future update checklist: [M6.2 nationwide project location metadata](docs/project-jurisdiction-context-m6.2.md).

### M7.1 — Project-scoped manual review queue
- Owners and project-assigned members can create and update manual follow-up tasks for a selected subcontractor; viewers can read but not change them.
- Tasks use fixed categories, bounded titles, priority and status. Resolved tasks are retained as an audit trail; deletion is disabled.
- Tasks contain workflow metadata only. PDFs, OCR text, policy text, extracted document contents and legal/coverage verdicts are never stored in task records.
- Tasks are created manually; the application does not automatically infer or resolve legal/coverage decisions.
- The same workflow is available in Local Demo Mode. Cloud Firestore rules are source code only and have not been deployed to the live Firebase project.
- Scope and security details: [M7.1 manual review queue](docs/M7-manual-review-queue-v1.md).

### M8 — Zero-Cost MVP Completion (merged to canonical main)
- **Verdict integrity fix:** `js/cloud/schema.js` now explicitly normalizes engine verdict `not_compliant` to Firestore/schema enum `non_compliant` via `normalizeVerdictForStorage()`, preventing `NOT COMPLIANT` certificates from being silently downgraded to `needs_review` in saved summaries, report metadata, and subcontractor status. `js/ui/workspace.js` formats `non_compliant` cleanly as `NOT COMPLIANT`.
- **Accurate PDF report export:** `js/report/pdf-export.js` now prints the actual requirements basis (`user_supplied_contract` reference, effective date, GL/umbrella limits, and selected endorsements vs. illustrative examples), a findings summary count row, and a matching disclaimer.
- **Safer local workflow & review tools:** `js/ui/app.js` enforces `lastValidatedFile` so invalid/spoofed files can never re-enable analysis after cancel/error, warns via `#stale-banner` when job/contract settings or the selected project/subcontractor change after analysis, prevents saving stale summaries under modified job settings, preserves unsaved form edits when saving summaries/reports (`preserveForm`), surfaces metadata save errors instead of swallowing them, and adds a local zero-cost **Copy review checklist** button (`buildReviewChecklistText()`).
- **Workspace & accessibility polish:** `index.html`, `css/app.css`, and `js/ui/workspace.js` add tab/tabpanel ARIA wiring (`aria-selected`, `aria-controls`, `role="tabpanel"`), live status regions (`role="status"`, `aria-live="polite"`), progress bar ARIA values, `:focus-visible` outlines, client-side contract profile validation before save, explicit creator-retained feedback on project access changes, and a **My workspace** return button when viewing a switched workspace.
- **Canonical `main` note (M5–M7):** The canonical repository (`luishahn777-create/subproof`) already tracks M5 (18 researched states), M6.1/M6.2 (project location metadata), and M7 (manual review queue design under `reviewTasks`). This staging snapshot does not duplicate or overwrite those M5–M7 files and does not expand legal research beyond existing code.

#### Deferred because it requires money or an external service
- Cloudflare R2 private cloud PDF storage, Worker API, and paid subscription/billing activation.
- Firebase Blaze plan features (Cloud Storage, Cloud Functions, scheduled jobs, paid email triggers).
- Paid OCR or AI/LLM APIs, automated malware scanning services, and transactional email beyond Firebase Auth defaults.
- Custom-domain paid hosting, production monitoring/alerting, customer support/billing systems, and attorney-reviewed 50-state legal rulebooks.

## M9 — Zero-Cost Pilot Readiness

- Browser-local support and defect report builder with conservative redaction; no external submission or invented contact address.
- Fictional synthetic demo workspace and certificate fixtures, restricted to Local Demo Mode; only minimized analysis summaries are saved.
- Firebase live audit evidence and pilot acceptance checklist: see `docs/M9-firebase-audit-evidence.md` and `docs/M9-pilot-readiness-and-acceptance.md`.
- Firebase live rules, Auth and index state remain unverified; no live Firebase changes were made. Publish only the canonical CI-verified Firestore rules after live-console reconciliation.
- No billing, Cloudflare/R2, paid APIs, PDF upload, OCR upload, or legal-rule activation.

### M14 — Manual pilot verification
- Added a read-only operator checklist for Firebase configuration, rules/index review, authentication settings, document-storage boundaries, privacy, tenant access, PDF locality, mobile, keyboard and screen-reader checks: [M14 operator checklist](docs/M14-manual-pilot-operator-checklist.md).
- The checklist does not approve a live pilot. Live settings remain unverified; any publishing, account creation, index changes, data migration, billing or infrastructure action requires separate explicit authorization. No Firebase changes are made by this documentation milestone.

### M15 — Checklist validation
- Corrected the operator checklist using a source-code review of the connected staging workspace; changes were documentation-only.
- Reconciled the checklist into canonical `main` without copying the older staging rules, legal data, application code, or tests.
- Canonical post-merge Node 24 CI run `53207576285` passed all 33 steps. This verifies repository tests/builds, not live Firebase Console settings or human pilot checks.
- Live Firebase rules/Auth/indexes, physical-device accessibility checks, and any production deployment remain unverified or unauthorized.

## Build and deploy

### Cloudflare Pages (static deployment)
The canonical repository is `luishahn777-create/subproof`. The static build copies the browser app and required self-hosted runtime assets into `dist/`.

    npm install --omit=dev
    npm run build:static

Cloudflare Pages settings:
- Production branch: `main`
- Framework preset: `None`
- Build command: `npm install --omit=dev && npm run build:static`
- Build output directory: `dist`
- Environment variable: `NODE_VERSION=24`

CI runs `npm run test:static-build` and uploads the generated `dist/` folder as a `cloudflare-pages-dist` artifact. This validates the build output; it does not itself connect a Cloudflare account or deploy the site.

### Other run options

    npm install
    npm run dev        # Express server at http://localhost:3000
    npm run serve      # zero-dependency static Node server at http://localhost:4173
    npm run zip        # deterministic standalone subproof.zip

See [DEPLOY.md](DEPLOY.md) for deployment details.

## Tests

- `npm run build` — JavaScript syntax checks
- `npm run test:unit` — unit fixtures
- `npm run test:regressions` — regression cases
- `npm run test:m2` — OCR, provenance, report export, offline asset checks
- `npm run test:file-security` — local PDF filename, MIME, size, and signature validation
- `npm run test:m8` — M8 verdict normalization, contract-basis PDF export, report escaping/checklist helper, end-to-end zero-cost Demo Mode workflow, and accessibility/guard invariants
- `npm run test:m11` — M11/M11.1 OCR cancellation, PDF page cleanup, late-promise handling, and workspace async race regressions
- `npm run test:m12` — M12 first-customer workflow, mode clarity, onboarding, validation, summary isolation, and history-count regressions
- `npm run test:m13` — M13 release-candidate regressions: sanitized `handleFirestoreError()` (no email/UID/path leak), auth tablist keyboard navigation, mobile `.ws-inline-sel` overflow constraints, and explicit `aria-label` coverage
- `npm run test:m3` — Auth state, Firestore schema, tenant isolation, and UI integration checks
- `npm run test:firebase-emulator` — Firebase Auth sign-up/sign-in/email verification/password reset plus Firestore security-rule integration tests against local emulators (no production Firebase writes)
- `npm run test:packaging` — deterministic ZIP, exclusion, extraction, and server smoke tests
- `npm run test:static-build` — Cloudflare Pages output and runtime-asset checks
- `npm run test:parser` — real-PDF parser cases; CI downloads public sample PDFs and verifies their signatures
- Browser harnesses: `/tests/run.html` and `/tests/m2-browser.html`

The Firebase emulator suite is a local integration test; it does not verify the live Firebase project's deployed rules, production Auth settings, or real customer accounts.

### M9 — Zero-cost pilot readiness (in progress)
- M9 is limited to release preparation, customer-facing clarity, and verification that can be completed without paid services.
- No production launch is authorized by this milestone alone. Live Firebase configuration, deployed Firestore rules, browser-level customer workflow, privacy/support disclosures, and a controlled pilot acceptance test must be verified before onboarding real customer data.
- Cloudflare Pages, R2, Workers, Firebase Blaze, paid OCR/AI, paid monitoring, custom domains, and billing remain explicitly deferred until the first customer and the user's approval.
- A visible in-app pilot/data-handling notice, user guide and acceptance checklist are now implemented; live Firebase verification and manual pilot gates remain open. See [M9 zero-cost pilot readiness](docs/M9-zero-cost-pilot-readiness.md), [pilot user guide](docs/M9-pilot-user-guide.md), and [pilot acceptance checklist](docs/M9-pilot-acceptance-checklist.md).

## Not yet production-complete

- Secure private document storage, server-side upload/download authorization, retention and deletion workflows.
- Reconciliation and controlled deployment of Firestore rules.
- Live Firebase sign-up/sign-in and Firestore end-to-end validation.
- Complete, source-cited, versioned state-by-state and contract-specific insurance requirements across the United States.
- Human-reviewed validation against a wider range of real customer certificates and endorsements.
- Production monitoring, support, billing, and customer onboarding.
- Cloudflare Pages account connection and first live deployment.

## Safety and scope

A Certificate of Insurance is evidence of reported policy information; it is not the insurance policy or an endorsement and it does not itself amend coverage. SubProof must not imply that a COI alone establishes Additional Insured status or guarantees coverage. Final acceptance should be checked against the actual policy, endorsements, contract, and qualified insurance/legal professionals.
