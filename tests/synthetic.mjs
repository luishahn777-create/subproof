const base = o => {
  const L = ['CERTIFICATE OF LIABILITY INSURANCE','DATE (MM/DD/YYYY): 03/14/2026','PRODUCER: Harbor Risk Partners, Tampa FL',
    'INSURED: ' + (o.insured || 'Ridgeline Roofing LLC, Tampa FL'),'INSURER(S) AFFORDING COVERAGE',
    'INSURER A: Sentinel Casualty Insurance Company','COVERAGES','GENERAL LIABILITY','POLICY NUMBER: ' + (o.glPol || 'GL-4471902'),
    'EACH OCCURRENCE: $' + (o.glEach || '1,000,000'),'GENERAL AGGREGATE: $' + (o.glAgg || '2,000,000'),
    'GENERAL AGGREGATE IS PER PROJECT','CANCELLATION: 30 DAYS NOTICE'];
  if (o.ai !== false) L.push('ADDITIONAL INSURED: Y' + (o.form === false ? '' : '  (Form CG 20 10 04/13)'));
  L.push('WAIVER OF SUBROGATION: Y','PRIMARY AND NON-CONTRIBUTORY: Y','COMPLETED OPERATIONS: Y','EXPIRATION: ' + (o.glExp || '03/14/2027'));
  if (o.umb !== null) L.push('UMBRELLA / EXCESS LIABILITY','EACH OCCURRENCE: $' + (o.umb || '2,000,000'),'ADDITIONAL INSURED: Y','EXPIRATION: 03/14/2027');
  if (o.wc !== 'absent') L.push('WORKERS COMPENSATION', o.wc === 'exempt' ? 'EXEMPT: SOLE PROPRIETOR' : 'STATUTORY: Y','EXPIRATION: 03/14/2027');
  L.push('CERTIFICATE HOLDER: ' + (o.holder || 'Bayshore Development Group LLC'));
  if (o.desc) L.push('DESCRIPTION OF OPERATIONS: ' + o.desc);
  if (o.endo) L.push(o.endo);
  return L.join('\n');
};

const endo = (name, pol) => ['--- PAGE 2 ---','THIS ENDORSEMENT CHANGES THE POLICY. PLEASE READ IT CAREFULLY.',
  'ADDITIONAL INSURED - OWNERS, LEASES OR CONTRACTORS - SCHEDULED PERSON OR ORGANIZATION','SCHEDULE',
  'Name Of Additional Insured Person(s) Or Organization(s): ' + name,
  pol ? 'ATTACHED TO AND FORMING A PART OF POLICY NO: ' + pol : ''].join('\n');

export const NOW_FOR_TESTS = new Date('2026-12-28T00:00:00Z');

export const SYNTH = [
  { n:'G1 article quoting COI language', exp:'not_a_certificate', txt:'Why brokers keep asking for a certificate of liability insurance\nAn ACORD 25 is the form most insurers use. The insurer signs it, the policy number goes in the middle column, and the general liability limits are listed at the right.' },
  { n:'G2 broker invoice with policy number', exp:'not_a_certificate', txt:'INVOICE\nFrom: Sentinel Casualty\nCertificate of Liability Insurance reissue fee\nPolicy number: GL-4471902\nInsurer: Sentinel\nAmount: 25.00' },
  { n:'G3 policy declarations page', exp:'not_a_certificate', txt:'POLICY DECLARATIONS\nNamed insured: Ridgeline Roofing LLC\nINSURER: Sentinel\nPOLICY NUMBER: GL-4471902\nGENERAL LIABILITY\nEACH OCCURRENCE $1,000,000\nGENERAL AGGREGATE $2,000,000' },
  { n:'G4 plain invoice', exp:'not_a_certificate', txt:'INVOICE\nInvoice no. 2041\nTotal due 2948.73' },
  { n:'G5 resume', exp:'not_a_certificate', txt:'CURRICULUM VITAE\nSara Whitfield\nSite engineer\nEXPERIENCE\n2019-2026 Field engineer' },

  { n:'L1 minimal certificate, no ACORD line', exp:'not_compliant', txt:'CERTIFICATE OF LIABILITY INSURANCE\nDATE 03/14/2026\nINSURED: Ridgeline Roofing LLC\nGENERAL LIABILITY\nEACH OCCURRENCE: $1,000,000\nGENERAL AGGREGATE: $2,000,000\nEXPIRATION: 03/14/2027\nCERTIFICATE HOLDER: Bayshore Development Group LLC' },
  { n:'L2 lowercase, values before labels', exp:'not_compliant', txt:'certificate of liability insurance\ndate 03/14/2026\ninsured: Ridgeline Roofing LLC\n$1,000,000 each occurrence\n$2,000,000 general aggregate\nexpiration 03/14/2027\ncertificate holder: Bayshore Development Group LLC' },
  { n:'L3 certificate behind a cover page', exp:'not_compliant', txt:'COVER PAGE\n--- PAGE 2 ---\nCERTIFICATE OF LIABILITY INSURANCE\nDATE 03/14/2026\nINSURED: Ridgeline Roofing LLC\nINSURER A: Sentinel\nGENERAL LIABILITY\nEACH OCCURRENCE: $1,000,000\nGENERAL AGGREGATE: $2,000,000\nEXPIRATION: 03/14/2027\nCERTIFICATE HOLDER: Bayshore Development Group LLC' },

  { n:'E1 names holder and policy matches', exp:'needs_review', txt:base({ endo: endo('Bayshore Development Group LLC','GL-4471902') }),
    want:{ aiNamesHolder:'yes', aiPolicyMatch:'yes' }, check:[['ai','needs_review']] },
  { n:'E2 names a different organisation', exp:'needs_review', txt:base({ endo: endo('Northgate Framing Inc','GL-4471902') }),
    want:{ aiNamesHolder:'no' }, check:[['ai','needs_review']] },
  { n:'E3 names holder, no policy number', exp:'needs_review', txt:base({ endo: endo('Bayshore Development Group LLC', null) }),
    want:{ aiPolicyMatch:'no' }, check:[['ai','needs_review']] },
  { n:'E4 Y plus form, no endorsement page', exp:'needs_review', txt:base({}), check:[['ai','needs_review']] },
  { n:'E5 suffix differs, Inc vs LLC', exp:'needs_review', txt:base({ endo: endo('Bayshore Development Group Inc', null) }),
    want:{ aiNamesHolder:'yes' } },
  { n:'E6 same first word, different company', exp:'needs_review', txt:base({ endo: endo('Bayshore Builders LLC','GL-4471902') }),
    want:{ aiNamesHolder:'no' }, check:[['ai','needs_review']] },
  { n:'E7 holder plus extra geography', exp:'needs_review', txt:base({ endo: endo('Bayshore Development Group of Texas LLC', null) }),
    want:{ aiNamesHolder:'yes' } },
  { n:'E8 single foreign token only', exp:'needs_review', txt:base({ endo: endo('Northgate','GL-4471902') }),
    want:{ aiNamesHolder:'no' } },

  { n:'A1 Y flag, no form number', exp:'needs_review', txt:base({ form:false }) },
  { n:'A2 see attached, nothing attached', exp:'needs_review', txt:base({ ai:false, desc:'Additional insured, see attached' }) },

  { n:'D1 impossible date 02/31/2027', exp:'needs_review', txt:base({ glExp:'02/31/2027' }),
    check:[['glExp','needs_review']], dateErrors:[{ field:'glExp', error:'day out of range for month' }] },
  { n:'D2 unsupported format 2027-03-14', exp:'needs_review', txt:base({ glExp:'2027-03-14' }),
    check:[['glExp','needs_review']], dateErrors:[{ field:'glExp', error:'unsupported format' }] },
  { n:'D3 two-digit year 03/14/27', exp:'needs_review', txt:base({ glExp:'03/14/27' }) },

  { n:'Q1 unknown trade', exp:'invalid_requirements', txt:base({}), trade:'Landscaping', expectReqErrors:true },
  { n:'Q2 unknown contract value', exp:'invalid_requirements', txt:base({}), val:'z', expectReqErrors:true },
  { n:'Q3 unknown tier', exp:'invalid_requirements', txt:base({}), tier:'x', expectReqErrors:true },

  { n:'S1 expired', exp:'not_compliant', txt:base({ glExp:'03/14/2025' }) },
  { n:'S2 limits below requirement', exp:'not_compliant', txt:base({ glEach:'500,000', glAgg:'1,000,000' }) },
  { n:'S3 wrong named insured', exp:'needs_review', txt:base({ insured:'Northgate Framing Inc, Tampa FL' }),
    want:{ namedInsured:'Northgate Framing Inc, Tampa FL' } },
  { n:'S4 umbrella below requirement', exp:'not_compliant', txt:base({ umb:'500,000' }) },
  { n:'S5 blanket ambiguity', exp:'needs_review', txt:base({ ai:false, desc:'blanket additional insured applies' }) },
  { n:'S6 sparse certificate', exp:'not_compliant', txt:'CERTIFICATE OF LIABILITY INSURANCE\nINSURED: Ridgeline Roofing LLC\nGENERAL LIABILITY\nEACH OCCURRENCE: $1,000,000' },
  { n:'S7 no workers compensation section', exp:'not_compliant', txt:base({ wc:'absent' }) }
];
