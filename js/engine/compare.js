import * as Guard from './guard.js';
import { isInsuredBoilerplate } from './extract.js';

const days = (d, now) => Math.round((d - now) / 864e5);

export function run(cert, req, opt = {}) {
  const now = opt.now || new Date();
  const f = [], F = cert.fields;
  const requirementInfo = req.metadata || { basis: 'unknown', jurisdiction: null, jurisdictionApplied: false };
  const isOcr = cert.source === 'ocr' || !!opt.ocrUsed;
  const add = (id, label, status, detail, ev, basis, provenance, confidence) => {
    let finalStatus = status;
    let prov = provenance || (F[id] && F[id].provenance) || 'unresolved';
    let conf = confidence || (F[id] && F[id].confidence) || (prov === 'extracted' ? 'high' : prov === 'inferred' ? 'medium' : 'none');
    let finalDetail = detail;
    if (isOcr && finalStatus === 'verified') {
      finalStatus = 'needs_review';
      if (prov === 'extracted') prov = 'inferred';
      if (conf === 'high') conf = 'medium';
      finalDetail = `${detail} (OCR-derived — human review required.)`;
    }
    f.push({
      id,
      label,
      status: finalStatus,
      detail: finalDetail,
      evidence: ev || null,
      basis: basis || 'certificate',
      provenance: prov,
      confidence: conf
    });
  };

  if (cert.unreadable) {
    add('read', 'Document', 'gap', 'Bytes could not be parsed as a PDF.', null, 'certificate', 'unresolved');
    return { verdict: 'unreadable', findings: f, requirements: requirementInfo };
  }
  if (req.errors && req.errors.length) {
    add('req', 'Requirements', 'gap', 'Rejected: ' + req.errors.join('; ') + '.', null, 'certificate', 'unresolved');
    return { verdict: 'invalid_requirements', findings: f, requirements: requirementInfo };
  }

  const gd = Guard.evaluate(cert.raw);
  if (!gd.pass) {
    add('guard', 'Document type', 'gap', 'Rejected: ' + gd.reasons.join('; ') + '.', JSON.stringify(gd.m), 'certificate', 'unresolved');
    return { verdict: 'not_a_certificate', findings: f, guard: gd, requirements: requirementInfo };
  }

  if (cert.source === 'ocr' || opt.ocrUsed) {
    const avg = cert.ocr && cert.ocr.meanConfidence !== null && cert.ocr.meanConfidence !== undefined
      ? `, average recognition confidence ${cert.ocr.meanConfidence}%`
      : '';
    const pagesNote = cert.ocr && cert.ocr.pagesOcr
      ? `${cert.ocr.pagesOcr} page(s)`
      : (opt.pagesProcessed ? `${opt.pagesProcessed} page(s)` : 'scanned pages');
    const ocrConf = cert.ocr && cert.ocr.meanConfidence !== null && cert.ocr.meanConfidence >= 60 ? 'medium' : 'low';
    add('ocr', 'OCR text recognition', 'needs_review',
      `Text was recognized locally via browser OCR across ${pagesNote}${avg}. OCR-derived fields are marked inferred and must be reviewed against the original scanned document.`,
      null, 'certificate', 'inferred', ocrConf);
  }

  if (opt.truncated) {
    const reason = opt.ocrTruncated
      ? `Local OCR processed only the first ${opt.pagesProcessed} of ${opt.pageCount} pages; remaining pages were not analysed.`
      : `Only ${opt.pagesProcessed} of ${opt.pageCount} pages were processed; remaining pages were not analysed.`;
    add('pages', 'Document page limit', 'needs_review', reason, null, 'certificate', 'unresolved');
  }

  const lim = (k, l, need, ev) => {
    const fld = F[k];
    if (!fld || fld.value == null || fld.value === '') return add(k, l, 'missing', 'Not stated on the certificate.', ev, 'certificate', 'unresolved');
    const prov = fld.provenance || 'extracted';
    if (fld.value < need) return add(k, l, 'gap', `Shown at $${fld.value.toLocaleString()}, below the required $${need.toLocaleString()}.`, ev, 'certificate', prov);
    // Do not allow inferred/unresolved limits to be marked verified coverage
    if (prov !== 'extracted') {
      return add(k, l, 'needs_review', `Inferred at $${fld.value.toLocaleString()} (meets $${need.toLocaleString()} if confirmed), but value position was ambiguous — human review required.`, ev, 'certificate', prov);
    }
    add(k, l, 'verified', `Shown at $${fld.value.toLocaleString()}, meets $${need.toLocaleString()}.`, ev, 'certificate', prov);
  };

  const exp = (k, l, ev) => {
    const fld = F[k];
    if (!fld) return add(k, l, 'missing', 'No expiration date on this line.', ev, 'certificate', 'unresolved');
    const d = fld.value;
    if (!d && fld.error && fld.error !== 'absent') return add(k, l, 'needs_review', 'Date present but invalid: ' + fld.error + '.', ev, 'certificate', 'unresolved');
    if (!d) return add(k, l, 'missing', 'No expiration date on this line.', ev, 'certificate', 'unresolved');
    const n = days(d, now);
    if (n < 0) add(k, l, 'expired', 'Expired ' + Math.abs(n) + ' days ago.', ev, 'certificate', fld.provenance, fld.confidence);
    else if (n < 45) add(k, l, 'needs_review', 'Expires in ' + n + ' days.', ev, 'certificate', fld.provenance, fld.confidence);
    else if (fld.provenance !== 'extracted') {
      add(k, l, 'needs_review', `Inferred expiration date (valid for ${n} days if confirmed) — human review required.`, ev, 'certificate', fld.provenance || 'unresolved', fld.confidence);
    } else add(k, l, 'verified', 'Valid for ' + n + ' days.', ev, 'certificate', fld.provenance, fld.confidence);
  };

  const eff = (k, l) => {
    const fld = F[k];
    if (!fld) return;
    if (!fld.value && fld.error && fld.error !== 'absent') {
      return add(k, l, 'needs_review', 'Effective date present but invalid: ' + fld.error + '.', fld.evidence, 'certificate', 'unresolved');
    }
    if (!fld.value) return;
    if (fld.value > now) {
      add(k, l, 'needs_review', 'Policy effective date is in the future (' + fld.value.toISOString().slice(0, 10) + ').', fld.evidence, 'certificate', fld.provenance);
    }
  };

  lim('glEach', 'General liability, each occurrence', req.limits.glEach, F.glEach.evidence);
  lim('glAgg', 'General liability, general aggregate', req.limits.glAgg, F.glAgg.evidence);
  if (req.limits.umb > 0) lim('umbEach', 'Umbrella / excess liability', req.limits.umb, F.umbEach.evidence);
  eff('glEff', 'General liability effective date');
  exp('glExp', 'General liability expiration', F.glExp.evidence);
  if (req.limits.umb > 0 && req.endorsements.some(e => e.id === 'ai_umb')) {
    eff('umbEff', 'Umbrella effective date');
    exp('umbExp', 'Umbrella expiration', F.umbExp.evidence);
  }

  // Optional Automobile Liability / Employers' Liability checks when required or extracted
  if (req.limits.autoCsl > 0) {
    lim('autoCsl', 'Automobile liability, combined single limit', req.limits.autoCsl, F.autoCsl?.evidence);
    eff('autoEff', 'Automobile effective date');
    exp('autoExp', 'Automobile expiration', F.autoExp?.evidence);
  } else if (F.autoStatus && F.autoStatus.value === 'present') {
    eff('autoEff', 'Automobile effective date');
    if (F.autoExp && (F.autoExp.value || (F.autoExp.error && F.autoExp.error !== 'absent'))) {
      exp('autoExp', 'Automobile expiration', F.autoExp.evidence);
    }
  }

  if (req.limits.elEachAccident > 0) {
    lim('elEachAccident', 'Employers’ liability, each accident', req.limits.elEachAccident, F.elEachAccident?.evidence);
  }

  if (req.endorsements.some(e => e.id === 'wc')) {
  switch (F.wcStatus.value) {
    case 'policy':
      if (F.wcStatus.provenance !== 'extracted') {
        add('wc', 'Workers’ compensation', 'needs_review', 'Statutory coverage inferred from OCR or uncertain text — human review required.', null, 'certificate', F.wcStatus.provenance || 'unresolved', F.wcStatus.confidence);
      } else {
        add('wc', 'Workers’ compensation', 'verified', 'Statutory coverage indicated.', null, 'certificate', F.wcStatus.provenance, F.wcStatus.confidence);
      }
      break;
    case 'exempt': add('wc', 'Workers’ compensation', 'needs_review', 'Exemption claimed.', null, 'certificate', F.wcStatus.provenance); break;
    case 'absent': add('wc', 'Workers’ compensation', 'missing', 'No workers’ compensation section.', null, 'certificate', 'unresolved'); break;
    default: add('wc', 'Workers’ compensation', 'needs_review', 'Section present, statutory status unstated.', null, 'certificate', 'inferred');
  }
  eff('wcEff', 'Workers’ compensation effective date');
  exp('wcExp', 'Workers’ compensation expiration', F.wcExp.evidence);
  }

  if (req.endorsements.some(e => e.id === 'ai')) {
  const ai = F.ai.value;
  if (ai === 'endorsement_attached') {
    const nOk = F.aiNamesHolder.value === 'yes', pOk = F.aiPolicyMatch.value === 'yes';
    const polProvNote = F.aiEndoPolicy.provenance === 'inferred' || F.glPolicy.provenance === 'inferred'
      ? ' (policy linkage inferred from page header/table)' : '';
    if (nOk && pOk) add('ai', 'Additional insured on GL', 'needs_review',
      'Endorsement schedule appears to name the holder and cites GL policy ' + F.aiEndoPolicy.value + polProvNote + '; name and policy matches do not prove operative endorsement wording or active coverage — human review required.', F.aiScheduleName.value, 'endorsement', 'inferred');
    else if (nOk && !pOk) add('ai', 'Additional insured on GL', 'needs_review',
      F.aiEndoPolicy.value
        ? 'Endorsement names the holder and cites policy ' + F.aiEndoPolicy.value + ', which could not be matched to GL policy ' + (F.glPolicy.value || 'on certificate') + '.'
        : 'Endorsement names the holder but cites no GL policy number, so it cannot be tied to this policy.',
      F.aiScheduleName.value, 'endorsement', 'unresolved');
    else add('ai', 'Additional insured on GL', 'needs_review',
      'Endorsement schedule names "' + F.aiScheduleName.value + '" (' + (F.aiNamesHolder.evidence || '0/0') + ' tokens matched), not the holder.', F.aiScheduleName.value, 'endorsement', 'inferred');
  }
  else if (ai === 'yes' && F.aiForm.value) add('ai', 'Additional insured on GL', 'needs_review',
    'Form ' + F.aiForm.value + ' cited with a Y flag, but no endorsement document supplied.', '', 'endorsement', 'extracted');
  else if (ai === 'yes') add('ai', 'Additional insured on GL', 'needs_review', 'Y flag, no form number.', null, 'certificate', 'extracted');
  else if (ai === 'blanket') add('ai', 'Additional insured on GL', 'needs_review', 'Blanket wording only, no form attached.', null, 'certificate', 'inferred');
  else if (ai === 'see_attached') add('ai', 'Additional insured on GL', 'needs_review', 'Points at an attachment that is not present.', null, 'certificate', 'inferred');
  else if (ai === 'description_only') add('ai', 'Additional insured on GL', 'needs_review', 'In description only, not a coverage line.', null, 'certificate', 'inferred');
  else add('ai', 'Additional insured on GL', 'gap', 'Not shown.', null, 'certificate', 'unresolved');
  }

  if (req.limits.umb > 0 && req.endorsements.some(e => e.id === 'ai_umb')) {
    const auUmb = F.aiUmb.value;
    if (auUmb === 'yes') add('ai_umb', 'Additional insured on umbrella', 'needs_review', 'Stated; umbrella endorsement not attached.', null, 'certificate', 'extracted');
    else if (auUmb === 'blanket') add('ai_umb', 'Additional insured on umbrella', 'needs_review', 'Blanket wording only.', null, 'certificate', 'inferred');
    else add('ai_umb', 'Additional insured on umbrella', 'gap', 'Not shown on the umbrella.', null, 'certificate', 'unresolved');
  }

  [['wos', 'Waiver of subrogation'], ['pnc', 'Primary and non-contributory'], ['notice', 'Cancellation notice'],
   ['co', 'Completed operations'], ['ppa', 'Per-project aggregate']].forEach(([id, label]) => {
    if (!req.endorsements.some(e => e.id === id)) return;
    if (F[id].value === 'yes') add(id, label, 'needs_review', 'Referenced; endorsement not attached.', null, 'certificate', F[id].provenance);
    else add(id, label, 'gap', 'Not shown.', null, 'certificate', 'unresolved');
  });

  const insured = F.namedInsured;
  const insuredVal = insured && insured.value ? String(insured.value).trim() : '';
  const insuredProv = (insured && insured.provenance) || 'unresolved';
  if (!insuredVal || insuredProv === 'unresolved' || !F.holder.value) {
    add('named', 'Named insured', 'missing', 'Named insured not readable.', null, 'certificate', 'unresolved');
  } else if (isInsuredBoilerplate(insuredVal)) {
    add('named', 'Named insured', 'needs_review', 'Extracted named insured looks like insurer or form header boilerplate and cannot be verified.', insuredVal, 'certificate', 'unresolved');
  } else if (insuredProv !== 'extracted' || insured.confidence === 'low' || insured.confidence === 'medium') {
    add('named', 'Named insured', 'needs_review', `Named insured "${insuredVal}" is uncertain (${insuredProv}) — human review required.`, insuredVal, 'certificate', insuredProv);
  } else {
    const h = F.holder.value.toLowerCase(), n = insuredVal.toLowerCase();
    if (h === n) add('named', 'Named insured', 'needs_review', 'Holder and insured identical.', null, 'certificate', 'extracted');
    else if (opt.expectedInsured && !n.includes(opt.expectedInsured.toLowerCase()))
      add('named', 'Named insured', 'needs_review', `Insured "${insuredVal}", expected "${opt.expectedInsured}".`, null, 'certificate', 'extracted');
    else add('named', 'Named insured', 'verified', 'Insured: ' + insuredVal + '.', null, 'certificate', 'extracted');
  }

  let v = 'verified';
  if (f.some(x => ['gap', 'expired', 'missing'].includes(x.status))) v = 'not_compliant';
  else if (f.some(x => x.status === 'needs_review')) v = 'needs_review';
  return { verdict: v, findings: f, guard: gd, requirements: requirementInfo };
}
