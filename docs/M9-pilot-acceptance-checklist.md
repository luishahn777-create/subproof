# M9 — Pilot acceptance checklist

Use synthetic or redacted fixtures only until live Firebase settings and security rules have been verified. Record the build/commit, browser and date for each test. A CI pass does not replace these manual checks.

## Local Demo Mode

- [ ] Start from a clean browser profile and enter Local Demo Mode.
- [ ] Create a workspace, project and subcontractor.
- [ ] Enter a contract reference, effective date and example limits/endorsement requirements.
- [ ] Analyze a valid text-based sample PDF.
- [ ] Confirm the findings preserve evidence, confidence and uncertainty.
- [ ] Analyze a scanned sample and confirm OCR-derived fields are marked inferred/review-needed.
- [ ] Export a PDF report and check its requirements basis, findings counts and disclaimer.
- [ ] Create and update a manual review task.
- [ ] Change contract/project/subcontractor after analysis; confirm stale output cannot be saved as current.
- [ ] Reload the page; confirm Demo Mode records persist in the same browser profile.
- [ ] Clear the test profile; confirm no claim is made that Demo Mode data is backed up.

## File intake and privacy

- [ ] Test malformed, renamed, password-protected and over-limit PDFs.
- [ ] Confirm invalid files cannot re-enable analysis after cancel/error.
- [ ] Use browser developer tools to inspect network activity during PDF selection, parsing, OCR and report export.
- [ ] Confirm original PDF bytes and OCR text are not sent to application servers or external processing APIs.
- [ ] Confirm no PDF is represented as cloud-stored or backed up.
- [ ] Confirm task titles and saved metadata contain no policy wording or personal information.

## Firebase mode — blocked until live project verification

- [ ] Confirm the intended Firebase project ID and named Firestore database.
- [ ] Confirm Email/Password sign-in and email verification configuration.
- [ ] Compare live Firestore rules with repository `firestore.rules`; do not assume emulator tests deploy them.
- [ ] Confirm indexes are deployed.
- [ ] Test two accounts, workspace membership, project assignment, viewer/editor boundaries and cross-tenant denial.
- [ ] Test password reset, sign-out, session refresh and permission-denied behavior.
- [ ] Confirm no original PDF or OCR text is written to Firestore.
- [ ] Do not use real customer data until all security checks pass.

## Customer-facing readiness

- [ ] Confirm the in-app pilot notice accurately describes local PDF/OCR processing and Firebase metadata storage.
- [ ] Publish privacy/data-handling terms and a support/contact route.
- [ ] Prepare an onboarding session using synthetic documents.
- [ ] Have a qualified insurance professional review representative outputs.
- [ ] Record known limitations and unresolved defects; do not market the product as a legal compliance or coverage determination tool.

## Pilot approval

- [ ] Product owner approves the exact pilot scope and invited users.
- [ ] All Gate 2–4 items in `M9-zero-cost-pilot-readiness.md` have evidence.
- [ ] No paid service, billing activation, Cloudflare connection, R2 bucket or Worker has been enabled without separate explicit approval.
