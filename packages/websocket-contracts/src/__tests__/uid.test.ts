import { z } from "zod";
import {
  type Fact,
  MAX_DIGIT_UID,
  MODELLING_PAYLOAD_SCHEMAS,
  type Uid,
  uidSchema,
} from "@relica/types";
import { FactSchema } from "../services/archivist/facts";

// What a UID is on the wire (#26): digits, or # and a number, always text.
describe("uidSchema", () => {
  it.each([
    ["a library UID", "730000"],
    ["a one-digit UID", "1"],
    ["a Relica UID", "1000000000"],
    ["the largest digit UID", MAX_DIGIT_UID],
    ["a # integer", "#34"],
    ["a negative # number", "#-12"],
    ["a # number with an exponent", "#34E-1"],
    ["a # number with trailing zeros", "#340E-2"],
    ["a # zero with a decimal", "#0E-1"],
  ])("accepts %s", (_label, value) => {
    expect(uidSchema.safeParse(value).success).toBe(true);
  });

  it.each([
    ["a number", 730000],
    ["zero", "0"],
    ["a leading zero", "0730000"],
    ["a digit UID past the largest", "9007199254740992"],
    ["seventeen digits", "12345678901234567"],
    ["a negative digit UID", "-1"],
    ["a fraction", "1.5"],
    ["empty text", ""],
    ["padded text", " 730000"],
    ["a name", "physical object"],
    ["a prefixed UID", "logic:12"],
    ["a bare #", "#"],
    ["a # fraction", "#3.4"],
    ["a lower-case exponent", "#34e-1"],
    ["a # number with a positive exponent", "#1E+6"],
    ["a # number with a leading zero", "#007"],
    ["a # negative zero", "#-0"],
    ["a # exponent with a leading zero", "#3E-01"],
    ["null", null],
  ])("refuses %s", (_label, value) => {
    expect(uidSchema.safeParse(value).success).toBe(false);
  });
});

// A form's pick is a UID or null while empty; never 0 and never a name.
describe("a modelling payload's picks", () => {
  const binaryFact = {
    modelType: "binary-fact",
    left: "1000000110",
    relation: "1190",
    expression: "is a part of",
    right: "2700848",
    meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
  };
  const schema = MODELLING_PAYLOAD_SCHEMAS["binary-fact"];

  it("takes text UIDs, and null for a pick still empty", () => {
    expect(schema.safeParse(binaryFact).success).toBe(true);
    expect(schema.safeParse({ ...binaryFact, relation: null }).success).toBe(
      true,
    );
  });

  it.each([
    ["0", 0],
    ['"0"', "0"],
    ["a name", "is a part of"],
    ["a number", 1190],
  ])("refuses %s as a pick", (_label, relation) => {
    expect(schema.safeParse({ ...binaryFact, relation }).success).toBe(false);
  });
});

// FactSchema (the wire) and @relica/types' Fact are hand-kept twins: their
// UID columns must be the same set, with the same types. This fails to
// compile when they drift.
type WireFact = z.infer<typeof FactSchema>;
type UidColumn<T> = Extract<keyof T, `${string}_uid`>;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Present<T> = Exclude<T, undefined>;

const sameColumns: Same<UidColumn<Fact>, UidColumn<WireFact>> = true;
const sameTypes: {
  [K in UidColumn<Fact> & UidColumn<WireFact>]: Same<
    Present<Fact[K]>,
    Present<WireFact[K]>
  >;
} = {
  language_uid: true,
  lh_context_uid: true,
  lh_object_uid: true,
  lh_role_uid: true,
  fact_uid: true,
  rel_type_uid: true,
  rh_object_uid: true,
  rh_role_uid: true,
  uom_uid: true,
  successor_uid: true,
  collection_uid: true,
  validity_context_uid: true,
  creator_uid: true,
  author_uid: true,
};
const factUid: Uid = "730000";

describe("FactSchema and Fact", () => {
  it("agree on every UID column (checked when this file compiles)", () => {
    expect(sameColumns).toBe(true);
    expect(Object.values(sameTypes).every(Boolean)).toBe(true);
    expect(FactSchema.shape.fact_uid.safeParse(factUid).success).toBe(true);
  });
});
