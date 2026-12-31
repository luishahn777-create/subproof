import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const catalog = JSON.parse(await readFile(resolve(ROOT, 'docs/legal-rule-catalog-v1.0.json'), 'utf8'));
const schema = JSON.parse(await readFile(resolve(ROOT, 'docs/schemas/legal-rule-catalog.schema.json'), 'utf8'));

const allowedStatuses = new Set([
  'CONFIRMED', 'INCORRECT', 'OUTDATED', 'INCOMPLETE',
  'UNVERIFIED', 'CONTRACT_DEPENDENT', 'POLICY_DEPENDENT'
]);

assert.equal(catalog.catalog_status, 'RESEARCH_ONLY_NOT_ENABLED');
assert.equal(catalog.catalog_schema, 'docs/schemas/legal-rule-catalog.schema.json');
assert.deepEqual(catalog.safety_policy, {
  coi_is_not_policy: true,
  coi_alone_never_verifies_additional_insured: true,
  coi_alone_never_verifies_waiver_of_subrogation: true,
  uncertain_result: 'NEEDS_HUMAN_REVIEW',
  store_original_pdf_or_ocr_text: false,
  store_only_minimized_findings_and_evidence_metadata: true
});
assert.ok(Array.isArray(catalog.rules) && catalog.rules.length > 0);
assert.ok(Array.isArray(catalog.explicitly_unresolved));

const ids = new Set();
for (const rule of catalog.rules) {
  assert.ok(rule.id && !ids.has(rule.id), `missing or duplicate rule id: ${rule.id}`);
  ids.add(rule.id);
  assert.ok(allowedStatuses.has(rule.status), `unsupported status for ${rule.id}`);
  assert.equal(rule.human_review_required, true, `${rule.id} must require human review`);
  assert.ok(Array.isArray(rule.official_sources));
  for (const source of rule.official_sources) {
    assert.ok(source.startsWith('https://'), `non-HTTPS source in ${rule.id}`);
  }
  for (const key of ['applicability', 'legal_classification', 'validation']) {
    assert.equal(typeof rule[key], 'string', `${rule.id} missing ${key}`);
    assert.ok(rule[key].trim().length > 0, `${rule.id} has empty ${key}`);
  }
  for (const key of ['verified_facts', 'required_evidence', 'limitations']) {
    assert.ok(Array.isArray(rule[key]), `${rule.id} missing array ${key}`);
  }
}
assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
assert.equal(schema.properties.catalog_status.const, 'RESEARCH_ONLY_NOT_ENABLED');
assert.equal(schema.properties.safety_policy.properties.store_original_pdf_or_ocr_text.const, false);
assert.equal(schema.properties.rules.items.properties.human_review_required.const, true);

console.log(`Legal catalog validation: PASS (${catalog.rules.length} research rules; all require human review; no active decisions)`);
