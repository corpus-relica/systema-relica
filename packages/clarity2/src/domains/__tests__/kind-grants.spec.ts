import { describe, it, expect } from "@jest/globals";

import { grantsOf } from "../kind-grants";
import { devBook } from "../../foundation/core/entity/__tests__/dev-readings";
import { Uid } from "@relica/types";

// #1251: Archivist's core sample answers every fact touching a kind of the
// hierarchy; a grant is the fact's role-2 end, granted by its role-1 end,
// whichever side each is stored on (#1248).

const SYSTEM = "730014";
const NETWORK = "370641"; // a kind of system
const PHYSICAL_OBJECT = "730044";
const ANYTHING = "730000";
const NEAREST_FIRST = [NETWORK, SYSTEM, PHYSICAL_OBJECT, ANYTHING];

const fact = (
  fact_uid: Uid,
  lh: [Uid, string],
  rel: [Uid, string],
  rh: [Uid, string],
) => ({
  fact_uid,
  lh_object_uid: lh[0],
  lh_object_name: lh[1],
  rel_type_uid: rel[0],
  rel_type_name: rel[1],
  rh_object_uid: rh[0],
  rh_object_name: rh[1],
});

describe("grantsOf (#1251)", () => {
  it("reads a kind-first and an aspect-first 5738 fact alike", () => {
    const grants = grantsOf(
      [
        // the library's: aspect first, with the 1986 phrase
        fact(
          "1972071",
          ["490300", "system architecture"],
          ["5738", "is by definition an intrinsic aspect of a"],
          [SYSTEM, "system"],
        ),
        // Relica's: kind first, with the 1981 phrase
        fact(
          "2000022027",
          [NETWORK, "network"],
          ["5738", "has by definition as possible intrinsic aspect a"],
          ["501", "topology of a network"],
        ),
      ],
      NETWORK,
      NEAREST_FIRST,
      devBook(),
    );

    expect(grants).toEqual([
      {
        uid: "501",
        name: "topology of a network",
        grantedBy: { uid: NETWORK, name: "network" },
        own: true,
        factUid: "2000022027",
      },
      {
        uid: "490300",
        name: "system architecture",
        grantedBy: { uid: SYSTEM, name: "system" },
        own: false,
        factUid: "1972071",
      },
    ]);
  });

  it("leaves out a fact in which the kind plays role 2", () => {
    // coal > 5343 > fuel (player first), sampled for the kind fuel:
    // fuel is the role there, not a player of one.
    const FUEL = "1900975806";
    const grants = grantsOf(
      [
        fact(
          "2000017754",
          ["1900975805", "coal"],
          ["5343", "can by definition possibly play a role as a"],
          [FUEL, "fuel"],
        ),
        fact(
          "7",
          [PHYSICAL_OBJECT, "physical object"],
          ["5343", "can by definition possibly play a role as a"],
          ["4291", "connected"],
        ),
      ],
      FUEL,
      [FUEL, PHYSICAL_OBJECT, ANYTHING],
      devBook(),
    );

    expect(grants.map((g) => g.uid)).toEqual(["4291"]);
  });

  it("reads a phrase the relation never recorded as stored", () => {
    const grants = grantsOf(
      [
        fact(
          "9",
          [SYSTEM, "system"],
          ["5738", "has some aspect"],
          ["502", "size of a system"],
        ),
      ],
      NETWORK,
      NEAREST_FIRST,
      devBook(),
    );

    expect(grants).toMatchObject([
      { uid: "502", grantedBy: { uid: SYSTEM }, own: false },
    ]);
  });

  it("counts a fact once when two kinds of the hierarchy sample it", () => {
    const shared = fact(
      "11",
      [SYSTEM, "system"],
      ["5738", "has by definition as possible intrinsic aspect a"],
      ["503", "purpose of a system"],
    );

    expect(
      grantsOf([shared, { ...shared }], NETWORK, NEAREST_FIRST, devBook()),
    ).toHaveLength(1);
  });
});
