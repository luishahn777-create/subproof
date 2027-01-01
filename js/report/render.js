  const counts = GROUPS.map(([status]) => [status, findings.filter(f => f.status === status).length]);
  const countMap = Object.fromEntries(counts);
  const summaryBar = `<div class="summary-counts" aria-label="Findings summary">` +
    `<span><b>${countMap.verified || 0}</b> verified</span>` +
    `<span><b>${countMap.gap || 0}</b> gaps</span>` +
    `<span><b>${countMap.expired || 0}</b> expired</span>` +
    `<span><b>${countMap.missing || 0}</b> missing</span>` +
    `<span><b>${countMap.needs_review || 0}</b> review</span>` +
  `</div>`;
const VC = { verified:'verified', needs_review:'review', not_compliant:'non', non_compliant:'non',
  not_a_certificate:'na', unreadable:'na', invalid_requirements:'na' };
const VL = { verified:'VERIFIED', needs_review:'NEEDS HUMAN REVIEW', not_compliant:'NOT COMPLIANT', non_compliant:'NOT COMPLIANT',
  not_a_certificate:'NOT A CERTIFICATE', unreadable:'UNREADABLE', invalid_requirements:'INVALID REQUIREMENTS' };
const GROUPS = [
  ['verified','Verified on the certificate','ok'],
  ['gap','Gaps','bad'],
  ['expired','Expired','bad'],
  ['missing','Missing information','miss'],
  ['needs_review','Requires human review','rev']
];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

export function buildReviewChecklistText(result, meta = {}) {
  const verdictLabel = VL[result?.verdict] || String(result?.verdict || 'UNKNOWN').toUpperCase();
  const req = result?.requirements || {};
  const lines = [
    'SubProof Certificate Review Checklist',
    `Verdict: ${verdictLabel}`,
    `File: ${meta.filename || 'Unnamed PDF'}`,
    req.basis === 'user_supplied_contract'
      ? `Requirements: User-entered contract terms (${req.source || 'source not specified'}; effective ${req.effectiveDate || 'not stated'})`
      : `Requirements: Preliminary illustrative examples only (state: ${req.jurisdiction || meta.job?.state || 'not specified'})`
  ];
  if (meta.ocrUsed) {
    lines.push('OCR note: Local OCR was used; verify all OCR-derived items against the original scanned document.');
  }
  const findings = Array.isArray(result?.findings) ? result.findings : [];
  const actionItems = findings.filter(f => ['gap', 'expired', 'missing', 'needs_review'].includes(f?.status));
  lines.push('');
  if (!actionItems.length) {
    lines.push('Action items: None flagged by automated screening. Confirm operative wording and endorsements manually if required.');
  } else {
    lines.push(`Action items requiring follow-up (${actionItems.length}):`);
    for (const f of actionItems) {
      const status = String(f.status || 'needs_review').replace(/_/g, ' ').toUpperCase();
      const detail = f.detail ? ` — ${f.detail}` : '';
      lines.push(`- [ ] [${status}] ${f.label || 'Item'}${detail}`);
    }
  }
  lines.push('');
  lines.push('Note: Screening aid only — not legal advice or independent verification of policy wording.');
  return lines.join('\n');
}

export function render(result) {
  const vc = VC[result?.verdict] || 'na';
  const vl = VL[result?.verdict] || String(result?.verdict || 'UNKNOWN').toUpperCase();
  const findings = Array.isArray(result?.findings) ? result.findings : [];
  const head = `<div class="verdict v-${vc}">Verdict: ${esc(vl)}</div>`;
  const requirementMeta = result?.requirements || {};
  const basisNotice = requirementMeta.basis === 'user_supplied_contract'
    ? `<div class="disc"><b>User-entered contract requirements — human verification required.</b> Source entered: ${esc(requirementMeta.source || 'not specified')}. Effective date: ${esc(requirementMeta.effectiveDate || 'not stated')}. Values and checked endorsements were entered by the user and were not independently checked against the complete contract, amendments, current law, or insurer policy. Confirm the source wording and all schedules before relying on this screening.</div>`
    : `<div class="disc"><b>Preliminary example only — not a compliance determination.</b> The selected state (${esc(requirementMeta.jurisdiction || 'not specified')}) does not load state-specific rules. These illustrative thresholds are not verified against the project contract, current law, or insurer requirements. Treat every result as a screening aid and obtain human review.</div>`;
  if (['not_a_certificate','unreadable','invalid_requirements'].includes(result?.verdict)) {
    const g = result.guard
      ? `<pre>anchor=${Boolean(result.guard.m?.heading || result.guard.m?.acord)} structural=${esc(result.guard.structural)}\nreasons: ${esc((result.guard.reasons || []).join(' | ') || 'none')}</pre>`
      : '';
    return head + basisNotice + g + findings.map(f =>
      `<div class="f bad">${esc(f.label)}<em>${esc(f.detail)}</em></div>`).join('');
  }
  const body = GROUPS.map(([status, title, cls]) => {
    const rows = findings.filter(f => f.status === status);
    if (!rows.length) return '';
    return `<div class="sec">${title} (${rows.length})</div>` + rows.map(f =>
      `<div class="f ${cls}">${esc(f.label)}${f.basis && f.basis !== 'certificate' ? `<span class="tag">${esc(f.basis)}</span>` : ''}` +
      `${f.provenance && f.provenance !== 'extracted' ? `<span class="tag">${esc(f.provenance)}</span>` : ''}` +
      `${f.provenance && f.provenance !== 'extracted' && f.confidence ? `<span class="tag">${esc(f.confidence)}</span>` : ''}` +
      `<em>${esc(f.detail)}${f.evidence ? ' — "' + esc(f.evidence) + '"' : ''}</em></div>`).join('');
  }).join('');
  const followUpCount = (countMap.gap || 0) + (countMap.expired || 0) + (countMap.missing || 0) + (countMap.needs_review || 0);
  const nextStepNote = followUpCount > 0
    ? `<div class="next-step"><b>Next step for human review:</b> ${followUpCount} item${followUpCount === 1 ? '' : 's'} need attention (gaps, expired dates, missing details, or manual verification). Use <b>Copy review checklist</b> below to follow up with the subcontractor or broker before approving work.</div>`
    : `<div class="next-step"><b>Next step for human review:</b> No gaps or missing items were flagged by this screening. Verify attached endorsement wording directly against the signed contract before relying on the certificate.</div>`;
  return head + basisNotice + summaryBar + body + nextStepNote +
    `<div class="disc"><b>Disclaimer:</b> Only items tagged <b>endorsement</b> come from an attached endorsement page; name and policy matches do not prove operative endorsement wording or active coverage. Everything else rests on certificate text alone. If local browser OCR was used, all OCR-derived fields are marked <b>inferred</b> / <b>needs_review</b> and must be checked against the original scanned document. Requirements shown are user-entered contract terms or preliminary examples, not legal advice.</div>`;
}
