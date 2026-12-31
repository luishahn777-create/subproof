import assert from "node:assert/strict";
import fs from "node:fs";

const registry = JSON.parse(fs.readFileSync("docs/legal-source-registry-v1.0.json", "utf8"));
const catalog = JSON.parse(fs.readFileSync("docs/legal-rule-catalog-v1.0.json", "utf8"));
const schema = JSON.parse(fs.readFileSync("docs/schemas/legal-source-registry.schema.json", "utf8"));

assert.equal(registry.registry_status, "RESEARCH_ONLY_NOT_ENABLED");
assert.equal(registry.review_policy.no_automated_legal_conclusion, true);
assert.equal(registry.review_policy.require_human_legal_approval_before_rule_activation, true);
assert.ok(registry.sources.length >= 10, "Expected official source registry coverage for current jurisdictions");
const ids = registry.sources.map(source => source.id);
assert.equal(new Set(ids).size, ids.length, "Source IDs must be unique");
const ruleIds = new Set(catalog.rules.map(rule => rule.id));
const allowedHosts = new Set([
  "www.acquisition.gov", "acquisition.gov", "statutes.capitol.texas.gov",
  "flrules.org", "www.myfloridacfo.com", "www.cslb.ca.gov", "www2.cslb.ca.gov",
  "www.wcb.ny.gov", "apps.wcb.ny.gov", "www.ncleg.gov"
]);
for (const source of registry.sources) {
  const url = new URL(source.url);
  assert.equal(url.protocol, "https:");
  assert.ok(allowedHosts.has(url.hostname), `Unexpected source host: ${url.hostname}`);
  assert.equal(source.review_state, "LINKED_NOT_FULL_TEXT_VALIDATED");
  assert.ok(source.supports.length > 0);
  for (const ruleId of source.supports) assert.ok(ruleIds.has(ruleId), `Unknown rule reference: ${ruleId}`);
  assert.ok(source.review_interval_days > 0);
}
assert.ok(registry.excluded_sources.some(item => item.topic.includes("ISO") && item.status === "UNVERIFIED"));
assert.ok(registry.excluded_sources.some(item => item.topic.includes("Texas anti-indemnity") && item.status === "UNVERIFIED"));
assert.equal(schema.properties.registry_status.const, "RESEARCH_ONLY_NOT_ENABLED");
assert.equal(schema.properties.sources.items.properties.review_state.const, "LINKED_NOT_FULL_TEXT_VALIDATED");
assert.equal(schema.properties.review_policy.properties.require_human_legal_approval_before_rule_activation.const, true);
console.log(`M5 source registry: ${registry.sources.length} official source records; IDs, HTTPS hosts, rule links and human-review safeguards passed.`);
