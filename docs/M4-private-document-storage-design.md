# M4.2 — Private Document Storage: Security Architecture

**Status:** M4.2 local readiness implemented (policy, adapter contract, disabled fail-closed adapter, local SHA-256 helper, explicit default-deny Firestore rule blocks, and tests). **No storage provider, bucket, Worker, upload API, or production setting has been enabled.** Original PDFs remain strictly browser-local.

## 1. Current boundary

SubProof currently processes the original PDF and OCR text in the browser. Firestore stores minimized analysis summaries and report metadata; it is not a document store. The Express server is currently a static/app-asset server, not an authenticated document API. The browser's M4.1 checks improve intake quality but are not a security boundary against a malicious client.

**Until every control below exists and passes integration tests, PDFs must remain local to the browser.** Do not add a client-side Firebase Storage upload or expose a public bucket as a shortcut.

## 2. Security goals and invariants

1. **Private by default:** no public bucket, public object URL, directory listing, or unauthenticated download.
2. **Server-authorized tenant access:** every document operation validates a Firebase ID token server-side, requires a verified email, and checks current active membership in the requested tenant using trusted server-side Firestore access. Never trust a tenant ID, role, owner flag, or object key supplied by the browser.
3. **Project association:** upload and download authorization must verify that the referenced project and subcontractor belong to the same tenant. A tenant ID alone is not sufficient when a project/subcontractor ID is supplied.
4. **Least privilege:** owner and assigned member may upload; active assigned member may delete only documents they created by default (`allowAssignedMemberDeleteAny: false`), while active workspace owner may delete any document in the tenant; active assigned viewer may read only `available` documents if the product's document visibility policy is retained. Never grant write access to viewers. Legacy projects lacking `assignedUserIds` remain owner-only.
5. **Opaque object keys:** generate random immutable object IDs on the server. Never use a user filename or user-provided path as an object key.
6. **Server-side file validation:** enforce the existing 15 MiB application limit (or a separately reviewed limit), PDF signature, allowed content type, and exact upload size on the server after upload. Browser validation is only a usability layer.
7. **No document contents in Firestore/logs:** do not store PDF bytes, base64, OCR text, extracted text, parsed findings, or signed URLs in Firestore. Do not log tokens, document bytes, OCR text, or raw request bodies.
8. **Short-lived access:** issue narrowly scoped upload/download capabilities only after authorization; use a short expiry (target no more than 5 minutes for upload and 1 minute for download, subject to provider support). Never persist signed URLs.
9. **No overwrite/replay:** each upload intent has a unique object key, expiry, expected size and content type, and one-time state transition. Reject a second finalize or replacement of an existing object.
10. **Auditable lifecycle:** record minimal events (actor UID, tenant/project/document IDs, action, timestamp, outcome) without file contents, tokens, or unnecessary personal data. Deletion must remove the object and metadata consistently.
11. **Retention is explicit:** do not invent an automatic retention period. Define it with the product owner before enabling storage; support user-authorized deletion and a documented backup/deletion window.
12. **No unsupported security claims:** provider-managed encryption at rest and TLS in transit are not the same as end-to-end/client-side encryption. Do not claim end-to-end encryption unless separately designed and tested.

## 3. Proposed provider-neutral architecture

The browser continues to parse PDFs and run OCR locally. A small authenticated API is the only component allowed to create upload/download capabilities and mutate document metadata. The API verifies Firebase ID tokens with the Firebase Admin SDK and reads membership/project state from Firestore. A private object store holds the original PDF. Firestore stores only an allowlisted document record and lifecycle state.

The storage provider is deliberately **not selected** in this document. Before selection, compare current free-tier quotas, egress/operation charges, account eligibility, region/data-residency needs, abuse controls, and whether the chosen hosting plan can run the authenticated API without a paid upgrade. Do not enable billing or connect a provider as part of this design step.

### Upload lifecycle

1. Browser requests an upload intent with project ID, subcontractor ID, display filename, size, and content type.
2. API verifies Firebase token, verified email, active tenant membership, owner/member role, project/subcontractor association, file size/type, and request rate limits.
3. API creates a random document ID and one-time intent in a pending state. It generates an opaque object key under a tenant-scoped prefix and returns a short-lived, single-object upload capability. The filename is metadata only.
4. Browser uploads bytes directly to the private object store using that capability. The object is not yet available for download or analysis.
5. Browser calls finalize. API verifies the intent is unexpired and unused, checks actual object size and content type, reads enough bytes to verify the PDF signature, and computes or validates a checksum. Failed objects are deleted or remain inaccessible in quarantine for cleanup.
6. API atomically marks the intent consumed and creates the minimized Firestore document record. Repeated finalization is rejected or returns the same idempotent result without creating another record.
7. PDF parsing and OCR still happen in the browser after an authorized download; the storage service does not extract or persist OCR text.

### Download lifecycle

1. Browser asks the API for a document download.
2. API verifies token, verified email, active membership, document ownership/tenant/project/subcontractor relationships, and read permission.
3. API returns a short-lived, read-only capability for exactly one private object, or streams the file through the API if the selected provider cannot enforce the required constraints.
4. No permanent URL is stored or exposed. A revoked/inactive member cannot obtain a new capability. Existing capability lifetime is minimized.

### Delete lifecycle

1. API checks owner/member permission and verifies tenant/project/document association.
2. API marks the record as deleting so new downloads are denied, deletes the private object, then removes or tombstones metadata and records a minimal audit event.
3. Deletion is retryable and idempotent. Define how backups and provider versioning affect final erasure before launch.

## 4. Minimal Firestore document metadata (proposal)

A future `documents/{documentId}` record may contain only:

- `tenantId`, `projectId`, `subId`, `createdBy`
- `objectKey` (opaque provider key, never a public URL)
- `filename` (sanitized display-only metadata)
- `contentType` (must be `application/pdf`), `sizeBytes`, `sha256`
- `status` (`pending`, `available`, `deleting`, `rejected`)
- `deletedAt`, `deletedBy` (nullable deletion metadata)

The server must construct this allowlisted payload. Browser clients must not be allowed to create or update document records directly. `firestore.rules` explicitly locks down `/documents/{documentId}`, `/documentUploadIntents/{intentId}`, and `/documentAuditEvents/{eventId}` with `allow read, write: if false;` (in addition to the global catch-all) until server-side authorization and emulator tests are added. Never put signed URLs, PDF/OCR contents, extracted text, or arbitrary client fields in the record.

## 5. API contract (proposal, not implemented)

- `POST /api/documents/upload-intents` — create a short-lived upload intent.
- `POST /api/documents/:documentId/finalize` — validate uploaded object and commit metadata.
- `GET /api/documents/:documentId/download` — authorize and issue a short-lived download capability.
- `DELETE /api/documents/:documentId` — authorize and perform idempotent deletion.

All endpoints require a Firebase ID token in the Authorization bearer header. The API must reject missing/invalid/expired tokens, unverified email, inactive membership, cross-tenant references, role violations, oversized bodies, invalid content, expired/reused intents, and unknown document IDs. Apply rate limits and strict CORS allowlisting for the actual production origin.

## 6. Required test gates before any production upload

- Unit tests for filename normalization, limits, MIME/signature checks, opaque object keys, intent expiry/replay, checksums, and lifecycle transitions.
- Emulator/API integration tests for verified/unverified users, owner/member/viewer roles, inactive membership, cross-tenant access, cross-project/subcontractor references, unauthorized delete, and token expiry.
- Storage adapter tests for private ACL, exact-object signed URLs, short expiry, overwrite prevention, failed-upload cleanup, deletion retry, and no public listing.
- Adversarial tests proving PDFs/OCR text/tokens/signed URLs never enter Firestore or logs.
- Static build and existing full CI suite remain green.
- A separate, explicitly approved staging test with synthetic PDFs before any production configuration or customer document is used.

## 7. Decisions still required

1. Select the storage/API hosting combination only after a current cost and free-tier review; do not assume Firebase Storage or R2 is free for this account.
2. Confirm the production app origin and CORS allowlist.
3. Define document visibility across tenant roles and whether project-level restrictions are required.
4. Define retention, backup, and deletion policy.
5. Decide whether malware scanning is required and how it can be provided without making unsupported claims.
6. Verify Firebase project/database identifiers and deployed Firestore rules before adding any production integration.

## 8. Completed locally in M4.2 readiness

- `js/storage/document-policy.js` — pure, zero-network policy constants, CSPRNG opaque object key generator/validator, canonical upload-intent & finalize validators, fail-closed RBAC/tenant/project/subcontractor/email-verification authorization matrix, finite state machines for document & intent lifecycles, strict allowlist builders (metadata, intents, minimal audit events), explicit retention default (`policyDefined: false`), safe error sanitizer, and readiness gate evaluator.
- `js/storage/document-store.js` — provider-neutral adapter contract (`assertValidStorageAdapter`), provider config guard (`validateStorageProviderConfig` blocking public buckets, `r2.dev` URLs, leaked secret keys, wildcard CORS, oversized TTLs, and unapproved activation), and the active fail-closed `createDisabledStorageAdapter()` default (`StorageNotConfiguredError`, HTTP 503 — zero fake uploads).
- `js/io/file-security.js` — added local Web Crypto `computeFileSha256(file)` helper without changing existing local PDF validation behavior.
- `firestore.rules` — explicit `allow read, write: if false;` match blocks for `/documents/{documentId}`, `/documentUploadIntents/{intentId}`, and `/documentAuditEvents/{eventId}` (source only; not deployed).
- `tests/storage-readiness.mjs` (`npm run test:storage-readiness`) — adversarial unit and repo-invariant suite covering disabled fail-closed behavior, config guards, opaque keys, intent/finalize validation, RBAC/cross-tenant isolation, lifecycle transitions, minimization, error sanitization, SHA-256, and build manifests.
- Packaging fix — added missing `js/io/file-security.js` (imported by `js/ui/app.js`) plus `js/storage/*.js` to `package.json` `build`, `scripts/build-static.mjs`, `scripts/make-zip.mjs`, `tests/static-build.mjs`, and `tests/packaging.mjs`.

## 9. Exact steps required for future provider activation

1. Confirm the account billing/subscription gate for the chosen provider (recommended target: Cloudflare R2 Standard + Worker R2 binding — see `docs/M4-storage-provider-decision.md`).
2. Decide and sign off on retention, legal-hold, backup-erasure window, document visibility, malware scanning policy, and production CORS origin allowlist.
3. Provision a dedicated **non-production** private bucket (public access disabled, no `r2.dev` domain, no public listing) and Worker API with strict secret isolation.
4. Implement the server-side adapter conforming to `assertValidStorageAdapter()` with Firebase ID token verification (signature, issuer, audience, expiry, `email_verified`), live Firestore membership/project checks, rate limiting, and atomic finalize/delete state transitions.
5. Pass staging integration tests using synthetic PDFs only (cross-tenant denial, replay/expiry, spoofed signature/size/MIME, inactive/unverified/viewer denials, deletion retry, log/Firestore minimization) and benchmark Worker CPU budget.
6. Only after explicit owner approval, promote to production and update `evaluateStorageReadiness()` flags.

## 10. Explicitly out of scope for this stage

- No Firebase Storage import, Cloudflare R2 bucket, Worker, API route, service account, secret, billing upgrade, Firebase rules deployment, Cloudflare connection, or customer upload.
- No fake upload UI or simulated cloud storage claiming to store PDFs remotely.
- No changes to legal research or state requirement rules (18 researched states remain untouched).
- No claim that private cloud storage is active in production.

