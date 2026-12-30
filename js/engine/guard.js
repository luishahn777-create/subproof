const LIMIT_LABEL = '(?:EACH OCCURRENCE|GENERAL AGGREGATE|COMBINED SINGLE LIMIT)';

export const markers = t => ({
  heading: /CERTIFICATE OF LIABILITY INSURANCE/i.test(t),
  acord: /ACORD\s?25/i.test(t),
  holder: /CERTIFICATE HOLDER/i.test(t),
  insuredLine: /^\s*INSURED\b/im.test(t),
  policyNo: /POLICY NUMBER/i.test(t),
  insurer: /\bINSURER\b/i.test(t),
  gl: /\bGENERAL LIABILITY\b/i.test(t),
  limitWithMoney: new RegExp(
    `(?:${LIMIT_LABEL}[^\\d$\\n]{0,60}\\$?\\s*[\\d][\\d,]{3,})|(?:\\$\\s*[\\d][\\d,]{3,}(?:\\.\\d{2})?[^\\n]{0,40}${LIMIT_LABEL})`,
    'i'
  ).test(t)
});

export function evaluate(t) {
  const m = markers(t), reasons = [];
  let structural = 0;
  ['holder','policyNo','insurer','gl'].forEach(k => { if (m[k]) structural++; });
  if (m.limitWithMoney) structural += 2;
  const anchor = m.heading || m.acord;
  if (!anchor) reasons.push('no certificate heading and no ACORD form number');
  if (structural < 3) reasons.push(`structural count ${structural} of a required 3`);
  if (!m.insuredLine && !m.limitWithMoney) reasons.push('neither an INSURED line nor a limit with an amount');
  const pass = !!(anchor && structural >= 3 && (m.insuredLine || m.limitWithMoney));
  return { pass, reasons, m, structural };
}

export const normalise = t => String(t).replace(/\r/g,'\n').replace(/[|]/g,'\n')
  .replace(/[☑☐□■]/g,' ').replace(/[ \t]+/g,' ').replace(/\n{2,}/g,'\n').trim();
