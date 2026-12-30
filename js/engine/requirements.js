export const TRADES = { Roofing: 1, Electrical: 0, Concrete: 0, 'Drywall / framing': 0, 'Cleaning / janitorial': -1 };
export const VALUES = ['a','b','c','d'];
export const TIERS = ['p','s'];

export function validate(i) {
  const errors = [];
  if (!i || typeof i !== 'object') return ['invalid requirements input'];
  if (typeof i.trade !== 'string' || !Object.hasOwn(TRADES, i.trade)) errors.push(`unknown trade "${i.trade}"`);
  if (!VALUES.includes(i.value)) errors.push(`unknown contract value "${i.value}"`);
  if (!TIERS.includes(i.tier)) errors.push(`unknown tier "${i.tier}"`);
  return errors;
}

const CONTRACT_ENDORSEMENTS = new Set(['ai', 'ai_umb', 'wos', 'pnc', 'notice', 'wc', 'co', 'ppa']);

export function buildFromContract(i) {
  const profile = i?.contractProfile;
  const errors = validate(i);
  if (!profile || typeof profile !== 'object') errors.push('contract requirements profile is required');
  const source = typeof profile?.source === 'string' ? profile.source.trim() : '';
  if (!source) errors.push('contract reference is required');
  const glEach = Number(profile?.limits?.glEach);
  const glAgg = Number(profile?.limits?.glAgg);
  const umb = profile?.limits?.umb === '' || profile?.limits?.umb === null || profile?.limits?.umb === undefined
    ? 0 : Number(profile.limits.umb);
  if (!Number.isFinite(glEach) || glEach <= 0) errors.push('GL each-occurrence limit must be greater than zero');
  if (!Number.isFinite(glAgg) || glAgg <= 0) errors.push('GL aggregate limit must be greater than zero');
  if (!Number.isFinite(umb) || umb < 0) errors.push('umbrella limit must be zero or greater');
  const selected = Array.isArray(profile?.endorsements) ? profile.endorsements : [];
  if (selected.some(id => !CONTRACT_ENDORSEMENTS.has(id))) errors.push('unknown contract endorsement requirement');
  const date = profile?.effectiveDate || null;
  if (date) {
    const parsedDate = /^\\d{4}-\\d{2}-\\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
    if (!parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
      errors.push('contract effective date must be a real date in YYYY-MM-DD format');
    }
  }
  const metadata = {
    basis: 'user_supplied_contract',
    jurisdiction: typeof i?.state === 'string' ? i.state : null,
    jurisdictionApplied: false,
    source: source || null,
    effectiveDate: date
  };
  if (errors.length) return { errors, limits: null, endorsements: [], metadata };
  return {
    errors: [],
    limits: { glEach, glAgg, umb },
    endorsements: [...new Set(selected)].map(id => ({ id })),
    metadata
  };
}

export function build(i) {
  if (i?.contractProfile?.enabled === true) return buildFromContract(i);
  const errors = validate(i);
  const metadata = {
    basis: 'illustrative_example',
    jurisdiction: typeof i?.state === 'string' ? i.state : null,
    jurisdictionApplied: false,
    source: null,
    effectiveDate: null
  };
  if (errors.length) return { errors, limits: null, endorsements: [], metadata };
  const r = TRADES[i.trade]; let b;
  if (i.value === 'a') b = { glEach: 1e6, glAgg: 2e6, umb: 0 };
  else if (i.value === 'b') b = { glEach: 1e6, glAgg: 2e6, umb: 1e6 };
  else if (i.value === 'c') b = { glEach: 2e6, glAgg: 4e6, umb: 2e6 };
  else b = { glEach: 2e6, glAgg: 4e6, umb: 5e6 };
  if (r > 0) b.umb += 1e6;
  if (i.tier === 's') b.umb += 1e6;
  const e = [{id:'ai'},{id:'wos'},{id:'pnc'},{id:'notice'},{id:'wc'}];
  if (b.umb > 0) e.splice(1, 0, {id:'ai_umb'});
  if (i.value === 'c' || i.value === 'd' || r > 0) e.push({id:'co'});
  if (r > 0) e.push({id:'ppa'});
  return { errors: [], limits: b, endorsements: e, metadata };
}
