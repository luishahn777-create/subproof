# SubProof legal source review workflow (research-only)

## Purpose and boundary
This workflow governs research and maintenance of the legal source registry and rule catalog. It is not legal advice, does not determine insurance coverage, and does not activate automated pass/fail decisions. The catalog and registry remain `RESEARCH_ONLY_NOT_ENABLED`.

## Source review states
1. **DISCOVERED** — a candidate URL or document has been identified. No factual reliance is permitted.
2. **LINK_CHECKED** — URL resolves over HTTPS and publisher/issuing authority is identified. This is link validation only.
3. **TEXT_REVIEWED** — reviewer has read the operative text, checked definitions, exceptions, amendments and effective dates, and recorded pinpoint citations.
4. **LEGAL_REVIEWED** — a qualified human reviewer has checked the interpretation, jurisdiction, applicability and interactions with other law/contract terms.
5. **APPROVED_FOR_CATALOG** — an authorized product/legal owner has approved a narrowly worded catalog statement and evidence requirements. This still does not activate an engine rule.
6. **RETIRED** — source has been superseded, repealed, moved, or is no longer reliable; preserve the history and replacement link.

The current registry uses **LINKED_NOT_FULL_TEXT_VALIDATED** as a deliberately conservative holding state. It is not equivalent to TEXT_REVIEWED or LEGAL_REVIEWED.

## Required source record
For each source record maintain: stable ID; issuing authority; jurisdiction; instrument/form title; canonical official URL; source type; linked rule IDs; last link-check date; last text-review date; effective/amendment date; pinpoint section/page; reviewer; review state; next review date; superseding source; and concise interpretation notes.

## Review procedure
- Prefer enacted statutes, codified regulations, official agency forms and official agency guidance. Treat guidance as guidance, not as a substitute for controlling law.
- Read the current full text, not search snippets. Check amendments, effective dates, definitions, exceptions, cross-references and whether the rule applies to the actual project and contract.
- Record exact section/subsection and a short paraphrase. Quotes must be short and traceable to the source.
- Separate LAW, REGULATION, GOVERNMENT CONTRACT CLAUSE, PRIVATE CONTRACT, POLICY/ENDORSEMENT and INDUSTRY PRACTICE.
- A state rule must specify jurisdiction, trigger, affected party, evidence issuer, required evidence, timing, duration, exceptions and unresolved cases.
- If the source is inaccessible, ambiguous, proprietary, or not directly supportive, mark UNVERIFIED/INCOMPLETE/POLICY_DEPENDENT/CONTRACT_DEPENDENT and do not infer.
- Have a second qualified human reviewer approve legal interpretation before a catalog entry can move to APPROVED_FOR_CATALOG.
- A product owner must separately approve any future engine implementation. Legal review alone never deploys or activates a rule.

## Change control and audit trail
- Never overwrite a legal rule's history. Add a new version with effective-from/effective-to dates and retain the prior version.
- Every change must identify author, reviewer, approval date, source revision, exact changed fields and reason.
- Re-run schema and safety tests on every change.
- A source update triggers impact review for all linked rule IDs; it does not automatically change product decisions.
- Re-check sources at least every 90 days and immediately after a known legislative/regulatory alert. Shorter periods may be assigned to fast-changing guidance.
- If a source changes or a review expires, flag linked rules for human review; do not silently keep an old result as current.

## Privacy and evidence handling
- Do not store original customer PDFs, OCR text, policy documents, or personal data in this registry, catalog, source snapshots, or CI logs.
- Store only minimized finding metadata and source metadata required for traceability.
- Customer policy/endorsement evidence remains subject to the separate secure-storage architecture and authorization gates.

## Current exclusions
- ISO proprietary endorsement wording is not verified by public source links in this registry.
- Texas anti-indemnity application is contract/project-specific and remains unresolved.
- No registry entry authorizes an automated coverage, compliance, or legal conclusion.


## Operational review queue (current registry)
The registry distinguishes a registry-maintenance date from legal review dates. A source record with null `last_link_check_date`, `last_text_review_date`, `effective_date`, `pinpoint_citation`, `reviewer` and `next_review_due` is intentionally pending; do not fill these fields from a URL title, search snippet, or assumption.

When a review is actually performed:
- Add a dated `review_events` entry with event type, reviewer and concise note.
- Set `last_link_check_date` only after opening the exact URL and confirming the issuing authority.
- Set `last_text_review_date`, `effective_date` and `pinpoint_citation` only after reading the operative official text and checking amendments.
- Set `reviewer` and `next_review_due` only when a named reviewer and a justified due date exist.
- Keep the state at `LINKED_NOT_FULL_TEXT_VALIDATED` until the full-text and legal review gates are met. Do not mark the source legally approved merely because the link opens.
