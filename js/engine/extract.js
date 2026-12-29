import { normalise } from './guard.js';

const secT = (t,a,b) => { const i = t.search(a); if (i < 0) return '';
  const j = b ? t.slice(i).search(b) : -1; return t.slice(i, j < 0 ? t.length : i + j); };

const near = (t,l,w) => { const re = new RegExp(l + '[^\\d$\\n]{0,' + (w||110) + '}[^\\d]{0,12}\\$?\\s*([\\d][\\d,]{3,})','i');
  const m = t.match(re); return m ? { v: parseInt(m[1].replace(/,/g,''),10), ev: m[0].replace(/\s+/g,' ').slice(0,70) } : null; };

const nearDate = (t,l) => { const re = new RegExp(l + '[^\\n]{0,110}?(\\d{1,2}\\/\\d{1,2}\\/\\d{2,4}|\\d{4}-\\d{2}-\\d{2})','i');
  const m = t.match(re); return m ? { raw: m[1], ev: m[0].replace(/\s+/g,' ').slice(0,70) } : null; };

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
const toks = s => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g,' ').replace(SUF,' ').replace(STOP,' ')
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

export const polMatch = (a,b) => !!a && !!b && a.replace(/\W/g,'') === b.replace(/\W/g,'');

export function fromText(raw) {
  const t = normalise(raw), c = { fields: {}, dateErrors: [], raw: t };
  const put = (k,v,conf,ev) => { c.fields[k] = { value: v === undefined ? null : v, confidence: v ? 'high' : (conf || 'none'), evidence: ev || null }; };
  const putDate = (k,res,ev) => {
    c.fields[k] = { value: res ? res.value : null, confidence: res && !res.error ? 'high' : 'low', evidence: ev || null, error: res ? res.error : null };
    if (res && res.error && res.error !== 'absent') c.dateErrors.push({ field: k, error: res.error });
  };

  const im = t.match(/^\s*INSURED\s*:?\s*(.+)$/im);
  let ins = im ? im[1].replace(/^(Subcontractor|Insert.*?)\s*/i,'').trim() : null;
  if (ins && /^(name and address|insured.?s name)/i.test(ins)) ins = null;
  put('namedInsured', ins, 'high', ins);

  const hm = t.match(/^\s*CERTIFICATE HOLDER\s*:?\s*(.+)$/im);
  put('holder', hm ? hm[1].trim() : null, 'high', hm ? hm[1].trim() : null);

  const cm = t.match(/INSURER A\s*:?\s*([^\n]{2,60})/i);
  let car = cm ? cm[1].replace(/NAIC.*$/i,'').trim() : null;
  if (car && /^insert|^naic/i.test(car)) car = null;
  put('carrier', car, 'high', car);

  const gl = secT(t, /COMMERCIAL GENERAL LIABILITY|GENERAL LIABILITY/i, /UMBRELLA|EXCESS LIAB|WORKERS COMP/i);
  const um = secT(t, /UMBRELLA|EXCESS LIAB/i, /WORKERS COMP/i);
  const wc = secT(t, /WORKERS COMP/i, /DESCRIPTION OF OPERATIONS|CERTIFICATE HOLDER/i);

  const a = near(gl,'EACH OCCURRENCE',90); put('glEach', a ? a.v : null, 'high', a ? a.ev : null);
  const g = near(gl,'GENERAL AGGREGATE',90); put('glAgg', g ? g.v : null, 'high', g ? g.ev : null);
  const e = nearDate(gl,'(POLICY )?EXP(IRATION)?( DATE)?'); putDate('glExp', e ? parseDate(e.raw) : null, e ? e.ev : null);
  const gp = gl.match(/POLICY NUMBER:?\s*([A-Z0-9-]{5,})/i); put('glPolicy', gp ? gp[1] : null, 'high', gp ? gp[1] : null);
  const ue = near(um,'EACH OCCURRENCE',90); put('umbEach', ue ? ue.v : null, 'high', ue ? ue.ev : null);
  const ux = nearDate(um,'(POLICY )?EXP(IRATION)?( DATE)?'); putDate('umbExp', ux ? parseDate(ux.raw) : null, ux ? ux.ev : null);

  const wcP = /WORKERS.? COMP/i.test(t);
  const ex = /EXCLUDED\s*[:\s]*Y|EXEMPT|SOLE PROPRIETOR|NO EMPLOYEES/i.test(t);
  const st = /STATU-?\s*\n?\s*TORY|STATUTORY\s*:?\s*Y|PER\s+STATUTE/i.test(t);
  put('wcStatus', wcP ? (ex ? 'exempt' : (st ? 'policy' : 'unstated')) : 'absent', 'high', null);
  const wx = nearDate(wc,'EXP(IRATION)?( DATE)?'); putDate('wcExp', wx ? parseDate(wx.raw) : null, wx ? wx.ev : null);

  const blk = t.split(/THIS ENDORSEMENT CHANGES THE POLICY/i)
    .filter(p => /ADDITIONAL INSURED\s*[–-]\s*OWNERS/i.test(p))[0] || null;
  const sched = blk ? (blk.match(/Name Of Additional Insured[^\n]*:?\s*([^\n]{3,140})/i) || [null])[1] : null;
  const epol = blk ? (blk.match(/POLICY NO:?\s*([A-Z0-9-]{5,})/i) || [null])[1] : null;
  const nm = blk ? nameMatch(hm ? hm[1] : '', sched) : { match: false, hit: 0, need: 0 };

  put('aiEndorsement', blk ? 'attached' : 'absent', 'high', blk ? 'endorsement page' : '');
  put('aiScheduleName', sched, 'high', sched);
  put('aiEndoPolicy', epol, 'high', epol);
  put('aiNamesHolder', blk ? (nm.match ? 'yes' : 'no') : 'n/a', 'high', nm.need ? `${nm.hit}/${nm.need}` : null);
  put('aiPolicyMatch', blk ? (polMatch(epol, gp ? gp[1] : null) ? 'yes' : 'no') : 'n/a', 'high', null);

  const form = (t.match(/CG\s?\d{2}\s?\d{2}/i) || [null])[0];
  const aiY = /ADDL\s*INSD?[\s\S]{0,200}?\bY\b/i.test(t) || /ADDITIONAL INSURED\s*:?\s*Y/i.test(gl);
  const blanket = /BLANKET/i.test(t), seeAtt = /SEE ATTACHED|REFER TO ATTACHED/i.test(t);
  const aiDesc = /additional insured/i.test(t) && !aiY && !blanket && !blk;
  put('ai', blk ? 'endorsement_attached'
    : aiY ? 'yes' : blanket ? 'blanket' : seeAtt ? 'see_attached' : aiDesc ? 'description_only' : 'no',
    (aiY && form) || blk ? 'high' : 'low', form || '');
  put('aiForm', form, 'high', form);
  put('aiUmb', /ADDITIONAL INSURED\s*:?\s*Y/i.test(um) ? 'yes' : (blanket ? 'blanket' : 'no'), 'low', null);
  put('wos', /WAIVER OF (OUR RIGHT TO RECOVER|SUBROGATION)/i.test(t) ? 'yes' : 'no', 'low', null);
  put('pnc', /PRIMARY AND NON-?CONTRIBUTOR/i.test(t) ? 'yes' : 'no', 'low', null);
  put('co', /COMPLETED OPERATIONS/i.test(t) ? 'yes' : 'no', 'low', null);
  put('ppa', /PER PROJECT|PROJECT\b/i.test(t) ? 'yes' : 'no', 'low', null);
  put('notice', /30\s*-?\s*DAYS?.{0,40}(NOTICE|CANCEL)/i.test(t) ? 'yes' : 'no', 'low', null);
  return c;
}
