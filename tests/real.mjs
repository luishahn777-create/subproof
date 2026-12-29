export const REAL = [
  { n:'R1 blank ACORD 25 form (Insureon)', file:'r1-insureon.pdf', exp:'not_compliant' },
  { n:'R2 subcontractor certificate (Fitts & Goodwin)', file:'r2-fittsandgoodwin.pdf', exp:'not_compliant',
    want:{ glEach:1000000, glAgg:2000000, umbEach:2000000, glExp:null, ai:'description_only' } },
  { n:'R3 city certificate plus endorsements (Moreno Valley)', file:'r3-morenovalley.pdf', exp:'not_compliant',
    want:{ glEach:1000000, glAgg:2000000, umbEach:null, glExp:null, ai:'endorsement_attached' },
    check:[['ai','needs_review'],['aiNamesHolder','yes'],['aiPolicyMatch','no']] }
];

export const SOURCES = {
  'r1-insureon.pdf': 'https://www.insureon.com/-/media/pdf-downloads/sample-acord-certificate-of-liability-insurance.pdf',
  'r2-fittsandgoodwin.pdf': 'https://fittsandgoodwin.com/wp-content/uploads/2021/12/Subcontractor-Insurance-Sample.pdf',
  'r3-morenovalley.pdf': 'https://moval.org/departments/media/pdf/SampleInsuranceCertsEndorsements.pdf'
};
