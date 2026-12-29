# Antigravity handoff — SubProof Phase 1

You are receiving a source bundle assembled from 23 user-supplied files. Treat this as a source handoff, not a verified build.

## Non-negotiable truth about execution
- No tests have been run as part of this handoff.
- No real PDF fixture bytes are included; `tests/pdfs/` contains only `.gitkeep`.
- There is no Git repository, commit, CI run, or deployment established by this bundle.
- Do not claim that anything passed, works, is production-ready, or was deployed until you actually execute the relevant checks and provide logs/evidence.
- Do not weaken, delete, skip, or rewrite expected test outcomes merely to make the suite green. If an expectation is wrong, explain the evidence and propose a separately reviewed correction.

## Required first steps
1. Inspect the complete source tree and report missing files, import errors, dependency/version conflicts, and security issues before changing code.
2. Run the synthetic unit suite exactly as written: `node tests/unit.mjs`. Report the actual exit code and every failing fixture.
3. Install dependencies and attempt Tier B only after recording whether the three source PDFs were successfully downloaded. A skipped Tier B is not a pass.
4. Run Tier C in a real browser and explain precisely what it tests. It generates synthetic PDFs; it is not a test against real insurance certificates.
5. Fix defects without changing expected outcomes simply to get green. Add regression tests for each fix.
6. Re-run all affected tests and provide command output, environment/version details, and a concise pass/fail/skip table.

## High-risk product limitations requiring review
- The current `compare.js` can label Additional Insured as `verified` from a fuzzy name match plus a matching policy number. This is not sufficient to establish coverage. Change this to `needs_review` unless the actual endorsement wording and applicability are independently validated.
- ACORD 25 is evidence of reported insurance information, not the insurance policy and not proof that coverage is legally in force. Preserve a clear disclaimer and conservative results.
- Requirements in `requirements.js` are hard-coded sample thresholds, not legal requirements. State selection is currently not used to determine requirements. Do not market these values as state-specific law or universal industry rules.
- The parser uses heuristic text extraction and regexes. Test multi-column layouts, line wraps, missing fields, multiple policies, dates, and false positives.
- Review unsafe object-key validation in `requirements.js` (`in` operator), missing-field handling in `compare.js`, date parsing, and path traversal protection in `scripts/serve.mjs`.
- Review PDF.js version alignment: browser CDN currently references 3.11.174 while package dependency is 4.6.82.
- Review CI reliability: PDF download commands currently tolerate failures (`|| true`), and piped test commands may hide test exit codes without `pipefail`. A missing real-PDF fixture must not silently count as successful verification.

## Product scope actually present
Static browser-only Phase 1 prototype: job input, text-based PDF extraction through CDN PDF.js, heuristic extraction/comparison, HTML findings report, synthetic fixtures, optional real-PDF parser tier, and synthetic browser PDF tier.

Not implemented: OCR, accounts/authentication, database, billing, subscriptions, dashboard, server-side processing, PDF report export, customer support automation, or production deployment.

Do not expose sensitive certificate content to third parties. Keep processing local unless the user explicitly authorizes a different data flow.
