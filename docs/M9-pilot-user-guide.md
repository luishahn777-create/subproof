# SubProof pilot user guide

## What SubProof does

SubProof is an early-stage assistant for organizing a review of a subcontractor Certificate of Insurance (COI) against requirements entered by the user. It extracts available certificate information, compares it with the supplied requirements, highlights findings and uncertainty, and supports a manual follow-up queue and PDF report export.

It is not legal advice, does not determine actual insurance coverage, and does not guarantee that an insurer will respond to a claim. A COI is not the insurance policy or an endorsement. Review the actual policy, endorsements and contract with qualified insurance or legal professionals.

## Before you begin

- Use only documents you are authorized to review.
- Start with synthetic or redacted sample documents during the pilot.
- Confirm project requirements from the actual written contract; do not treat illustrative examples as binding requirements.
- The legal research catalog covers 18 researched states and remains research-only. The state selector is project metadata; it does not activate state-specific legal decisions.
- Do not enter policy wording, personal information, or sensitive customer data into manual-review task titles.

## Choose a workspace mode

### Local Demo Mode
- Workspace data is stored in this browser only.
- It is not synchronized to Firebase or another device.
- Clearing browser data may erase the demo workspace and its records.
- Use this mode for demonstrations and synthetic-data testing, not as a secure backup.

### Firebase sign-in mode
- Firebase stores workspace/project records, subcontractor details, minimized analysis summaries, contract-requirement snapshots, report metadata and manual-review task details.
- Original PDF files and OCR text are processed in the browser and are not uploaded to SubProof.
- Private cloud PDF storage is not enabled.
- Cloud history is not a copy of the original PDF and cannot replace your own secure document-management system.

## Basic review workflow

1. Sign in or choose Local Demo Mode.
2. Create or select a workspace, project and subcontractor.
3. Enter the requirements from the governing contract and select the project location for context.
4. Choose an authorized PDF. The application validates the file before enabling analysis.
5. Review every finding, its evidence, confidence and any uncertainty. Do not treat inferred or unreadable values as verified.
6. Review endorsement-related findings against the actual endorsements; a certificate checkbox alone does not establish Additional Insured status.
7. Add a short manual follow-up task for items that need a human check.
8. Export the report and retain it with your normal project records.
9. Re-run the analysis if the selected PDF, project, subcontractor or contract requirements change.

## Understanding the result

- A positive indicator is limited to the information that the parser could read and the user-supplied requirements.
- A review-needed result means a human must inspect the evidence or source documents.
- A non-compliant result means the extracted information did not satisfy the configured comparison; it is not a legal or insurance coverage conclusion.
- OCR-derived or inferred values are not proof.
- Always confirm dates, limits, named insureds and endorsements against the actual policy documents.

## Data handling summary

| Data | Firebase sign-in mode | Local Demo Mode |
|---|---|---|
| Original PDF | Remains in browser; not uploaded | Remains in browser; not uploaded |
| OCR text | Remains in browser; not uploaded | Remains in browser; not uploaded |
| Workspace/project/subcontractor records | Stored in configured Firebase database | Stored in this browser |
| Analysis summary and limited requirement snapshot | Stored in configured Firebase database | Stored in this browser |
| Report metadata | Stored in configured Firebase database | Stored in this browser |
| Manual review task fields | Stored in configured Firebase database | Stored in this browser |

This guide describes the current intended application behavior. It is not a substitute for confirming the live Firebase project's configuration and deployed security rules before using Firebase mode with real customer data.

## Pilot feedback

During the pilot, record the browser, workflow step, synthetic fixture used, expected behavior and observed behavior. Do not attach real customer PDFs, policy text, personal data, passwords, Firebase tokens or other secrets to a defect report. A support/contact route must be published by the product owner before external pilot invitations.
