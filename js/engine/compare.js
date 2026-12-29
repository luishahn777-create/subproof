import * as Guard from './guard.js';
import { polMatch } from './extract.js';

const days = (d, now) => Math.round((d - now) / 864e5);

export function run(cert, req, opt = {}) {
  const now = opt.now || new Date();
  const f = [], F = cert.fields;
  const add = (id,label,status,detail,ev,basis) =>
    f.push({ id, label, status, detail, evidence: ev || null, basis: basis || 'certificate' });

  if (cert.unreadable) { add('read','Document','gap','Bytes could not be parsed as a PDF.'); return { verdict: 'unreadable', findings: f }; }
  if (req.errors && req.errors.length) { add('req','Requirements','gap','Rejected: ' + req.errors.join('; ') + '.');
    return { verdict: 'invalid_requirements', findings: f }; }

  const gd = Guard.evaluate(cert.raw);
  if (!gd.pass) { add('guard','Document type','gap','Rejected: ' + gd.reasons.join('; ') + '.', JSON.stringify(gd.m));
    return { verdict: 'not_a_certificate', findings: f, guard: gd }; }

  const lim = (k,l,need,ev) => { const v = F[k].value;
    if (v == null || v === '') return add(k,l,'missing','Not stated on the certificate.',ev);
    if (v < need) add(k,l,'gap',`Shown at $${v.toLocaleString()}, below the required $${need.toLocaleString()}.`,ev);
    else add(k,l,'verified',`Shown at $${v.toLocaleString()}, meets $${need.toLocaleString()}.`,ev); };

  const exp = (k,l,ev) => { const fld = F[k], d = fld.value;
    if (!d && fld.error && fld.error !== 'absent') return add(k,l,'needs_review','Date present but invalid: ' + fld.error + '.',ev);
    if (!d) return add(k,l,'missing','No expiration date on this line.',ev);
    const n = days(d, now);
    if (n < 0) add(k,l,'expired','Expired ' + Math.abs(n) + ' days ago.',ev);
    else if (n < 45) add(k,l,'needs_review','Expires in ' + n + ' days.',ev);
    else add(k,l,'verified','Valid for ' + n + ' days.',ev); };

  lim('glEach','General liability, each occurrence', req.limits.glEach, F.glEach.evidence);
  lim('glAgg','General liability, general aggregate',  req.limits.glAgg,  F.glAgg.evidence);
  if (req.limits.umb > 0) lim('umbEach','Umbrella / excess liability', req.limits.umb, F.umbEach.evidence);
  exp('glExp','General liability expiration', F.glExp.evidence);
  if (req.limits.umb > 0) exp('umbExp','Umbrella expiration', F.umbExp.evidence);

  switch (F.wcStatus.value) {
    case 'policy': add('wc','Workers’ compensation','verified','Statutory coverage indicated.'); break;
    case 'exempt': add('wc','Workers’ compensation','needs_review','Exemption claimed.'); break;
    case 'absent': add('wc','Workers’ compensation','missing','No workers’ compensation section.'); break;
    default: add('wc','Workers’ compensation','needs_review','Section present, statutory status unstated.');
  }
  exp('wcExp','Workers’ compensation expiration');

  const ai = F.ai.value;
  if (ai === 'endorsement_attached') {
    const nOk = F.aiNamesHolder.value === 'yes', pOk = F.aiPolicyMatch.value === 'yes';
    if (nOk && pOk) add('ai','Additional insured on GL','verified',
      'Endorsement names the holder and cites GL policy ' + F.aiEndoPolicy.value + '.', F.aiScheduleName.value, 'endorsement');
    else if (nOk && !pOk) add('ai','Additional insured on GL','needs_review',
      'Endorsement names the holder but cites no GL policy number, so it cannot be tied to this policy.', F.aiScheduleName.value, 'endorsement');
    else add('ai','Additional insured on GL','needs_review',
      'Endorsement schedule names "' + F.aiScheduleName.value + '" (' + F.aiNamesHolder.evidence + ' tokens matched), not the holder.', F.aiScheduleName.value, 'endorsement');
  }
  else if (ai === 'yes' && F.aiForm.value) add('ai','Additional insured on GL','needs_review',
    'Form ' + F.aiForm.value + ' cited with a Y flag, but no endorsement document supplied.', '', 'endorsement');
  else if (ai === 'yes') add('ai','Additional insured on GL','needs_review','Y flag, no form number.');
  else if (ai === 'blanket') add('ai','Additional insured on GL','needs_review','Blanket wording only, no form attached.');
  else if (ai === 'see_attached') add('ai','Additional insured on GL','needs_review','Points at an attachment that is not present.');
  else if (ai === 'description_only') add('ai','Additional insured on GL','needs_review','In description only, not a coverage line.');
  else add('ai','Additional insured on GL','gap','Not shown.');

  if (req.limits.umb > 0) {
    const au = F.aiUmb.value;
    if (au === 'yes') add('ai_umb','Additional insured on umbrella','needs_review','Stated; umbrella endorsement not attached.');
    else if (au === 'blanket') add('ai_umb','Additional insured on umbrella','needs_review','Blanket wording only.');
    else add('ai_umb','Additional insured on umbrella','gap','Not shown on the umbrella.');
  }

  [['wos','Waiver of subrogation'],['pnc','Primary and non-contributory'],['notice','30-day notice'],
   ['co','Completed operations'],['ppa','Per-project aggregate']].forEach(([id,label]) => {
    if (!req.endorsements.some(e => e.id === id)) return;
    if (F[id].value === 'yes') add(id,label,'needs_review','Referenced; endorsement not attached.');
    else add(id,label,'gap','Not shown.');
  });

  if (F.holder.value && F.namedInsured.value) {
    const h = F.holder.value.toLowerCase(), n = F.namedInsured.value.toLowerCase();
    if (h === n) add('named','Named insured','needs_review','Holder and insured identical.');
    else if (opt.expectedInsured && !n.includes(opt.expectedInsured.toLowerCase()))
      add('named','Named insured','needs_review',`Insured "${F.namedInsured.value}", expected "${opt.expectedInsured}".`);
    else add('named','Named insured','verified','Insured: ' + F.namedInsured.value + '.');
  } else add('named','Named insured','missing','Named insured not readable.');

  let v = 'verified';
  if (f.some(x => ['gap','expired','missing'].includes(x.status))) v = 'not_compliant';
  else if (f.some(x => x.status === 'needs_review')) v = 'needs_review';
  return { verdict: v, findings: f, guard: gd };
}
