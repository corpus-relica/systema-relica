import { FactSchema, FactTripleMessageSchema } from "../archivist";

/**
 * #1451: a fact's start of validity (Gellish column 9, `effective_from`) and
 * its date of latest change (column 10, `latest_update`) may be missing, so
 * the wire takes null for both, as well as ISO text or nothing.
 */
describe("Fact start and latest-update dates (#1451)", () => {
  const fact = {
    fact_uid: "2000000001",
    lh_object_uid: "1000000001",
    rel_type_uid: "1225",
    rh_object_uid: "730044",
  };
  const triple = {
    lh_object_uid: "1000000001",
    rel_type_uid: "1225",
    rh_object_uid: "730044",
  };

  it("FactSchema accepts null effective_from and latest_update", () => {
    const parsed = FactSchema.parse({
      ...fact,
      effective_from: null,
      latest_update: null,
    });
    expect(parsed.effective_from).toBeNull();
    expect(parsed.latest_update).toBeNull();
  });

  it("FactTripleMessageSchema accepts null effective_from and latest_update", () => {
    const parsed = FactTripleMessageSchema.parse({
      ...triple,
      effective_from: null,
      latest_update: null,
    });
    expect(parsed.effective_from).toBeNull();
    expect(parsed.latest_update).toBeNull();
  });

  it("still accepts ISO text and absence", () => {
    const iso = "2026-11-29T22:00:00.000Z";
    expect(
      FactSchema.parse({ ...fact, effective_from: iso, latest_update: iso })
        .effective_from,
    ).toBe(iso);
    expect(FactSchema.parse(fact).effective_from).toBeUndefined();
    expect(
      FactTripleMessageSchema.parse({ ...triple, latest_update: iso })
        .latest_update,
    ).toBe(iso);
    expect(
      FactTripleMessageSchema.parse(triple).effective_from,
    ).toBeUndefined();
  });
});
