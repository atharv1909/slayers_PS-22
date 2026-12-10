import { describe, expect, it } from "vitest";
import { loadValidatedMockBundle } from "./mockData";
import { assertLakshmiRankOne, sortCasesByTriage } from "./priority";

describe("UI Triage Priority Regression", () => {
  it("validates gold queue fixture with zero schema errors and puts Lakshmi R. at Rank 1", () => {
    const bundle = loadValidatedMockBundle(Date.now());
    expect(bundle.schemaErrors).toEqual([]);
    const sorted = sortCasesByTriage(bundle.cases, bundle.config, Date.now());
    const check = assertLakshmiRankOne(sorted);
    expect(check.ok).toBe(true);
    expect(sorted[0].customer.display_name).toBe("Lakshmi R.");
  });
});
