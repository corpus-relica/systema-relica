import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { RoleWriter } from "../definition/role.writer";
import { PickedEntities, RoleValidator } from "../shared/role.validator";
import { Uid } from "@relica/types";

// #1112: Clarity2 checks that a Kind of Role is a complete definition, that
// each supertype is a kind of role, that the player and the possessor are
// kinds (with a possessor, the player a kind of aspect), and that each
// requiring relation is a kind of relation, listed once per side. The
// verdict travels with the preview, and the form keeps Submit shut on it.

type Payload = PayloadOf<"kind-of-role">;

const payload: Payload = {
  modelType: "kind-of-role",
  uid: "1",
  name: "welding inspector",
  nature: "kind",
  category: "role",
  definitions: ["that checks welds against their specification"],
  supertypes: ["990202"],
  player: "990010",
  possessor: null,
  requiring_relations: [{ relation: "4761", position: "role-2" }],
  alt_names: { synonyms: ["weld inspector"], abbrevs: [], codes: [] },
  meta: { collection: { uid: "1000006985", name: "benson's Facts" } },
};

const KIND = "kind";
const ENTITIES: Record<Uid, [string, string, string]> = {
  "990202": ["role of a person", KIND, "role"],
  "4289": ["intrinsic aspect", KIND, "role"],
  "990010": ["person", KIND, "physical-object"],
  "550188": ["diameter", KIND, "aspect"],
  "780012": ["architecture", KIND, "information"],
  "990012": ["tree", KIND, "physical-object"],
  "4761": ["involvement as performer", KIND, "relation"],
  "551008": ["quality", KIND, "aspect"],
  "970002": ["information", KIND, "information"],
  "551759": ["red", "qualification", "aspect"],
  "1000000081": ["Marc-Philippe", "individual", "physical-object"],
  "730000": ["anything", "anything", "anything"],
  "670024": ["car", KIND, "physical-object"],
};

const picked: PickedEntities = {
  names: new Map(Object.entries(ENTITIES).map(([uid, [name]]) => [uid, name])),
  metadata: new Map(
    Object.entries(ENTITIES).map(([uid, [, nature, category]]) => [
      uid,
      { nature, category },
    ]),
  ),
};

const check = (changes: Partial<Payload>) =>
  new RoleValidator().checkKindOfRole({ ...payload, ...changes }, picked);

describe("Kind of Role checks", () => {
  it("passes both samples", () => {
    expect(check({})).toEqual({ valid: true, errors: [], warnings: [] });
    expect(
      check({
        name: "trunk diameter",
        supertypes: ["4289"],
        definitions: ["that is the diameter of the trunk of a tree"],
        player: "550188",
        possessor: "990012",
        requiring_relations: [],
      }).valid,
    ).toBe(true);
  });

  it("wants a name, a supertype and a definition for each supertype", () => {
    expect(check({ name: " " }).errors).toEqual(["The role needs a name."]);
    expect(check({ supertypes: [null] }).errors).toEqual(["Pick a supertype."]);
    expect(
      check({ supertypes: ["990202", "4289"], definitions: ["that x", " "] })
        .errors,
    ).toEqual(["Give the definition: what makes it an intrinsic aspect?"]);
  });

  it("wants each supertype to be a kind of role, and says what it is instead", () => {
    expect(
      check({
        supertypes: ["551008", "970002", "551759", "670024"],
        definitions: ["that a", "that b", "that c", "that d"],
      }).errors,
    ).toEqual([
      "quality is a kind of aspect, not of role, so it can't be the supertype.",
      "information is a kind of information, not of role, so it can't be the supertype.",
      "red is a value, not a kind of role, so it can't be the supertype.",
      "car is not a kind of role, so it can't be the supertype.",
    ]);
  });

  it("leaves the player and the possessor out when they're not given", () => {
    expect(check({ player: null, possessor: null }).valid).toBe(true);
  });

  it("wants the player and the possessor to be kinds", () => {
    expect(check({ player: "1000000081" }).errors).toEqual([
      "Marc-Philippe is an individual, not a kind, so it can't be the player.",
    ]);
    expect(check({ player: "551759" }).errors).toEqual([
      "red is a value, not a kind, so it can't be the player.",
    ]);
    expect(check({ player: null, possessor: "551759" }).errors).toEqual([
      "red is a value, not a kind, so it can't be the possessor.",
    ]);
    expect(check({ player: "730000" }).valid).toBe(true);
  });

  it("wants a kind of aspect as the player of an aspect of something", () => {
    expect(check({ possessor: "990012" }).errors).toEqual([
      "person is not a kind of aspect, so it can't play an aspect of a tree.",
    ]);
    expect(check({ player: "780012", possessor: "990012" }).valid).toBe(true);
    expect(check({ player: "1000000081", possessor: "990012" }).errors).toEqual(
      [
        "Marc-Philippe is an individual, not a kind, so it can't be the player.",
      ],
    );
  });

  it("wants each requiring relation to be a kind of relation, once per side", () => {
    expect(
      check({
        requiring_relations: [
          { relation: "4761", position: "role-2" },
          { relation: null, position: "role-1" },
          { relation: "670024", position: "role-1" },
          { relation: "4761", position: "role-2" },
        ],
      }).errors,
    ).toEqual([
      "Relation 2: pick a relation, or remove the row.",
      "Relation 3: car is not a kind of relation.",
      "Relation 4: involvement as performer on side 2 is already in the list.",
    ]);
    expect(
      check({
        requiring_relations: [
          { relation: "4761", position: "role-1" },
          { relation: "4761", position: "role-2" },
        ],
      }).valid,
    ).toBe(true);
  });
});

describe("role writer: checkModel", () => {
  const setup = () => {
    const archivist = {
      getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) =>
        uids.map((uid) => ({
          uid,
          facts: [{ lh_object_name: ENTITIES[uid]?.[0] }],
        })),
      ),
      getEntitiesMetadata: jest.fn(async () => picked.metadata),
    };
    const writer = new RoleWriter(
      new RoleValidator(),
      new NameReader(archivist as any),
      archivist as any,
    );
    return { writer, archivist };
  };

  it("looks up every picked entity in the caller's collections, once", async () => {
    const { writer, archivist } = setup();

    const verdict = await writer.checkModel(
      {
        ...payload,
        supertypes: ["990202", null, "551008"],
        definitions: ["x", "", "y"],
      },
      { visibleCollections: ["1000006985"] },
    );

    expect(archivist.getEntitiesMetadata).toHaveBeenCalledTimes(1);
    expect(archivist.getEntitiesMetadata).toHaveBeenCalledWith(
      ["990202", "551008", "990010", "4761"],
      ["1000006985"],
    );
    expect(verdict.errors).toEqual([
      "quality is a kind of aspect, not of role, so it can't be the supertype.",
    ]);
  });

  it("asks nothing when nothing is picked", async () => {
    const { writer, archivist } = setup();

    const verdict = await writer.checkModel(
      { ...payload, supertypes: [null], player: null, requiring_relations: [] },
      { visibleCollections: ["1000006985"] },
    );

    expect(archivist.getEntitiesMetadata).not.toHaveBeenCalled();
    expect(verdict.errors).toEqual(["Pick a supertype."]);
  });

  it("keeps the old validation for a model that isn't the payload", async () => {
    const { writer, archivist } = setup();

    await writer.checkModel(
      { nature: "kind", name: "inspector" },
      { visibleCollections: ["1000006985"] },
    );

    expect(archivist.getEntitiesMetadata).not.toHaveBeenCalled();
  });
});
