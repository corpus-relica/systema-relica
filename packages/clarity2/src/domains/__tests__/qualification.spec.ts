import { describe, it, expect } from "@jest/globals";

import type { Fact } from "../../types/fact-generation.types";
import { Named, Relation } from "../kind-definition";
import { newValueErrors, qualificationFact } from "../qualification";

// #1122: a value of a kind, `value > 1726 > kind`, written and checked once
// for Qualify Aspect, Kind of Aspect's values and the defining aspects.

const fact = (
  lh: Named,
  rel: Relation,
  rh: Named,
  extra: Partial<Fact> = {},
): Fact => ({
  lh_object_uid: lh.uid,
  lh_object_name: lh.name,
  rel_type_uid: rel.uid,
  rel_type_name: rel.phrase,
  rh_object_uid: rh.uid,
  rh_object_name: rh.name,
  partial_definition: "",
  ...extra,
});

describe("qualificationFact", () => {
  it("writes the value first, with the library's definition split", () => {
    expect(
      qualificationFact(
        fact,
        { uid: "1", name: "teal" },
        { uid: "550003", name: "colour" },
        " between green and blue ",
      ),
    ).toEqual({
      lh_object_uid: "1",
      lh_object_name: "teal",
      rel_type_uid: "1726",
      rel_type_name: "is a qualification of",
      rh_object_uid: "550003",
      rh_object_name: "colour",
      partial_definition: "between green and blue",
      full_definition: "is a colour between green and blue",
    });
  });

  it("leaves both definition columns empty without a clause", () => {
    const written = qualificationFact(
      fact,
      { uid: "1", name: "ochre" },
      { uid: "550003", name: "colour" },
      "",
    );
    expect(written.partial_definition).toBe("");
    expect(written.full_definition).toBe("");
  });
});

describe("newValueErrors", () => {
  const value = (name: string) => ({ name, definition: "" });

  it("accepts new, distinct names", () => {
    expect(
      newValueErrors([value("teal"), value("ochre")], {
        kindName: "colour",
        existing: ["blue", "red"],
      }),
    ).toEqual([]);
  });

  it("reports an empty row, a repeat, the kind's own name and a name the kind has", () => {
    expect(
      newValueErrors(
        [
          value(" "),
          value("teal"),
          value("Teal"),
          value("Colour"),
          value("Blue "),
        ],
        { kindName: "colour", existing: ["blue", "red"] },
      ),
    ).toEqual([
      "Value 1: give it a name, or remove the row.",
      'Value 3: "Teal" is already in the list.',
      "Value 4: a value can't have the aspect's own name.",
      'Value 5: colour already has a value called "Blue".',
    ]);
  });

  it("names the kind with the noun it's given", () => {
    expect(
      newValueErrors([value("API standard")], {
        kindName: "API standard",
        noun: "information kind",
      }),
    ).toEqual(["Value 1: a value can't have the information kind's own name."]);
  });
});
