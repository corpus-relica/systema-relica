import { FactsResyncedEventSchema } from "../change-events";
import { FactEvents } from "../facts";
import { FactsTouchedPayloadSchema, TouchedActions } from "../touched";

describe("facts:touched contract (#951)", () => {
  it("names the action and the event", () => {
    expect(TouchedActions.FACTS_TOUCHED).toBe("facts:touched");
    expect(FactEvents.RESYNCED).toBe("fact:resynced");
  });

  it("takes fact UIDs, entity UIDs or both", () => {
    expect(
      FactsTouchedPayloadSchema.safeParse({ factUids: ["2000000001"] }).success,
    ).toBe(true);
    expect(
      FactsTouchedPayloadSchema.safeParse({ entityUids: ["1900983559"] })
        .success,
    ).toBe(true);
    expect(
      FactsTouchedPayloadSchema.safeParse({
        factUids: ["1"],
        entityUids: ["2"],
      }).success,
    ).toBe(true);
  });

  it("refuses a payload naming nothing, or UIDs that aren't UIDs as text", () => {
    expect(FactsTouchedPayloadSchema.safeParse({}).success).toBe(false);
    expect(FactsTouchedPayloadSchema.safeParse({ factUids: [] }).success).toBe(
      false,
    );
    expect(FactsTouchedPayloadSchema.safeParse({ factUids: [0] }).success).toBe(
      false,
    );
    expect(
      FactsTouchedPayloadSchema.safeParse({ entityUids: [7] }).success,
    ).toBe(false);
    expect(
      FactsTouchedPayloadSchema.safeParse({ entityUids: ["0"] }).success,
    ).toBe(false);
  });

  it("reads a resync's rows and missing fact UIDs as text (#26)", () => {
    const event = FactsResyncedEventSchema.parse({
      facts: [
        {
          fact_uid: "2000000001",
          lh_object_uid: "1900983559",
          rel_type_uid: "1146",
          rh_object_uid: "730044",
          full_definition: "is a physical object that rolls",
        },
      ],
      missing: ["2000000002"],
    });
    expect(event.facts[0].fact_uid).toBe("2000000001");
    expect(event.facts[0].full_definition).toBe(
      "is a physical object that rolls",
    );
    expect(event.missing).toEqual(["2000000002"]);
  });
});
