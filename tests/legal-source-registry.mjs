import assert from "node:assert/strict";
import fs from "node:fs";

const registry = JSON.parse(fs.readFileSync("docs/legal-source-registry-v1.0.json", "utf8"));
const catalog = JSON.parse(fs.readFileSync("docs/legal-rule-catalog-v1.0.json", "utf8"));
const schema = JSON.parse(fs.readFileSync("docs/schemas/legal-source-registry.schema.json", "utf8"));

assert.equal(registry.registry_status, "RESEARCH_ONLY_NOT_ENABLED");
assert.equal(registry.review_policy.no_automated_legal_conclusion, true);
assert.equal(registry.review_policy.require_human_legal_approval_before_rule_activation, true);
assert.ok(registry.last_registry_updated, "Registry maintenance date is required");
assert.match(registry.registry_note, /not a legal review date/i);
assert.ok(registry.sources.length >= 10);
const ids = registry.sources.map(source => source.id);
assert.equal(new Set(ids).size, ids.length, "Source IDs must be unique");
const ruleIds = new Set(catalog.rules.map(rule => rule.id));
const allowedHosts = new Set([
  "www.acquisition.gov", "acquisition.gov", "statutes.capitol.texas.gov",
  "flrules.org", "www.flsenate.gov", "www.myfloridacfo.com",
  "www.cslb.ca.gov", "www2.cslb.ca.gov", "cslb.ca.gov", "www.cslb.ca.gov", "web.cslb.ca.gov", "leginfo.legislature.ca.gov", "www.nysenate.gov", "nysenate.gov", "www.wcb.ny.gov",
  "apps.wcb.ny.gov", "content.govdelivery.com", "www.ncleg.gov", "www3.ncleg.gov", "reports.oah.state.nc.us", "www.ic.nc.gov", "ic.nc.gov", "documents.ic.nc.gov", "ccms.ic.nc.gov", "sbwc.georgia.gov", "oci.georgia.gov", "georgiacommons.org", "law.justia.com", "www.legis.ga.gov", "legis.ga.gov", "www.ilga.gov", "ilga.gov", "my.ilga.gov", "iwcc.illinois.gov", "labor.illinois.gov", "idoi.illinois.gov", "codes.ohio.gov", "www.bwc.ohio.gov", "www.ohioattorneygeneral.gov", "info.bwc.ohio.gov", "dam.assets.ohio.gov"
]);
const reviewedFederalIds = new Set(["US-FAR-28-307", "US-FAR-28-307-2", "US-FAR-28-310", "US-FAR-52-228-5"]);
const reviewedTexasIds = new Set(["TX-INS-CH1811", "TX-LAB-CH406"]);
const reviewedFloridaIds = new Set(["FL-STAT-44010", "FL-STAT-440094", "FL-STAT-44002", "FL-STAT-44005", "FL-CFO-COVERAGE", "FL-CFO-WC-FAQ", "FL-CFO-EXEMPT-CONSTRUCTION", "FL-CFO-RECIPROCITY-LIST"]);
const reviewedCaliforniaIds = new Set(["CA-CSLB-WC", "CA-CSLB-13L50", "CA-BPC-7125", "CA-BPC-7125-1", "CA-BPC-7125-2", "CA-BPC-7125-4", "CA-BPC-7125-5", "CA-BPC-7125-6", "CA-BPC-7125-7", "CA-LAB-3600-5", "CA-CSLB-LAWBOOK-2026", "CA-CSLB-CLASS-DESCRIPTIONS", "CA-CSLB-SB291-REPORT", "CA-CSLB-ONLINE-EXEMPTION"]);
const reviewedNewYorkIds = new Set(["NY-WCB-DB-PERMIT", "NY-WCB-WC-PERMIT", "NY-WCB-CE200", "NY-WCL-57", "NY-WCL-220", "NY-WCL-202", "NY-WCL-2", "NY-LAB-861-C", "NY-WCB-C105", "NY-WCB-DB120", "NY-WCB-WC-COVERAGE", "NY-WCB-DB-COVERAGE", "NY-WCB-OUT-OF-STATE", "NY-WCB-FAIR-PLAY", "NY-WCB-VIOLATIONS", "NY-WCB-2026-BULLETIN"]);
const reviewedNorthCarolinaIds = new Set(["NC-GS-97-19", "NC-GS-97-2", "NC-GS-97-13", "NC-GS-97-93", "NC-ADMIN-11NCAC-23A-0301", "NC-ADMIN-23A-0301-2027-READOPTION", "NCIC-COVERAGE-SEARCH", "NCIC-BULLETIN", "NCIC-FAQ", "NCIC-ROBERTSON-CASE"]);
const reviewedGeorgiaIds = new Set(["GA-SBWC-EMPLOYER", "GA-SBWC-FAQ", "GA-SBWC-WC10", "GA-SBWC-FORMS", "GA-OCI-COI-VERIFY", "GA-SBWC-PORTAL", "GA-SBWC-SELF-INSURANCE", "GA-OCGA-34-9-8-MIRROR", "GA-OCGA-34-9-2-MIRROR", "GA-OCGA-34-9-2-1-MIRROR", "GA-OCGA-34-9-124-MIRROR", "GA-SBWC-CLAIMS-MANUAL", "GA-LEGISLATURE-2025-SUPP"]);
const reviewedIllinoisIds = new Set(["IL-WCA-1", "IL-WCA-3", "IL-WCA-4", "IL-ECA-10", "IL-ADMIN-56-240", "IL-IWCC-COVERAGE-SEARCH", "IL-IWCC-INSURANCE-ABOUT", "IL-IDOL-ECA-FAQ", "IL-IDOL-ECA-OVERVIEW", "IL-DOI-BULLETIN-2025-22", "IL-IWCC-HANDBOOK", "IL-IDOL-ECA-POSTER"]);
const reviewedOhioIds = new Set(["OH-ORC-4123-01", "OH-ORC-4123-35", "OH-ORC-4123-79", "OH-ORC-4123-83", "OH-ORC-3938", "OH-BWC-EMPLOYER-LOOKUP", "OH-BWC-CERTIFICATE-SAMPLE", "OH-BWC-MANAGING-COVERAGE", "OH-AG-FAQ"]);
const linkOnlyRuleIds = new Set(["FL-RULE-69L-6-032", "FL-RULE-69L-6-032-TEXT", "FL-RULE-69L-6-019"]);
for (const source of registry.sources) {
  const url = new URL(source.url);
  assert.equal(url.protocol, "https:");
  assert.ok(allowedHosts.has(url.hostname), `Unexpected source host: ${url.hostname}`);
  assert.equal(source.review_state, "LINKED_NOT_FULL_TEXT_VALIDATED");
  assert.ok(source.supports.length > 0);
  for (const ruleId of source.supports) assert.ok(ruleIds.has(ruleId), `Unknown rule reference: ${ruleId}`);
  assert.ok(source.review_interval_days > 0);
  if (reviewedFederalIds.has(source.id) || reviewedTexasIds.has(source.id) || reviewedFloridaIds.has(source.id) || reviewedCaliforniaIds.has(source.id) || reviewedNewYorkIds.has(source.id) || reviewedNorthCarolinaIds.has(source.id) || reviewedGeorgiaIds.has(source.id) || reviewedIllinoisIds.has(source.id) || reviewedOhioIds.has(source.id)) {
    assert.equal(source.last_link_check_date, "2027-01-01");
    assert.equal(source.last_text_review_date, "2027-01-01");
    assert.ok(source.pinpoint_citation);
    assert.ok(source.reviewer?.includes("not qualified legal counsel"));
    assert.ok(source.next_review_due);
    assert.deepEqual(source.review_events.map(event => event.event_type), ["LINK_CHECK", "TEXT_REVIEW"]);
    assert.ok(source.review_events.every(event => event.date === "2027-01-01" && event.reviewer));
    if (source.id === "TX-INS-CH1811") assert.equal(source.effective_date, "2011-09-01");
    if (source.id === "TX-LAB-CH406") assert.equal(source.effective_date, null, "Do not collapse different section amendment dates into one chapter date");
    if (source.id === "FL-STAT-440094") assert.equal(source.effective_date, "2011-07-01");
    if (source.id === "CA-BPC-7125-2") assert.equal(source.effective_date, "2003-01-01");
    if (source.id === "CA-BPC-7125-4") assert.equal(source.effective_date, "2026-01-01");
    if (source.id === "CA-BPC-7125-5") assert.equal(source.effective_date, "2012-01-01");
    if (source.id === "CA-BPC-7125-6") assert.equal(source.effective_date, "2024-07-01");
    if (source.id === "CA-BPC-7125-7") assert.equal(source.effective_date, "2026-01-01");
    if (source.id === "CA-LAB-3600-5") assert.equal(source.effective_date, null, "Do not collapse multiple amendment dates into one section effective date");
  } else if (linkOnlyRuleIds.has(source.id)) {
    assert.equal(source.last_link_check_date, "2027-01-01");
    assert.equal(source.last_text_review_date, null, "Do not claim official operative rule text review when only rule metadata was available");
    assert.equal(source.reviewer, null);
    assert.equal(source.next_review_due, null);
    assert.deepEqual(source.review_events.map(event => event.event_type), ["LINK_CHECK"]);
    assert.match(source.notes, /operative (?:text|subsections)/i, "Explain that the official page did not expose operative rule text");
  } else {
    assert.equal(source.last_link_check_date, null, "Do not claim a link check that has not been performed");
    assert.equal(source.last_text_review_date, null, "Do not claim full-text review that has not been performed");
    assert.equal(source.effective_date, null);
    assert.equal(source.pinpoint_citation, null);
    assert.equal(source.reviewer, null);
    assert.equal(source.next_review_due, null);
    assert.deepEqual(source.review_events, []);
  }
}
assert.ok(registry.excluded_sources.some(item => item.topic.includes("ISO") && item.status === "UNVERIFIED"));
assert.ok(registry.excluded_sources.some(item => item.topic.includes("Texas anti-indemnity") && item.status === "UNVERIFIED"));
assert.equal(schema.properties.registry_status.const, "RESEARCH_ONLY_NOT_ENABLED");
assert.equal(schema.properties.sources.items.properties.review_state.const, "LINKED_NOT_FULL_TEXT_VALIDATED");
assert.ok(registry.sources.filter(source => source.id.startsWith("US-FAR-")).length >= 4);
assert.ok(registry.sources.filter(source => source.source_type === "SECONDARY_LEGAL_REPRODUCTION").every(source => /secondary/i.test(source.notes)), "Secondary legal reproductions must be clearly labeled and not treated as official primary sources");
assert.ok(registry.sources.filter(source => source.jurisdiction === "TX" && source.last_text_review_date === "2027-01-01").length >= 2);
assert.ok(catalog.rules.some(rule => rule.id === "TX-LAB-406096-PUBLIC-CONSTRUCTION-001"));
assert.ok(catalog.rules.find(rule => rule.id === "TX-INS-CH1811-COI-001").verified_facts.some(fact => fact.includes("§1811.154")));
assert.ok(catalog.rules.find(rule => rule.id === "FL-WC-SUBCONTRACTOR-EVIDENCE-001").status === "INCOMPLETE");
assert.ok(catalog.rules.find(rule => rule.id === "FL-WC-SUBCONTRACTOR-EVIDENCE-001").verified_facts.some(fact => fact.includes("10 consecutive days OR no more than 25 total days")));
assert.ok(catalog.rules.find(rule => rule.id === "FL-WC-SUBCONTRACTOR-EVIDENCE-001").limitations.some(fact => fact.includes("may be outdated")));
assert.ok(catalog.rules.find(rule => rule.id === "CA-CSLB-WC-CLASS-001").status === "INCOMPLETE");
assert.ok(catalog.rules.find(rule => rule.id === "CA-CSLB-WC-CLASS-001").verified_facts.some(fact => fact.includes("D-49") && fact.includes("C-49")));
assert.ok(catalog.rules.find(rule => rule.id === "CA-CSLB-WC-CLASS-001").limitations.some(fact => fact.includes("proposals, not current law")));
assert.ok(catalog.rules.find(rule => rule.id === "CA-CSLB-WC-CLASS-001").limitations.some(fact => fact.includes("Form 13L-50 contains an internal instruction conflict")));
assert.ok(catalog.rules.find(rule => rule.id === "CA-CSLB-WC-CLASS-001").limitations.some(fact => fact.includes("Deadline conflict")));
assert.ok(catalog.rules.find(rule => rule.id === "CA-CSLB-WC-CLASS-001").verified_facts.some(fact => fact.includes("operative 2028-01-01")));
assert.ok(catalog.rules.find(rule => rule.id === "CA-CSLB-WC-PENALTIES-001").verified_facts.some(fact => fact.includes("$10,000")));
assert.ok(catalog.rules.find(rule => rule.id === "CA-CSLB-WC-CLASS-CODES-001").verified_facts.some(fact => fact.includes("not required to verify")));
assert.ok(catalog.rules.find(rule => rule.id === "NY-PUBLIC-AGENCY-PROOF-001").status === "INCOMPLETE");
assert.ok(catalog.rules.find(rule => rule.id === "NY-PUBLIC-AGENCY-PROOF-001").verified_facts.some(fact => fact.includes("SIG-105.2")));
assert.ok(catalog.rules.find(rule => rule.id === "NY-DB-PFL-30DAY-001").verified_facts.some(fact => fact.includes("30 days need not be consecutive")));
assert.ok(catalog.rules.find(rule => rule.id === "NY-CONSTRUCTION-FAIR-PLAY-001").verified_facts.some(fact => fact.includes("twelve statutory factors")));
assert.ok(catalog.rules.find(rule => rule.id === "NY-CE200-ELIGIBILITY-001").status === "INCOMPLETE");
assert.ok(catalog.rules.find(rule => rule.id === "NY-OUT-OF-STATE-3C-001").verified_facts.some(fact => fact.includes("not more than once per month")));
assert.ok(catalog.rules.find(rule => rule.id === "NC-WC-9719-CERTIFICATE-001").status === "CONFIRMED");
assert.ok(catalog.rules.find(rule => rule.id === "NC-WC-9719-CERTIFICATE-001").verified_facts.some(fact => fact.includes("specified term")));
assert.ok(catalog.rules.find(rule => rule.id === "NC-WC-9719-CERTIFICATE-001").verified_facts.some(fact => fact.includes("24 hours")));
assert.ok(catalog.rules.find(rule => rule.id === "NC-WC-9719-CERTIFICATE-001").limitations.some(fact => fact.includes("Never invent a 30-day certificate expiry")));
assert.ok(catalog.rules.find(rule => rule.id === "NC-WC-THREE-EMPLOYEE-001").verified_facts.some(fact => fact.includes("three or more employees")));
assert.ok(catalog.rules.find(rule => rule.id === "NC-WC-COVERAGE-SEARCH-001").verified_facts.some(fact => fact.includes("not proof")));
assert.ok(catalog.rules.find(rule => rule.id === "NC-WC-COVERAGE-SEARCH-001").verified_facts.some(fact => fact.includes("last 30 days")));
assert.ok(catalog.rules.find(rule => rule.id === "GA-WC-STATUTORY-EMPLOYER-001").status === "INCOMPLETE");
assert.ok(catalog.rules.find(rule => rule.id === "GA-WC-STATUTORY-EMPLOYER-001").verified_facts.some(fact => fact.includes("subject matter of the contract")));
assert.ok(catalog.rules.find(rule => rule.id === "GA-WC-THREE-EMPLOYEE-001").verified_facts.some(fact => fact.includes("three or more persons")));
assert.ok(catalog.rules.find(rule => rule.id === "GA-WC-WC10-EXEMPTION-001").verified_facts.some(fact => fact.includes("not a waiver")));
assert.ok(catalog.rules.find(rule => rule.id === "GA-WC-COI-VERIFICATION-001").verified_facts.some(fact => fact.includes("strongly recommends")));
assert.ok(catalog.rules.find(rule => rule.id === "GA-WC-SELF-INSURANCE-001").verified_facts.some(fact => fact.includes("$250,000")));
assert.ok(catalog.rules.find(rule => rule.id === "OH-WC-COVERAGE-REQUIREMENTS-001").verified_facts.some(fact => fact.includes("one or more employees")));
assert.ok(catalog.rules.find(rule => rule.id === "OH-WC-20-FACTOR-001").verified_facts.some(fact => fact.includes("at least ten of the twenty")));
assert.ok(catalog.rules.find(rule => rule.id === "OH-WC-STATUTORY-EMPLOYER-001").verified_facts.some(fact => fact.includes("failed to pay required premiums")));
assert.ok(catalog.rules.find(rule => rule.id === "OH-WC-SUBCONTRACTOR-PREMIUM-001").verified_facts.some(fact => fact.includes("unpaid premium")));
assert.ok(catalog.rules.find(rule => rule.id === "OH-WC-PROJECT-SELF-INSURANCE-001").verified_facts.some(fact => fact.includes("$100 million")));
assert.ok(catalog.rules.find(rule => rule.id === "OH-WC-CERTIFICATE-OF-COVERAGE-001").verified_facts.some(fact => fact.includes("contingent on continued payment")));
assert.ok(catalog.rules.find(rule => rule.id === "OH-WC-COVERAGE-SEARCH-001").verified_facts.some(fact => fact.includes("payment reporting schedules")));
assert.ok(catalog.rules.find(rule => rule.id === "OH-WC-COI-3938-001").verified_facts.some(fact => fact.includes("not a policy")));
assert.ok(catalog.rules.find(rule => rule.id === "OH-WC-CONTRACTOR-ENFORCEMENT-001").verified_facts.some(fact => fact.includes("nine consecutive months")));
assert.ok(catalog.rules.find(rule => rule.id === "IL-WC-STATUTORY-EMPLOYER-001").status === "CONFIRMED");
assert.ok(catalog.rules.find(rule => rule.id === "IL-WC-STATUTORY-EMPLOYER-001").verified_facts.some(fact => fact.includes("does not prescribe a certificate of insurance form")));
assert.ok(catalog.rules.find(rule => rule.id === "IL-WC-EMPLOYEE-CLASSIFICATION-001").verified_facts.some(fact => fact.includes("all twelve statutory factors")));
assert.ok(catalog.rules.find(rule => rule.id === "IL-WC-COVERAGE-REQUIREMENTS-001").verified_facts.some(fact => fact.includes("no three-employee threshold")));
assert.ok(catalog.rules.find(rule => rule.id === "IL-WC-CERTIFICATE-TO-COMMISSION-001").verified_facts.some(fact => fact.includes("within five days")));
assert.ok(catalog.rules.find(rule => rule.id === "IL-WC-OUT-OF-STATE-3A-3C-001").status === "INCOMPLETE");
assert.ok(catalog.rules.find(rule => rule.id === "IL-WC-COVERAGE-SEARCH-001").verified_facts.some(fact => fact.includes("self-insurance pools")));
assert.ok(catalog.rules.find(rule => rule.id === "IL-WC-CONSTRUCTION-SITUS-PREMIUM-001").verified_facts.some(fact => fact.includes("$50,000")));
assert.ok(catalog.rules.find(rule => rule.id === "IL-WC-ENFORCEMENT-001").verified_facts.some(fact => fact.includes("$2,500")));
assert.equal(schema.properties.sources.items.properties.last_text_review_date.type.includes("null"), true);
assert.equal(schema.properties.review_policy.properties.require_human_legal_approval_before_rule_activation.const, true);
assert.ok(schema.properties.sources.items.properties.source_type.enum.includes("SECONDARY_LEGAL_REPRODUCTION"));
assert.ok(schema.properties.sources.items.properties.source_type.enum.includes("CASE_LAW"));
assert.equal(registry.sources.find(source => source.id === "NCIC-ROBERTSON-CASE").source_type, "CASE_LAW");
assert.ok(registry.sources.filter(source => source.source_type === "SECONDARY_LEGAL_REPRODUCTION").every(source => /secondary/i.test(source.notes)), "Secondary legal reproductions must be clearly labeled and not treated as official primary sources");
console.log(`M5 source review queue: ${registry.sources.length} sources; review metadata, Florida reciprocity safeguards and human-review boundaries passed.`);
