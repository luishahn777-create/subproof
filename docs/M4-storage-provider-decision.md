# M4.3 — Storage Provider Evaluation and Decision

**Decision status:** Conditional recommendation; no provider has been connected and no account subscription, bucket, Worker, billing profile, or payment method has been created or changed.

**Evaluation date:** 2026-12-30. Re-check provider terms and quotas before provisioning because pricing and plan limits can change.

## Executive decision

**Preferred technical target: Cloudflare R2 Standard + a Cloudflare Worker API, conditional on the account being able to complete R2 subscription checkout without an unacceptable payment or billing commitment.**

This is the best fit for SubProof's intended architecture because the application already targets Cloudflare Pages, R2 has a comparatively useful no-cost monthly allowance and free internet egress, and a Worker can enforce authorization while keeping the bucket private. It is not accurate to call this an unconditional zero-cost or no-billing solution: R2 requires an account subscription checkout, usage is metered, and usage above the free allowance can be billed.

**Do not enable R2 or upgrade any plan until the account owner has reviewed the checkout and confirmed the billing/payment requirements.** If the account cannot complete that step without a payment method or financial exposure the user cannot accept, keep documents browser-local and defer cloud storage rather than weakening security.

## Provider comparison

| Option | Current published free allowance / constraints | Assessment |
|---|---|---|
| Cloudflare R2 Standard | 10 GB-month storage, 1 million Class A operations/month, 10 million Class B operations/month, free egress. Overage rates and billing units apply. R2 requires an account subscription and checkout flow. | Preferred technically, but conditional on billing eligibility and acceptance. |
| Firebase Storage | Cloud Storage for Firebase requires Firebase Blaze. On Spark, storage bucket access is unavailable and requests fail with 402/403. | Rejected for this project while the user requires no paid-plan upgrade. |
| Supabase Storage | Free plan lists 1 GB file storage and 5 GB egress (plus 5 GB cached egress); free projects pause after one week of inactivity. | Possible fallback for a prototype, but less suitable for this project and introduces another provider alongside Firebase and planned Cloudflare hosting. |
| Backblaze B2 (S3-compatible) | Low-cost object storage with S3-compatible API; requires account/billing setup for production scale and a separate authenticated API proxy to avoid exposing credentials or public buckets. Re-check current free-tier and egress caps before provisioning. | Viable low-cost alternative, but adds an extra vendor outside Cloudflare/Firebase and requires S3 signing credentials instead of a native Worker binding. |
| AWS S3 | Mature private-bucket ecosystem (SSE, IAM, Object Lock, lifecycle rules); paid metered storage, requests, and internet egress after any account-specific free tier. Re-check current AWS pricing before provisioning. | Strong enterprise compliance option later, but higher operational complexity and egress cost than R2 for an early-stage low-cost SaaS. |
| Google Cloud Storage (GCS) | Tight GCP/Firebase IAM alignment and regional controls; requires GCP billing account (Blaze-level exposure) and metered storage/egress/operations. Re-check current GCS pricing before provisioning. | Reasonable later enterprise option if consolidating on GCP, but rejected while no-billing / low-cost constraints apply. |


### Official sources checked

- Cloudflare R2 pricing: https://developers.cloudflare.com/r2/pricing/
- Cloudflare R2 onboarding / subscription checkout: https://developers.cloudflare.com/r2/get-started/
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Firebase Storage billing requirement: https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024
- Supabase pricing: https://supabase.com/pricing

## Proposed deployment shape

1. **Cloudflare Pages** serves the static browser application, as already documented in `DEPLOY.md`.
2. **Cloudflare Worker** provides authenticated document endpoints and is bound to one private R2 bucket.
3. **Firebase Authentication** remains the identity provider. The Worker validates Firebase ID tokens (signature, issuer, audience, expiry and verified-email claim) and checks current active tenant membership and project/subcontractor relationships before every operation.
4. **Firestore** stores only minimal document metadata and lifecycle state. It never stores PDF bytes, OCR text, signed URLs, or extracted text.
5. **R2 bucket remains private**. Do not enable public access or custom-domain public delivery.

### Preferred access pattern

For the first implementation, prefer the Worker R2 binding and authenticated streaming endpoints over browser-visible permanent credentials or a public bucket. The Worker should authorize each upload/download/delete and stream the object to/from R2. This avoids distributing R2 API secrets to browsers and avoids depending on a long-lived public URL.

R2 presigned URLs are technically available, but Cloudflare documents that the Worker R2 binding cannot generate them directly; generating them requires S3 credentials and a signing implementation. Presigned URLs are bearer tokens and remain usable by anyone holding them until expiry. Do not introduce this extra credential surface unless measured upload/download constraints make direct streaming unsuitable.

## Free-tier feasibility and limits

- Workers Free currently includes 100,000 requests/day and 10 ms CPU time per request. A request body can be up to 100 MB on Cloudflare Free zones, which is above the app's current 15 MiB file limit.
- The 10 ms CPU allowance is a meaningful constraint. Firebase JWT verification, Firestore authorization lookups, file-signature checks and audit handling must be benchmarked in a deployed non-customer staging environment. Do not assume the free CPU budget is sufficient merely because the quota is advertised.
- R2's 10 GB-month free allowance is shared monthly storage, not a lifetime allowance. The current app's 15 MiB per-file maximum is a separate application limit. Exceeding included R2 storage or operation quotas may incur charges.
- Static Pages asset requests are free; Pages Functions are counted against Workers request quotas. This design uses a Worker API, so its invocations must be monitored against the Workers Free quota.

## Required account gate

Cloudflare's R2 onboarding documentation says an R2 subscription must be added through an account checkout flow. Cloudflare's billing documentation also says a primary payment method is required to purchase Cloudflare products/services. The exact checkout behavior for this account has not been tested.

Before provisioning, the account owner must confirm:
- R2 subscription checkout is available for the account.
- Whether Cloudflare asks for a payment method or other billing information.
- The user accepts the possibility of metered charges if free allowances are exceeded, or can set effective spending/usage controls where supported.

No payment method, subscription, bucket, or billing setting has been touched by this work.

## Implementation gates

Do not start production storage integration until all are satisfied:

1. User explicitly confirms the R2 subscription / billing gate.
2. A dedicated non-production R2 bucket and Worker can be created without exposing customer documents.
3. Firebase token validation and tenant/project authorization are implemented and tested server-side.
4. Worker Free CPU usage is measured with realistic authorization requests; if it consistently exceeds 10 ms, stop and present the paid-plan requirement rather than silently upgrading.
5. Uploads enforce server-side size, content type and PDF signature checks; random immutable object keys; no overwrite/replay; rate limits; and private bucket access.
6. Download and delete operations re-check active membership and role at request time.
7. Firestore rules deny direct client writes to document metadata; metadata is server-authored and allowlisted.
8. Tests cover cross-tenant access, inactive/unverified users, viewers, expired/replayed intents, oversized/invalid files, deletion retry, and absence of contents/secrets in logs and Firestore.
9. Synthetic-only staging tests pass before any real customer document is used.

## Explicit non-actions

This decision record does not:
- create or connect a Cloudflare account;
- add an R2 subscription or payment method;
- create a bucket, Worker, Pages project, API token, secret or custom domain;
- change Firebase Authentication, Firestore rules, or billing;
- upload any PDF or customer data;
- deploy any production code.

Until the account gate and implementation gates pass, SubProof remains browser-local for original PDFs and OCR.
