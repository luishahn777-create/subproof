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

export function build(i) {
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
