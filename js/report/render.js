const VC = { verified:'verified', needs_review:'review', not_compliant:'non',
  not_a_certificate:'na', unreadable:'na', invalid_requirements:'na' };
const VL = { verified:'VERIFIED', needs_review:'NEEDS HUMAN REVIEW', not_compliant:'NOT COMPLIANT',
  not_a_certificate:'NOT A CERTIFICATE', unreadable:'UNREADABLE', invalid_requirements:'INVALID REQUIREMENTS' };
const GROUPS = [
  ['verified','Verified on the certificate','ok'],
  ['gap','Gaps','bad'],
  ['expired','Expired','bad'],
  ['missing','Missing information','miss'],
  ['needs_review','Requires human review','rev']
];
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

export function render(result) {
  const head = `<div class="verdict v-${VC[result.verdict]}">Verdict: ${VL[result.verdict]}</div>`;
  const requirementMeta = result.requirements || {};
  const basisNotice = requirementMeta.basis === 'user_supplied_contract'
    ? `<div class="disc"><b>User-entered contract requirements — human verification required.</b> Source entered: ${esc(requirementMeta.source || 'not specified')}. Effective date: ${esc(requirementMeta.effectiveDate || 'not stated')}. Values and checked endorsements were entered by the user and were not independently checked against the complete contract, amendments, current law, or insurer policy. Confirm the source wording and all schedules before relying on this screening.</div>`
    : `<div class="disc"><b>Preliminary example only — not a compliance determination.</b> The selected state (${esc(requirementMeta.jurisdiction || 'not specified')}) does not load state-specific rules. These illustrative thresholds are not verified against the project contract, current law, or insurer requirements. Treat every result as a screening aid and obtain human review.</div>`;
  if (['not_a_certificate','unreadable','invalid_requirements'].includes(result.verdict)) {
    const g = result.guard
      ? `<pre>anchor=${result.guard.m.heading || result.guard.m.acord} structural=${result.guard.structural}\nreasons: ${esc(result.guard.reasons.join(' | ') || 'none')}</pre>`
      : '';
    return head + basisNotice + g + result.findings.map(f =>
      `<div class="f bad">${esc(f.label)}<em>${esc(f.detail)}</em></div>`).join('');
  }
  const body = GROUPS.map(([status, title, cls]) => {
    const rows = result.findings.filter(f => f.status === status);
    if (!rows.length) return '';
    return `<div class="sec">${title} (${rows.length})</div>` + rows.map(f =>
      `<div class="f ${cls}">${esc(f.label)}${f.basis !== 'certificate' ? `<span class="tag">${esc(f.basis)}</span>` : ''}` +
      `${f.provenance && f.provenance !== 'extracted' ? `<span class="tag">${esc(f.provenance)}</span>` : ''}` +
      `${f.provenance && f.provenance !== 'extracted' && f.confidence ? `<span class="tag">${esc(f.confidence)}</span>` : ''}` +
      `<em>${esc(f.detail)}${f.evidence ? ' — "' + esc(f.evidence) + '"' : ''}</em></div>`).join('');
  }).join('');
  return head + basisNotice + body +
    `<div class="disc"><b>Disclaimer:</b> Only items tagged <b>endorsement</b> come from an attached endorsement page; name and policy matches do not prove operative endorsement wording or active coverage. Everything else rests on certificate text alone. If local browser OCR was used, all OCR-derived fields are marked <b>inferred</b> / <b>needs_review</b> and must be checked against the original scanned document. Requirements shown are user-entered contract terms or preliminary examples, not legal advice.</div>`;
}
