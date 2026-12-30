import { normalise } from './guard.js';

const secT = (t, a, b) => {
  const i = t.search(a);
  if (i < 0) return '';
  const j = b ? t.slice(i).search(b) : -1;
  return t.slice(i, j < 0 ? t.length : i + j);
};

// Returns { v, ev, provenance } where provenance is 'extracted' (explicit same-line after label)
// or 'inferred' (positional value before label or preceding line).
const near = (t, l, w) => {
  const afterRe = new RegExp('(?:' + l + ')[^\\d$\\n]{0,' + (w || 110) + '}[^\\d\\n]{0,12}\\$?[ \\t]*([\\d][\\d,]{3,})', 'i');
  const m = t.match(afterRe);
  if (m) return { v: parseInt(m[1].replace(/,/g, ''), 10), ev: m[0].replace(/\s+/g, ' ').slice(0, 70), provenance: 'extracted' };
  // Same-line value before label (requires explicit $ sign to avoid IDs/dates)
  const beforeRe = new RegExp('\\$\\s*([\\d][\\d,]{3,})[ \\t]{1,24}(?:' + l + ')', 'i');
  const bm = t.match(beforeRe);
  if (bm) return { v: parseInt(bm[1].replace(/,/g, ''), 10), ev: bm[0].replace(/\s+/g, ' ').slice(0, 70), provenance: 'inferred' };
  // Standalone $amount on the immediately preceding line (e.g. slight PDF Y-offset)
  const prevLineRe = new RegExp('(?:^|\\n)[ \\t]*(\\$\\s*([\\d][\\d,]{3,}))[ \\t]*\\n[^\\n]*?(?:' + l + ')', 'i');
  const pm = t.match(prevLineRe);
  if (pm) return { v: parseInt(pm[2].replace(/,/g, ''), 10), ev: pm[0].replace(/\s+/g, ' ').trim().slice(0, 70), provenance: 'inferred' };
  // Standalone comma-formatted amount on the immediately preceding line when the label line carries a trailing "$"
  const splitDollarRe = new RegExp('(?:^|\\n)[ \\t]*([\\d]{1,3}(?:,[\\d]{3})+)[ \\t]*\\n[^\\n]*?(?:' + l + ')[^\\d\\n]{0,' + (w || 110) + '}\\$[ \\t]*(?:\\n|$)', 'i');
  const sm = t.match(splitDollarRe);
  if (sm) return { v: parseInt(sm[1].replace(/,/g, ''), 10), ev: sm[0].replace(/\s+/g, ' ').trim().slice(0, 70), provenance: 'inferred' };
  return null;
};

const nearDate = (t, l) => {
  const re = new RegExp('(?:' + l + ')[^\\n]{0,110}?(?<date>\\d{1,2}\\/\\d{1,2}\\/\\d{2,4}|\\d{4}-\\d{2}-\\d{2})', 'i');
  const m = t.match(re);
  return m ? { raw: m.groups.date, ev: m[0].replace(/\s+/g, ' ').slice(0, 70) } : null;
};

export function parseDate(s) {
  if (!s) return { value: null, error: 'absent' };
  const m = String(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!m) return { value: null, error: 'unsupported format' };
  let y = +m[3]; if (y < 100) y += 2000;
  const mo = +m[1], d = +m[2];
  if (mo < 1 || mo > 12) return { value: null, error: 'month out of range' };
  const dim = new Date(y, mo, 0).getDate();
  if (d < 1 || d > dim) return { value: null, error: 'day out of range for month' };
  if (y < 1990 || y > 2100) return { value: null, error: 'year implausible' };
  return { value: new Date(y, mo - 1, d), error: null };
}

const SUF = /\b(llc|inc|incorporated|co|corp|corporation|ltd|limited|lp|llp|pllc|pc|group|holdings|company)\b/g;
const STOP = /\b(of|the|and|each|their|officers|officials|employees|agents|volunteers|person|persons|organization|organizations|name|address|attn)\b/g;
const toks = s => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(SUF, ' ').replace(STOP, ' ')
  .split(/\s+/).filter(w => w.length > 2);

export function nameMatch(holder, sched) {
  const seen = {}, h = [];
  toks(holder).forEach(t => { if (!seen[t]) { seen[t] = 1; h.push(t); } });
  const hs = h.slice(0, 4), s = {};
  toks(sched).forEach(t => { s[t] = 1; });
  if (!hs.length || !Object.keys(s).length) return { match: false, hit: 0, need: 0 };
  const hit = hs.filter(t => s[t]).length, need = Math.ceil(hs.length * 0.75);
  return { match: hit >= need, hit, need };
}

export const polMatch = (a, b) => !!a && !!b && a.replace(/\W/g, '') === b.replace(/\W/g, '');

const PLACEHOLDER_POL = /^(policy|number|sample|pending|tbd|none|applied|date|eff|exp|na|null|unknown)$/i;

function extractLabeledPolicy(section) {
  if (!section) return null;
  const re = /POLICY\s*(?:NUMBER|NO\.?)\s*:?[ \t]*([A-Z0-9][A-Z0-9-]{4,})/gi;
  let m;
  while ((m = re.exec(section)) !== null) {
    const val = m[1].trim();
    if (!PLACEHOLDER_POL.test(val) && !/^(number|policy|commercial|general|auto|umbrella|effective|expiration)/i.test(val)) {
      return { value: val, provenance: 'extracted', ev: m[0].replace(/\s+/g, ' ').slice(0, 70) };
    }
  }
  return null;
}

function extractPolicyInSection(section) {
  const labeled = extractLabeledPolicy(section);
  if (labeled) return labeled;
  if (!section) return null;
  // Positional fallback for ACORD table rows where POLICY NUMBER sits in the header row above:
  // require a mixed alphanumeric token of length 6-24 containing at least 2 digits and 1 letter.
  const lines = section.split('\n').slice(0, 12);
  for (const line of lines) {
    if (/(?:^|\b)(?:CG|CA|WC|IL|CP)\s?\d{2}\s?\d{2}/i.test(line)) continue;
    const tokens = line.match(/\b[A-Z0-9][A-Z0-9-]{5,23}\b/g) || [];
    for (const tok of tokens) {
      if (PLACEHOLDER_POL.test(tok)) continue;
      if (/^[A-Z]+$/.test(tok) || /^\d+$/.test(tok)) continue;
      const digits = (tok.match(/\d/g) || []).length;
      const letters = (tok.match(/[A-Z]/g) || []).length;
      if (letters >= 1 && digits >= 2) {
        return { value: tok, provenance: 'inferred', ev: line.replace(/\s+/g, ' ').trim().slice(0, 70) };
      }
    }
  }
  return null;
}

const CANCEL_NOISE = [
  /should any of the above described policies be cancelled before/gi,
  /the expiration date thereof,?\s*notice will be delivered in/gi,
  /accordance with the policy provisions\.?/gi,
  /authorized representative/gi,
  /\bcancellation\b/gi
];

const stripCancelNoise = line => {
  let s = String(line || '');
  for (const re of CANCEL_NOISE) s = s.replace(re, ' ');
  return s.replace(/\s+/g, ' ').trim();
};

const cleanPdfLine = line => {
  let s = String(line || '').replace(/\s+/g, ' ').trim();
  // Remove trailing run of isolated lowercase stray glyphs from faux-bold PDF layers
  s = s.replace(/(?:\s+[a-z]){2,}$/, '').trim();
  // Collapse exact doubled string ("Org Name Org Name" -> "Org Name")
  const half = s.match(/^(.{6,}?)\s+\1$/i);
  if (half) s = half[1].trim();
  return s;
};

function extractHolder(t) {
  const re = /^\s*CERTIFICATE HOLDER\b\s*:?[ \t]*(.*)$/gim;
  let m;
  while ((m = re.exec(t)) !== null) {
    const rest = (m[1] || '').trim();
    if (/in lieu of|confers no rights|must be endorsed|subrogation is waived|upon the certificate holder|and the certificate holder/i.test(rest)) {
      continue;
    }
    const inline = stripCancelNoise(rest);
    if (inline && inline.length >= 2) return inline;
    const afterLines = t.slice(m.index + m[0].length).split('\n').slice(0, 6);
    for (const rawLine of afterLines) {
      const cleaned = stripCancelNoise(rawLine);
      if (cleaned && cleaned.length >= 2 && !/^(acord\b|©|\d{4}-\d{4})/i.test(cleaned)) {
        return cleaned;
      }
    }
  }
  return null;
}

const SCHED_SKIP = /^(attached to|policy no|information required|complete this schedule)|location\(s\) of covered operations|location and description/i;

function extractEndorsementBlocks(t) {
  const marker = /THIS ENDORSEMENT CHANGES THE POLICY/gi;
  const starts = [];
  let mm;
  while ((mm = marker.exec(t)) !== null) starts.push(mm.index);
  if (!starts.length) return [];

  const blocks = [];
  for (let i = 0; i < starts.length; i++) {
    const bodyStart = starts[i];
    const bodyEnd = i + 1 < starts.length ? starts[i + 1] : t.length;
    const body = t.slice(bodyStart, bodyEnd);
    if (!/ADDITIONAL INSURED\s*[–-]\s*OWNERS/i.test(body)) continue;

    // Look back up to 4 non-empty lines above the endorsement marker for page-header policy numbers
    const prevChunk = t.slice(Math.max(0, bodyStart - 320), bodyStart);
    const pageMark = prevChunk.lastIndexOf('--- PAGE');
    const scopedPrev = pageMark >= 0 ? prevChunk.slice(pageMark) : prevChunk;
    const headerLines = scopedPrev.split('\n').map(s => s.trim()).filter(Boolean).slice(-4).join('\n');

    let sched = null;
    const labelRe = /Name Of Additional Insured(?:\s+Person\(s\)\s+Or\s+Organization\(s\))?[ \t]*:?[ \t]*/i;
    const lm = body.match(labelRe);
    if (lm) {
      const after = body.slice(lm.index + lm[0].length);
      const lines = after.split('\n').map(s => s.trim()).filter(Boolean);
      const candidate = lines.find(line =>
        line.length >= 2 &&
        !/^person\(s\)\s+or\s+organization\(s\)/i.test(line) &&
        !/^or\s+organization\(s\)/i.test(line) &&
        !SCHED_SKIP.test(line)
      ) || null;
      sched = candidate ? cleanPdfLine(candidate).slice(0, 140) : null;
    }

    const inlinePol = extractLabeledPolicy(body);
    const headerPol = !inlinePol ? extractLabeledPolicy(headerLines) : null;
    const pol = inlinePol
      ? { value: inlinePol.value, provenance: 'extracted', ev: inlinePol.ev }
      : headerPol
        ? { value: headerPol.value, provenance: 'inferred', ev: headerPol.ev }
        : null;

    blocks.push({ body, sched, pol });
  }
  return blocks;
}

const INSURED_BOILERPLATE = [
  /^(?:name\s+and\s+address|insured(?:'s|’s|s)?\s+name)\b/i,
  /^insurer\s*\(?s?\)?\s+affording\s+coverage\b/i,
  /^insurer(?:\s+[a-f])?\s*[:#.,;-]*$/i,
  /^insurer\s+[a-f]\s*[:#.,;-]/i,
  /\binsurer\s+[a-f]\s*[:#]/i,
  /^naic(?:\s*(?:#|no\.?|number|:)\s*[\d\s-]*|\s*\d+|\s*[:#.,;-]*)$/i,
  /^(?:affording\s+coverage|coverages|description\s+of\s+operations|cancellation|certificate\s+holder|policy\s+(?:number|no\.?))\s*[:#.,;-]*$/i,
  /^(?:producer|contact|phone|fax|e-?mail)(?:\s*(?:name|no\.?|number|address))?(?:\s*\([^)]{0,20}\))?(?:\s*[:#]|$)/i,
  /^date\s*\(\s*mm\/dd\/yyyy\s*\)/i,
  /^(?:insert|subcontractor)\s*[:#.,;-]*$/i
];

export function isInsuredBoilerplate(value) {
  const s = String(value || '').trim();
  if (!s) return true;
  if ((s.match(/[a-z0-9]/gi) || []).length < 2) return true;
  return INSURED_BOILERPLATE.some(re => re.test(s));
}

function extractNamedInsured(t) {
  const endoIdx = t.search(/THIS ENDORSEMENT CHANGES THE POLICY/i);
  const scope = endoIdx >= 0 ? t.slice(0, endoIdx) : t;
  const re = /^\s*(?:INSURED(?![a-zA-Z'’])[ \t]*:?|[Ii]nsured(?![a-zA-Z'’])[ \t]*:)[ \t]*([^\n]+)$/gm;
  let m;
  while ((m = re.exec(scope)) !== null) {
    const candidate = (m[1] || '').replace(/^(Subcontractor|Insert.*?)\s*/i, '').trim();
    if (!candidate || isInsuredBoilerplate(candidate)) continue;
    return candidate;
  }
  return null;
}

export function fromText(raw) {
  const t = normalise(raw), c = { fields: {}, dateErrors: [], raw: t };
  const put = (k, v, conf, ev, provenance) => {
    const val = v === undefined ? null : v;
    const hasVal = val !== null && val !== '' && val !== 'absent' && val !== 'n/a';
    const prov = provenance || (hasVal ? 'extracted' : 'unresolved');
    c.fields[k] = {
      value: val,
      confidence: val ? (prov === 'inferred' ? 'medium' : 'high') : (conf || 'none'),
      evidence: ev || null,
      provenance: prov
    };
  };
  const putDate = (k, res, ev) => {
    const ok = !!(res && res.value && !res.error);
    c.fields[k] = {
      value: res ? res.value : null,
      confidence: ok ? 'high' : 'low',
      evidence: ev || null,
      error: res ? res.error : null,
      provenance: ok ? 'extracted' : 'unresolved'
    };
    if (res && res.error && res.error !== 'absent') c.dateErrors.push({ field: k, error: res.error });
  };

  const ins = extractNamedInsured(t);
  put('namedInsured', ins, 'none', ins, ins ? 'extracted' : 'unresolved');

  const holderVal = extractHolder(t);
  put('holder', holderVal, 'high', holderVal);

  const cm = t.match(/INSURER A\s*:?\s*([^\n]{2,60})/i);
  let car = cm ? cm[1].replace(/NAIC.*$/i, '').trim() : null;
  if (car && /^insert|^naic/i.test(car)) car = null;
  put('carrier', car, 'high', car);

  const glIdx = t.search(/COMMERCIAL GENERAL LIABILITY|GENERAL LIABILITY/i);
  let glStart = glIdx;
  if (glIdx > 0) {
    const before = t.slice(0, glIdx);
    const prevBreak = before.lastIndexOf('\n');
    const lineStart = prevBreak >= 0 ? before.slice(0, prevBreak) : '';
    const prevLineStart = lineStart.lastIndexOf('\n');
    const prevLine = lineStart.slice(prevLineStart + 1).trim();
    if (/^\$\s*[\d][\d,]{3,}$/.test(prevLine)) glStart = prevLineStart + 1;
  }
  const gl = glStart >= 0
    ? (() => {
        const rest = t.slice(glStart);
        const end = rest.search(/AUTOMOBILE LIABILITY|COMMERCIAL AUTO|BUSINESS AUTO|UMBRELLA|EXCESS LIAB|WORKERS COMP/i);
        return rest.slice(0, end < 0 ? rest.length : end);
      })()
    : '';
  const au = secT(t, /AUTOMOBILE LIABILITY|COMMERCIAL AUTO|BUSINESS AUTO/i, /UMBRELLA|EXCESS LIAB|WORKERS COMP|DESCRIPTION OF OPERATIONS|CERTIFICATE HOLDER/i);
  const um = secT(t, /UMBRELLA|EXCESS LIAB/i, /WORKERS COMP|DESCRIPTION OF OPERATIONS|CERTIFICATE HOLDER/i);
  const wc = secT(t, /WORKERS.? COMP/i, /DESCRIPTION OF OPERATIONS|CERTIFICATE HOLDER/i);
  const el = secT(t, /EMPLOYERS[’']?\s+LIABILITY|E\.L\./i, /DESCRIPTION OF OPERATIONS|CERTIFICATE HOLDER/i) || wc;

  // General Liability
  const a = near(gl, 'EACH OCCURRENCE', 90);
  put('glEach', a ? a.v : null, 'high', a ? a.ev : null, a ? a.provenance : 'unresolved');
  const g = near(gl, 'GENERAL AGGREGATE', 90);
  put('glAgg', g ? g.v : null, 'high', g ? g.ev : null, g ? g.provenance : 'unresolved');
  const geff = nearDate(gl, '(?:POLICY )?EFF(?:ECTIVE)?(?: DATE)?');
  putDate('glEff', geff ? parseDate(geff.raw) : null, geff ? geff.ev : null);
  const e = nearDate(gl, '(?:POLICY )?EXP(?:IRATION)?(?: DATE)?');
  putDate('glExp', e ? parseDate(e.raw) : null, e ? e.ev : null);
  const gp = extractPolicyInSection(gl);
  put('glPolicy', gp ? gp.value : null, 'high', gp ? gp.ev : null, gp ? gp.provenance : 'unresolved');

  // Automobile Liability
  const autoCsl = near(au, 'COMBINED SINGLE LIMIT(?:\\s*\\(Ea accident\\))?|\\bCSL\\b', 90);
  const autoBiPerson = near(au, 'BODILY INJURY\\s*\\(Per person\\)', 90);
  const autoBiAcc = near(au, 'BODILY INJURY\\s*\\(Per accident\\)', 90);
  const autoPd = near(au, 'PROPERTY DAMAGE\\s*\\(Per accident\\)', 90);
  const autoPol = extractPolicyInSection(au);
  const autoEff = nearDate(au, '(?:POLICY )?EFF(?:ECTIVE)?(?: DATE)?');
  const autoExp = nearDate(au, '(?:POLICY )?EXP(?:IRATION)?(?: DATE)?');
  put('autoStatus', au ? 'present' : 'absent', 'high', au ? 'automobile section' : null, au ? 'extracted' : 'unresolved');
  put('autoCsl', autoCsl ? autoCsl.v : null, 'high', autoCsl ? autoCsl.ev : null, autoCsl ? autoCsl.provenance : 'unresolved');
  put('autoBiPerson', autoBiPerson ? autoBiPerson.v : null, 'high', autoBiPerson ? autoBiPerson.ev : null, autoBiPerson ? autoBiPerson.provenance : 'unresolved');
  put('autoBiAccident', autoBiAcc ? autoBiAcc.v : null, 'high', autoBiAcc ? autoBiAcc.ev : null, autoBiAcc ? autoBiAcc.provenance : 'unresolved');
  put('autoPropertyDamage', autoPd ? autoPd.v : null, 'high', autoPd ? autoPd.ev : null, autoPd ? autoPd.provenance : 'unresolved');
  put('autoPolicy', autoPol ? autoPol.value : null, 'high', autoPol ? autoPol.ev : null, autoPol ? autoPol.provenance : 'unresolved');
  putDate('autoEff', autoEff ? parseDate(autoEff.raw) : null, autoEff ? autoEff.ev : null);
  putDate('autoExp', autoExp ? parseDate(autoExp.raw) : null, autoExp ? autoExp.ev : null);

  // Umbrella / Excess Liability
  const ue = near(um, 'EACH OCCURRENCE', 90);
  put('umbEach', ue ? ue.v : null, 'high', ue ? ue.ev : null, ue ? ue.provenance : 'unresolved');
  const ueff = nearDate(um, '(?:POLICY )?EFF(?:ECTIVE)?(?: DATE)?');
  putDate('umbEff', ueff ? parseDate(ueff.raw) : null, ueff ? ueff.ev : null);
  const ux = nearDate(um, '(?:POLICY )?EXP(?:IRATION)?(?: DATE)?');
  putDate('umbExp', ux ? parseDate(ux.raw) : null, ux ? ux.ev : null);
  const up = extractPolicyInSection(um);
  put('umbPolicy', up ? up.value : null, 'high', up ? up.ev : null, up ? up.provenance : 'unresolved');

  // Workers' Compensation
  const wcP = /WORKERS.? COMP/i.test(t);
  const ex = /EXCLUDED\s*[:\s]*Y|EXEMPT|SOLE PROPRIETOR|NO EMPLOYEES/i.test(t);
  const st = /STATU-?\s*\n?\s*TORY|STATUTORY\s*:?\s*Y|PER\s+STATUTE/i.test(t);
  const wcStatusVal = wcP ? (ex ? 'exempt' : (st ? 'policy' : 'unstated')) : 'absent';
  put('wcStatus', wcStatusVal, 'high', null, wcStatusVal === 'absent' ? 'unresolved' : (wcStatusVal === 'unstated' ? 'inferred' : 'extracted'));
  const weff = nearDate(wc, '(?:POLICY )?EFF(?:ECTIVE)?(?: DATE)?');
  putDate('wcEff', weff ? parseDate(weff.raw) : null, weff ? weff.ev : null);
  const wx = nearDate(wc, '(?:POLICY )?EXP(?:IRATION)?(?: DATE)?');
  putDate('wcExp', wx ? parseDate(wx.raw) : null, wx ? wx.ev : null);

  // Employers' Liability
  const elAcc = near(el, 'E\\.L\\.\\s*EACH ACCIDENT|EACH ACCIDENT', 60);
  const elDisEmp = near(el, 'E\\.L\\.\\s*DISEASE\\s*[–-]?\\s*EA(?:CH)?\\s*EMPLOYEE|DISEASE\\s*[–-]?\\s*EA(?:CH)?\\s*EMPLOYEE', 60);
  const elDisPol = near(el, 'E\\.L\\.\\s*DISEASE\\s*[–-]?\\s*POLICY LIMIT|DISEASE\\s*[–-]?\\s*POLICY LIMIT', 60);
  const hasEl = Boolean(/EMPLOYERS[’']?\s+LIABILITY|E\.L\./i.test(t) || elAcc || elDisEmp || elDisPol);
  put('elStatus', hasEl ? 'present' : 'absent', 'high', hasEl ? 'employers liability section' : null, hasEl ? 'extracted' : 'unresolved');
  put('elEachAccident', elAcc ? elAcc.v : null, 'high', elAcc ? elAcc.ev : null, elAcc ? elAcc.provenance : 'unresolved');
  put('elDiseaseEmployee', elDisEmp ? elDisEmp.v : null, 'high', elDisEmp ? elDisEmp.ev : null, elDisEmp ? elDisEmp.provenance : 'unresolved');
  put('elDiseasePolicy', elDisPol ? elDisPol.v : null, 'high', elDisPol ? elDisPol.ev : null, elDisPol ? elDisPol.provenance : 'unresolved');

  // Additional Insured endorsements (multi-page packet aware)
  const blocks = extractEndorsementBlocks(t);
  let chosen = null;
  let chosenNm = { match: false, hit: 0, need: 0 };
  for (const b of blocks) {
    const nmTry = nameMatch(holderVal || '', b.sched);
    if (!chosen || (nmTry.match && !chosenNm.match) || (nmTry.match === chosenNm.match && b.pol && !chosen.pol)) {
      chosen = b;
      chosenNm = nmTry;
    }
  }
  const blk = chosen;
  const sched = blk ? blk.sched : null;
  const epol = blk && blk.pol ? blk.pol.value : null;
  const epolProv = blk && blk.pol ? blk.pol.provenance : 'unresolved';
  const nm = blk ? chosenNm : { match: false, hit: 0, need: 0 };
  const pm = blk ? polMatch(epol, gp ? gp.value : null) : false;

  put('aiEndorsement', blk ? 'attached' : 'absent', 'high', blk ? `${blocks.length} endorsement page(s)` : '', blk ? 'extracted' : 'unresolved');
  put('aiEndorsementCount', blocks.length, 'high', blocks.length ? `${blocks.length} matched` : null, 'extracted');
  put('aiScheduleName', sched, 'high', sched, sched ? 'extracted' : 'unresolved');
  put('aiEndoPolicy', epol, 'high', blk && blk.pol ? blk.pol.ev : null, epolProv);
  put('aiNamesHolder', blk ? (nm.match ? 'yes' : 'no') : 'n/a', 'high', nm.need ? `${nm.hit}/${nm.need}` : null, blk && sched && holderVal ? 'inferred' : 'unresolved');
  put('aiPolicyMatch', blk ? (pm ? 'yes' : 'no') : 'n/a', 'high', epol && gp ? `${epol} vs ${gp.value}` : null, blk && epol && gp ? 'inferred' : 'unresolved');

  const form = (t.match(/CG\s?\d{2}\s?\d{2}/i) || [null])[0];
  const aiY = /ADDL\s*INSD?[\s\S]{0,200}?\bY\b/i.test(t) || /ADDITIONAL INSURED\s*:?\s*Y/i.test(gl);
  const blanket = /BLANKET/i.test(t), seeAtt = /SEE ATTACHED|REFER TO ATTACHED/i.test(t);
  const aiDesc = /additional insured/i.test(t) && !aiY && !blanket && !blk;
  const aiVal = blk ? 'endorsement_attached'
    : aiY ? 'yes' : blanket ? 'blanket' : seeAtt ? 'see_attached' : aiDesc ? 'description_only' : 'no';
  const aiProv = blk || aiY ? 'extracted' : (blanket || seeAtt || aiDesc ? 'inferred' : 'unresolved');
  put('ai', aiVal, (aiY && form) || blk ? 'high' : 'low', form || '', aiProv);
  put('aiForm', form, 'high', form, form ? 'extracted' : 'unresolved');
  const aiUmbVal = /ADDITIONAL INSURED\s*:?\s*Y/i.test(um) ? 'yes' : (blanket ? 'blanket' : 'no');
  put('aiUmb', aiUmbVal, 'low', null, aiUmbVal === 'yes' ? 'extracted' : (aiUmbVal === 'blanket' ? 'inferred' : 'unresolved'));
  put('wos', /WAIVER OF (OUR RIGHT TO RECOVER|SUBROGATION)/i.test(t) ? 'yes' : 'no', 'low', null, 'inferred');
  put('pnc', /PRIMARY AND NON-?CONTRIBUTOR/i.test(t) ? 'yes' : 'no', 'low', null, 'inferred');
  put('co', /COMPLETED OPERATIONS/i.test(t) ? 'yes' : 'no', 'low', null, 'inferred');
  put('ppa', /PER PROJECT|PROJECT\b/i.test(t) ? 'yes' : 'no', 'low', null, 'inferred');
  put('notice', /30\s*-?\s*DAYS?.{0,40}(NOTICE|CANCEL)/i.test(t) ? 'yes' : 'no', 'low', null, 'inferred');
  return c;
}
