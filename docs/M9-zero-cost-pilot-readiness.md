# M9 — Zero-cost pilot readiness gate

**Status:** In progress — preparation only. This document does not authorize public launch, production deployment, or processing real customer documents.

## Non-negotiable cost boundary

Until the first paying customer and explicit user approval:
- Do not connect Cloudflare or activate R2, Workers, Pages billing, or any paid Cloudflare feature.
- Do not upgrade Firebase to Blaze or activate Cloud Storage, Cloud Functions, scheduled jobs, or paid email.
- Do not add paid OCR/AI APIs, malware-scanning services, paid monitoring, a paid domain, or other recurring services.
- Keep original PDFs, PDF text extraction, OCR, comparison, and report generation in the browser. Do not upload original PDFs or OCR text.
- Do not introduce a fake upload, fake cloud backup, or misleading claim that private cloud document storage is available.

## Current product boundary

SubProof is an informational COI review workflow, not legal advice, a coverage determination, or a guarantee of insurance. A COI is not the policy or an endorsement. Final acceptance must be checked against the actual contract, policy and endorsements by appropriately qualified people.

The current legal research catalog covers 18 researched states (TX, FL, CA, NY, NC, GA, IL, OH, PA, WA, NJ, VA, TN, CO, AZ, MI, MA and MD). It remains research-only and is not connected to the decision engine. The 50-state-plus-DC project location selector is metadata only. Do not activate unverified rules or expand legal coverage as part of M9.

## M9 release gates

### Gate 1 — Repository and automated quality
- [x] M8 is merged to canonical `main`.
- [x] Post-merge CI passed, including M8, unit, regression, M2, M3, Firebase emulator, M4.1, M4.2, legal catalog/source registry, real-PDF parser, packaging, build and static-build checks.
- [x] Remove duplicate `test:m8` package script entry.
- [x] Add the M9 pilot notice/data-boundary automated test and pass it in CI.
- [ ] Keep this checklist synchronized with actual evidence; do not mark a gate complete based on a report alone.

### Gate 2 — Live Firebase configuration and security (not yet verified)
- [ ] Confirm the Firebase project ID and named Firestore database match the intended SubProof project.
- [ ] Confirm Email/Password sign-in and email verification settings in Firebase Authentication.
- [ ] Compare the live Firestore rules with this repository's `firestore.rules`; emulator success does not prove live rules are deployed.
- [ ] Confirm the live database is the intended database and indexes are deployed.
- [ ] Test two separate accounts and verify cross-tenant and unassigned-project access is denied.
- [ ] Verify account recovery, sign-out, expired sessions and permission-denied messaging.
- [ ] Do not deploy rules or change live Firebase settings without explicit operator authorization.

### Gate 3 — Real-browser workflow (not yet manually verified)
- [ ] Test Local Demo Mode from a clean browser profile: create workspace, project and subcontractor; select a valid PDF; run analysis; review findings; create a manual review task; export a PDF report.
- [ ] Test invalid, renamed, oversized, password-protected and malformed PDF handling.
- [ ] Change contract/project/subcontractor settings after analysis and confirm stale results cannot be saved as current.
- [ ] Confirm the saved report explains the actual user-supplied contract basis and retains the disclaimer.
- [ ] Inspect browser network activity and confirm original PDF bytes and OCR text are not sent to application servers or external processing APIs.
- [ ] Repeat Firebase-mode flows only after Gate 2 has been verified.

### Gate 4 — Customer-facing trust and onboarding (partially complete)
- [x] Add a clear in-app beta/pilot notice describing what is and is not checked.
- [x] Explain that users must verify actual policies and endorsements; the notice and user guide do not imply that a COI proves Additional Insured status or guarantees coverage.
- [x] Publish plain-language data-handling information in the app and [pilot user guide](M9-pilot-user-guide.md), including Firebase metadata storage and browser-local PDF/OCR handling.
- [x] Explain Local Demo Mode data is browser-local and may be lost when browser data is cleared.
- [x] Prepare a short [pilot user guide](M9-pilot-user-guide.md) and [acceptance checklist](M9-pilot-acceptance-checklist.md).
- [ ] Publish a support/contact route and a simple defect-report process before inviting external pilot users.
- [ ] Prepare and verify a synthetic-data demo; do not use real customer personal or policy data during unverified testing.

### Gate 5 — Controlled pilot acceptance (not yet complete)
- [ ] Run a complete acceptance script with synthetic certificates representing text PDFs and scanned PDFs.
- [ ] Record false positives, false negatives, unreadable fields and manual-review cases; do not turn uncertain evidence into verified findings.
- [ ] Have a qualified insurance professional review representative outputs before relying on them with a customer.
- [ ] Confirm the user understands the browser-local document model and the limits of saved metadata/history.
- [ ] Start with a small, explicitly invited pilot only after Gates 2–4 are satisfied.

## What M9 may do now

Allowed at zero cost: code/documentation cleanup, automated tests, synthetic fixtures, local browser QA, usability/accessibility fixes, privacy copy, onboarding materials and a controlled demonstration using synthetic data.

Deferred: public production deployment, Cloudflare account connection, R2/Worker storage, Firebase Blaze services, billing/subscriptions, paid OCR/AI, paid monitoring and legal approval of additional state rules.

## Exit criteria

M9 is not complete until the live Firebase/security gates (if Firebase mode is offered), real-browser workflow, customer-facing trust materials, and controlled pilot acceptance have documented evidence. Passing CI alone is not a production-readiness certificate.
