// M9 Fictional Synthetic-Data Demo Fixtures & Idempotent Local Demo Seeder.
// ALL companies, projects, subcontractors, policies, and certificates below are 100% fictional.
// Strictly restricted to Local Demo Mode (never seeds or writes to a live Firebase workspace).

import { fromText } from '../engine/extract.js';
import { build } from '../engine/requirements.js';
import { run } from '../engine/compare.js';

export const SYNTHETIC_PROJECT_NAME = 'Harborview Clinic Renovation (Synthetic Demo)';

export const SYNTHETIC_CONTRACT_PROFILE = Object.freeze({
  enabled: true,
  source: 'SYNTHETIC MSA § 12.4 — Fictional Pilot Example',
  effectiveDate: '2026-01-01',
  limits: Object.freeze({ glEach: 1000000, glAgg: 2000000, umb: 2000000 }),
  endorsements: Object.freeze(['ai', 'ai_umb', 'wos', 'pnc', 'notice', 'wc'])
});

export const SYNTHETIC_JOB_SETTINGS = Object.freeze({
  state: 'TX',
  trade: 'Roofing',
  value: 'b',
  tier: 'p',
  valueLabel: '$100,000 – $1M',
  tierLabel: 'Tier 1',
  contractProfile: SYNTHETIC_CONTRACT_PROFILE
});

export const SYNTHETIC_SAMPLES = Object.freeze([
  Object.freeze({
    id: 'pinecrest_umb_gap',
    label: 'Pinecrest Roofing Co. (Fictional) — Umbrella limit gap',
    subName: 'Pinecrest Roofing Co. (Fictional)',
    trade: 'Roofing',
    tier: 'p',
    filename: 'SYNTHETIC-pinecrest-roofing-coi.pdf',
    note: 'Fictional certificate with GL meeting contract limits, umbrella below the $2M requirement, and no attached endorsement pages.',
    text: [
      'ACORD 25 (2016/03) CERTIFICATE OF LIABILITY INSURANCE',
      'THIS CERTIFICATE IS A SYNTHETIC FICTIONAL DEMO FIXTURE ONLY',
      'PRODUCER: Meadowbrook Brokerage LLC (Fictional)',
      'INSURED: Pinecrest Roofing Co. (Fictional)',
      'COMMERCIAL GENERAL LIABILITY',
      'POLICY NUMBER: SYN-CGL-100201',
      'POLICY EFF: 01/01/2026 POLICY EXP: 01/01/2029',
      'EACH OCCURRENCE $1,000,000',
      'GENERAL AGGREGATE $2,000,000',
      'UMBRELLA LIAB',
      'POLICY NUMBER: SYN-UMB-100202',
      'POLICY EFF: 01/01/2026 POLICY EXP: 01/01/2029',
      'EACH OCCURRENCE $1,000,000',
      'AGGREGATE $1,000,000',
      'WORKERS COMPENSATION AND EMPLOYERS LIABILITY',
      'POLICY NUMBER: SYN-WC-100203',
      'POLICY EFF: 01/01/2026 POLICY EXP: 01/01/2029',
      'CERTIFICATE HOLDER: Northstar General Contracting (Fictional)'
    ].join('\n')
  }),
  Object.freeze({
    id: 'redwood_ai_review',
    label: 'Redwood Electrical Group (Fictional) — AI checkbox needs review',
    subName: 'Redwood Electrical Group (Fictional)',
    trade: 'Electrical',
    tier: 'p',
    filename: 'SYNTHETIC-redwood-electrical-coi.pdf',
    note: 'Fictional certificate meeting dollar limits with an Additional Insured Y indicator referencing CG 20 10, but no attached endorsement page. Expected verdict: NEEDS HUMAN REVIEW (never verified from a checkbox alone).',
    contractProfile: Object.freeze({
      enabled: true,
      source: 'SYNTHETIC MSA § 12.4(b) — AI Checkbox Review Example',
      effectiveDate: '2026-01-01',
      limits: Object.freeze({ glEach: 1000000, glAgg: 2000000, umb: 2000000 }),
      endorsements: Object.freeze(['ai', 'wc'])
    }),
    text: [
      'ACORD 25 (2016/03) CERTIFICATE OF LIABILITY INSURANCE',
      'THIS CERTIFICATE IS A SYNTHETIC FICTIONAL DEMO FIXTURE ONLY',
      'PRODUCER: Clearview Risk Partners (Fictional)',
      'INSURED: Redwood Electrical Group (Fictional)',
      'COMMERCIAL GENERAL LIABILITY',
      'ADDL INSD: Y  SUBR WVD: Y  CG 20 10',
      'POLICY NUMBER: SYN-CGL-200301',
      'POLICY EFF: 01/01/2026 POLICY EXP: 01/01/2029',
      'EACH OCCURRENCE $1,000,000',
      'GENERAL AGGREGATE $2,000,000',
      'UMBRELLA LIAB',
      'POLICY NUMBER: SYN-UMB-200302',
      'POLICY EFF: 01/01/2026 POLICY EXP: 01/01/2029',
      'EACH OCCURRENCE $2,000,000',
      'AGGREGATE $2,000,000',
      'WORKERS COMPENSATION AND EMPLOYERS LIABILITY',
      'POLICY NUMBER: SYN-WC-200303',
      'POLICY EFF: 01/01/2026 POLICY EXP: 01/01/2029',
      'DESCRIPTION OF OPERATIONS: Additional insured per CG 20 10 attached.',
      'CERTIFICATE HOLDER: Northstar General Contracting (Fictional)'
    ].join('\n')
  }),
  Object.freeze({
    id: 'cobalt_expired',
    label: 'Cobalt Concrete LLC (Fictional) — Expired GL policy',
    subName: 'Cobalt Concrete LLC (Fictional)',
    trade: 'Concrete',
    tier: 's',
    filename: 'SYNTHETIC-cobalt-concrete-coi.pdf',
    note: 'Fictional certificate with an expired GL policy date demonstrating conservative non-compliant detection.',
    text: [
      'ACORD 25 (2016/03) CERTIFICATE OF LIABILITY INSURANCE',
      'THIS CERTIFICATE IS A SYNTHETIC FICTIONAL DEMO FIXTURE ONLY',
      'PRODUCER: Riverstone Insurance Agency (Fictional)',
      'INSURED: Cobalt Concrete LLC (Fictional)',
      'COMMERCIAL GENERAL LIABILITY',
      'POLICY NUMBER: SYN-CGL-300401',
      'POLICY EFF: 01/01/2024 POLICY EXP: 01/01/2025',
      'EACH OCCURRENCE $1,000,000',
      'GENERAL AGGREGATE $2,000,000',
      'WORKERS COMPENSATION AND EMPLOYERS LIABILITY',
      'POLICY NUMBER: SYN-WC-300403',
      'POLICY EFF: 01/01/2024 POLICY EXP: 01/01/2025',
      'CERTIFICATE HOLDER: Northstar General Contracting (Fictional)'
    ].join('\n')
  })
]);

export function getSyntheticSample(sampleId) {
  return SYNTHETIC_SAMPLES.find(s => s.id === sampleId) || SYNTHETIC_SAMPLES[0];
}

export function evaluateSyntheticSample(sampleId, jobOverride = null) {
  const sample = getSyntheticSample(sampleId);
  const profileSource = sample.contractProfile || SYNTHETIC_CONTRACT_PROFILE;
  const job = jobOverride || {
    ...SYNTHETIC_JOB_SETTINGS,
    trade: sample.trade,
    tier: sample.tier,
    contractProfile: {
      ...profileSource,
      limits: { ...profileSource.limits },
      endorsements: [...profileSource.endorsements]
    }
  };
  const req = build({
    state: job.state,
    trade: job.trade,
    value: job.value,
    tier: job.tier,
    contractProfile: job.contractProfile
  });
  const cert = fromText(sample.text);
  const result = run(cert, req, { pageCount: 1, pagesProcessed: 1, truncated: false });
  return {
    sample,
    job,
    result,
    extracted: { pageCount: 1, pagesProcessed: 1, truncated: false, text: sample.text }
  };
}

// Seeds the fictional project, 3 fictional subcontractors, and minimized summaries
// strictly inside Local Demo Mode. Idempotent: repeat calls reuse the existing project.
export async function seedSyntheticDemo(client, tenantId) {
  if (!client || client.mode !== 'demo') {
    throw new Error('Synthetic demo data can only be loaded in Local Demo Mode.');
  }
  if (!tenantId) {
    throw new Error('Workspace is not initialized yet.');
  }

  const existingProjects = await client.listProjects(tenantId);
  let project = existingProjects.find(p => p.name === SYNTHETIC_PROJECT_NAME);
  let seeded = false;

  if (!project) {
    project = await client.createProject(tenantId, {
      name: SYNTHETIC_PROJECT_NAME,
      state: SYNTHETIC_JOB_SETTINGS.state,
      trade: SYNTHETIC_JOB_SETTINGS.trade,
      valueBand: SYNTHETIC_JOB_SETTINGS.value,
      tier: SYNTHETIC_JOB_SETTINGS.tier,
      contractProfile: {
        ...SYNTHETIC_CONTRACT_PROFILE,
        limits: { ...SYNTHETIC_CONTRACT_PROFILE.limits },
        endorsements: [...SYNTHETIC_CONTRACT_PROFILE.endorsements]
      }
    });
    seeded = true;
  }

  // Reconcile each fixture independently so an interrupted first attempt can be retried safely.
  const existingSubs = await client.listSubcontractors(tenantId, project.id);
  const existingSummaries = await client.listAnalysisSummaries(tenantId, {
    pageSize: 50,
    projectIds: [project.id]
  });
  const summaries = existingSummaries?.items || [];
  const subcontractors = [];

  for (const sample of SYNTHETIC_SAMPLES) {
    let sub = existingSubs.find(item => item.name === sample.subName);
    if (!sub) {
      sub = await client.createSubcontractor(tenantId, project.id, {
        name: sample.subName,
        trade: sample.trade,
        tier: sample.tier
      });
      existingSubs.push(sub);
      seeded = true;
    }

    const hasSummary = summaries.some(item => item.subId === sub.id && item.projectId === project.id);
    if (!hasSummary) {
      const evaluated = evaluateSyntheticSample(sample.id);
      const saved = await client.saveAnalysisSummary({
        tenantId,
        projectId: project.id,
        subId: sub.id,
        result: evaluated.result,
        job: evaluated.job,
        pageCount: 1,
        pagesProcessed: 1,
        truncated: false,
        ocrUsed: false,
        ocrConfidence: null
      });
      summaries.push(saved);
      seeded = true;
    }
    subcontractors.push(sub);
  }

  return { project, subcontractors, seeded };
}
