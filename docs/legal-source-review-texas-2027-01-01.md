# Texas source text review — 2027-01-01

## Status and scope

AI-assisted review of official Texas Legislature statutory text and official Texas Department of Insurance material. This is not a legal opinion or qualified human legal approval. The source registry remains `RESEARCH_ONLY_NOT_ENABLED`; all legal rules remain human-review-only and are not activated in application logic.

Primary texts:
- [Texas Insurance Code Chapter 1811](https://statutes.capitol.texas.gov/Docs/IN/htm/IN.1811.htm)
- [Texas Labor Code Chapter 406](https://statutes.capitol.texas.gov/Docs/LA/htm/LA.406.htm)
- [TDI, Texas Workers' Compensation Act (89th Legislature, 2025)](https://www.tdi.texas.gov/WC/act/documents/act89.pdf)
- [TDI Form DWC081 and instructions](https://tdi.texas.gov/forms/dwc/dwc81.pdf)

## 1. Insurance Code Chapter 1811 — certificate limits

The reviewed provisions were added effective September 1, 2011.

### §§1811.051, .152 and .153 — a certificate does not amend coverage or grant new rights

- §1811.051(a)-(b): an insurer/agent may not issue a certificate that alters, amends or extends policy coverage or terms; a certificate or other document may not convey a contractual right to the certificate holder.
- §1811.152: a certificate is not a policy and does not amend, extend or alter coverage under the referenced policy.
- §1811.153: a certificate may not confer new or additional rights beyond the referenced policy or an executed endorsement.

**Corrected rule:** the COI is informational evidence, not the source of coverage or endorsement rights. Additional Insured, waiver of subrogation, primary/noncontributory and other rights must be evaluated from the applicable policy and complete executed endorsement wording.

### §§1811.052, .101 and .103 — certificate form approval

- §1811.052(a) distinguishes forms filed and approved under §1811.101 from standard forms deemed approved under §1811.103.
- §1811.101 requires filing and approval; it also sets out the informational-purpose wording and a 60-day deemed-approval mechanism, subject to a possible extension.
- §1811.103 provides that standard ACORD, AAIS or ISO certificate forms are deemed approved on the date filed, subject to the Commissioner's power to withdraw approval.

**Corrected rule:** do not state that standard ACORD/AAIS/ISO forms need individual affirmative approval before use; the statute provides deemed approval when filed. Do not infer that an unfiled altered form is approved.

### §1811.151 — what the certificate can confirm

A properly executed and issued approved certificate constitutes confirmation that the referenced policy has been issued or coverage has been bound. It does not convert the certificate into the policy or add coverage.

**Corrected rule:** a properly issued COI can evidence policy issuance/binding, but cannot independently establish the full policy terms, continuing coverage, an endorsement's scope or a certificate holder's additional rights.

### §1811.154 — references to other contracts

A COI may not contain a reference to a legal or insurance requirement in another contract, including a construction or services contract.

**Product implication:** SubProof may compare certificate facts against a separately supplied contract requirement, but must not treat a statement printed on the COI that purports to import the construction contract as proof of the contract requirement or policy coverage.

### §1811.155 — notice rights

A person may have a legal right to cancellation, nonrenewal or material-change notice only if (1) named within the policy or an endorsement and (2) the policy/endorsement or Texas law requires notice. A COI cannot alter notice terms.

**Corrected rule:** do not treat a certificate-holder entry or COI cancellation wording as independently creating a notice right. Inspect the policy/endorsement and applicable law.

## 2. Labor Code Chapter 406 — distinct legal pathways

The TDI 2025 compilation states that it reflects changes through the 89th Legislature, 2025, while noting that enacted bills control if there is a discrepancy. Different provisions have different amendment histories; no single effective date is assigned to the whole chapter.

### §406.002 — private employer baseline

Except for public employers and as otherwise provided by law, a private employer may elect to obtain workers' compensation insurance. This is not a universal Texas mandate for every private employer or every private construction subcontractor.

### §406.096 — public building/construction projects

- §406.096(a): a governmental entity entering a building/construction contract must require the contractor to certify in writing that it provides WC coverage for each employee employed on the public project.
- §406.096(b): each subcontractor on the public project provides a certificate relating to coverage of its employees to the GC; the GC provides that certificate to the governmental entity.
- §406.096(c): coverage may be provided through a group plan or another method satisfactory to the governmental entity.
- §406.096(e) defines covered building/construction activities and governmental entity.

**Corrected rule:** public-project certification is a distinct statutory pathway. Capture the public-project trigger, written certificate, subcontractor-to-GC-to-government chain and any accepted alternative coverage method. Do not automatically apply §406.096 to private projects.

### §406.123(a), (f)-(h) — elected GC coverage agreement

- §406.123(a): GC and subcontractor may enter a written agreement under which the GC provides WC coverage to the subcontractor and its employees.
- §406.123(f): GC files a copy with its WC carrier no later than the 10th day after contract execution; a certified self-insurer files with the Division.
- §406.123(g): failure to file as required is an administrative violation.
- §406.123(h): narrow rule for an employee-free independent contractor performing work/services for an oil or gas well operator; absent an agreement under §406.123, the contractor is not entitled to coverage under the GC's WC policy.

TDI Form DWC081 says the agreement takes effect on the date both parties sign or the stated start date, whichever is later, and directs the GC to file a legible, complete copy within 10 days after signing. TDI says only a certified self-insured GC sends a copy to DWC; otherwise it is filed with the WC carrier.

**Corrected rule:** §406.123 is an elective written arrangement, not a blanket mandate that every GC cover every subcontractor. Verify the signed agreement, its effective date, scope/job sites, filing recipient and evidence of timely filing. Do not generalize subsection (h) beyond employee-free independent contractors working for oil or gas well operators.

### §406.008 — cancellation/nonrenewal notice is not automatically notice to a COI holder

When an insurer cancels a WC policy or does not renew by its anniversary date, it must notify DWC and the employer:
- generally not later than the 30th day before effective cancellation/nonrenewal;
- not later than the 10th day before in enumerated cases, including fraud, payroll misrepresentation, nonpayment and specified employer-caused hazard increases.

Failure to give the required notice extends the policy until notice is provided to the employer and DWC.

**Corrected rule:** the 30/10-day deadlines in §406.008 are insurer-to-DWC/employer notice duties. They do not automatically create a separate certificate-holder notice right. Analyze certificate-holder notice separately under Insurance Code §1811.155 and the policy/endorsement.

## Evidence SubProof should inspect

1. **COI:** issuer, named insured, policy number, dates and stated limits as reported facts only.
2. **Policy/endorsements:** declarations, WC policy evidence, complete executed endorsements and applicable entity/operations wording.
3. **Public Texas project:** public contract/project identifier, written subcontractor coverage certificate, evidence of coverage method, and evidence of the required forwarding chain where available.
4. **§406.123 election:** fully executed written agreement, coverage start/end dates, covered job sites, filing acknowledgement from carrier or DWC as applicable.
5. **Cancellation notice:** actual policy/endorsement naming the person and the applicable legal/policy notice requirement; do not infer a certificate-holder right from §406.008.

## Automation boundary

Safe automation: detect the presence of a written certificate/agreement, extract dates and named entities, flag missing evidence and calculate a possible 10-day filing deadline for human confirmation.

Human review required: whether a project is public construction under §406.096; whether an independent contractor qualifies; whether §406.123 applies; whether coverage is legally effective; whether a specific endorsement grants a right; whether notice is owed to a particular person. A COI alone must not trigger a final legal compliance verdict.

## Review references and dates

- Insurance Code Chapter 1811: sections reviewed §§1811.051-.052, .101, .103, .151-.155; added effective 2011-09-01.
- Labor Code Chapter 406: §§406.002(a), .008(a)-(c), .096(a)-(e), .123(a)-(h); checked against TDI's 89th Legislature (2025) compilation. Because the provisions have different amendment histories, the registry intentionally leaves a single chapter-wide effective date null.
- DWC081: Form DWC081 Rev. 10/21; instructions reviewed.
- Next registry review target: 2027-04-01. This is a review scheduling date, not a legal effective date.
