import test from "node:test";
import assert from "node:assert/strict";
import {
  detectInternshipCountry
} from "../../../src/lib/internship-country.ts";

const cases = [
  ["United States", "US", "explicit"],
  ["Toronto, Canada", "CA", "explicit"],
  ["Remote — United States", "US", "explicit"],
  ["Berlin, Germany", "DE", "explicit"],
  ["San Francisco Bay Area", "US", "inferred"],
  ["Frankfurt", "DE", "inferred"],
  ["Seattle", "US", "inferred"],
  ["Bengaluru", "IN", "inferred"],
  ["London", null, "unknown"],
  ["Remote", null, "unknown"],
  ["Remote — Worldwide", null, "unknown"],
  ["US / Canada", null, "unknown"],
  ["Berlin or Toronto", null, "unknown"],
  ["Seattle, Germany", null, "unknown"],
  ["Multiple locations", null, "unknown"],
  ["EMEA", null, "unknown"],
  ["", null, "unknown"],
  [null, null, "unknown"],
];

for (const [location, country, confidence] of cases) {
  test(`Country detection: ${location}`, () => {
    const result = detectInternshipCountry(location);

    assert.equal(result.countryCode, country);
    assert.equal(result.confidence, confidence);
    assert.equal(
      result.evidence,
      country === null ? null : location
    );
  });
}
