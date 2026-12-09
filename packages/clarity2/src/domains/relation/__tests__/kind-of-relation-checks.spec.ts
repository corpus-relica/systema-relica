import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { RelationWriter } from "../definition/relation.writer";
import {
  PickedEntities,
  RelationValidator,
} from "../shared/relation.validator";
import { Uid } from "@relica/types";

// #1113: Clarity2 checks that a Kind of Relation is a complete definition,
// that each supertype is a kind of relation, and that each declared role
// narrows the role the relation would otherwise inherit on that side. A
// missing reading phrase is a warning. The verdict travels with the preview,
// and the form keeps Submit shut on its errors.

type Payload = PayloadOf<"kind-of-relation">;

const INVOLVEMENT_AS_PERFORMER = "4761";
const INVOLVEMENT_AS_MECHANISM = "5687";
const BEING_PERFORMED = "5529";
const PERFORMER = "640020";
const INSPECTOR = "640043";
const WELDER = "990134";
const MECHANISM = "5690";
const CAR = "670024";

const payload: Payload = {
  modelType: "kind-of-relation",
  uid: "1",
  name: "involvement as inspector",
  nature: "kind",
  category: "relation",
  definitions: [
    "that indicates that the performer checks the result against a specification",
  ],
  supertypes: [INVOLVEMENT_AS_PERFORMER],
  role1: null,
  role2: INSPECTOR,
  phrases: { forward: ["has as inspector"], inverse: ["is inspector in"] },
  meta: { collection: { uid: "1000006985", name: "benson's Facts" } },
};

const KIND = "kind";
const ENTITIES: Record<Uid, [string, string, string]> = {
  [INVOLVEMENT_AS_PERFORMER]: ["involvement as performer", KIND, "relation"],
  [INVOLVEMENT_AS_MECHANISM]: ["involvement as mechanism", KIND, "relation"],
  [BEING_PERFORMED]: ["being performed", KIND, "role"],
  [PERFORMER]: ["performer", KIND, "role"],
  [INSPECTOR]: ["inspector", KIND, "role"],
  [WELDER]: ["welder", KIND, "role"],
  [MECHANISM]: ["mechanism", KIND, "role"],
  [CAR]: ["car", KIND, "physical-object"],
  "193671": ["occurrence", KIND, "occurrence"],
  "551759": ["red", "qualification", "aspect"],
  "1000000081": ["Marc-Philippe", "individual", "physical-object"],
  "730000": ["anything", "anything", "anything"],
};

const role = (uid: Uid) => ({ uid, name: ENTITIES[uid][0] });
const INHERITED = {
  [INVOLVEMENT_AS_PERFORMER]: {
    role1: role(BEING_PERFORMED),
    role2: role(PERFORMER),
  },
  [INVOLVEMENT_AS_MECHANISM]: {
    role1: role(BEING_PERFORMED),
    role2: role(MECHANISM),
  },
};
const ANCESTORS: Record<Uid, Uid[]> = {
  [INSPECTOR]: [PERFORMER, "160170"],
  [WELDER]: [PERFORMER, "160170"],
  [PERFORMER]: ["160170"],
  [BEING_PERFORMED]: ["160170"],
  [MECHANISM]: ["160170"],
};

const picked = (supertypes: Uid[], roles: Uid[]): PickedEntities => ({
  names: new Map(Object.entries(ENTITIES).map(([uid, [name]]) => [uid, name])),
  metadata: new Map(
    Object.entries(ENTITIES).map(([uid, [, nature, category]]) => [
      uid,
      { nature, category },
    ]),
  ),
  inherited: new Map(
    supertypes
      .filter((uid) => uid in INHERITED)
      .map((uid) => [uid, INHERITED[uid as keyof typeof INHERITED]]),
  ),
  ancestors: new Map(roles.map((uid) => [uid, new Set(ANCESTORS[uid])])),
});

const check = (changes: Partial<Payload>) => {
  const p = { ...payload, ...changes };
  return new RelationValidator().checkKindOfRelation(
    p,
    picked(p.supertypes, [p.role1, p.role2].filter(Boolean)),
  );
};

describe("Kind of Relation checks", () => {
  it("passes the sample, with or without its role", () => {
    expect(check({})).toEqual({ valid: true, errors: [], warnings: [] });
    expect(check({ role2: null })).toEqual({
      valid: true,
      errors: [],
      warnings: [],
    });
  });

  it("wants a name, a supertype and a definition for each supertype", () => {
    expect(check({ name: " " }).errors).toEqual(["The relation needs a name."]);
    expect(check({ supertypes: [null], role2: null }).errors).toEqual([
      "Pick a supertype.",
    ]);
    expect(
      check({
        supertypes: [INVOLVEMENT_AS_PERFORMER, INVOLVEMENT_AS_MECHANISM],
        definitions: ["that x", " "],
        role2: null,
      }).errors,
    ).toEqual([
      "Give the definition: what makes it an involvement as mechanism?",
    ]);
  });

  it("wants each supertype to be a kind of relation, and says what it is instead", () => {
    expect(
      check({
        supertypes: ["193671", CAR, "551759", "1000000081", "730000"],
        definitions: ["that a", "that b", "that c", "that d", "that e"],
        role2: null,
      }).errors,
    ).toEqual([
      "occurrence is a kind of occurrence, not of relation, so it can't be the supertype.",
      "car is a kind of physical object, not of relation, so it can't be the supertype.",
      "red is a value, not a kind of relation, so it can't be the supertype.",
      "Marc-Philippe is not a kind of relation, so it can't be the supertype.",
      "anything is not a kind of relation, so it can't be the supertype.",
    ]);
  });

  it("wants a declared role to be a kind of role", () => {
    expect(check({ role2: CAR }).errors).toEqual([
      "Role-2: car is not a kind of role.",
    ]);
    expect(check({ role1: "551759" }).errors).toEqual([
      "Role-1: red is not a kind of role.",
    ]);
  });

  it("wants a declared role to narrow the role the relation inherits on that side", () => {
    expect(check({ role2: MECHANISM }).errors).toEqual([
      "Role-2: mechanism is not a kind of performer, the role that involvement as performer requires on side 2.",
    ]);
    expect(check({ role1: INSPECTOR }).errors).toEqual([
      "Role-1: inspector is not a kind of being performed, the role that involvement as performer requires on side 1.",
    ]);
    expect(check({ role2: WELDER }).valid).toBe(true);
  });

  it("says when a declared role is the one the relation inherits anyway", () => {
    expect(check({ role2: PERFORMER }).errors).toEqual([
      "Role-2: performer is already the role that involvement as performer requires on side 2. Leave role-2 empty to keep it.",
    ]);
  });

  it("checks a declared role against every supertype", () => {
    expect(
      check({
        supertypes: [INVOLVEMENT_AS_PERFORMER, INVOLVEMENT_AS_MECHANISM],
        definitions: ["that x", "that y"],
      }).errors,
    ).toEqual([
      "Role-2: inspector is not a kind of mechanism, the role that involvement as mechanism requires on side 2.",
    ]);
  });

  it("allows the same role on both sides, for a symmetric relation", () => {
    const both = { ...payload, role1: INSPECTOR, role2: INSPECTOR };
    const verdict = new RelationValidator().checkKindOfRelation(both, {
      ...picked(both.supertypes, [INSPECTOR]),
      inherited: new Map([
        [
          INVOLVEMENT_AS_PERFORMER,
          { role1: role(PERFORMER), role2: role(PERFORMER) },
        ],
      ]),
    });

    expect(verdict.valid).toBe(true);
  });

  it("warns, without refusing, when a reading phrase is missing", () => {
    expect(check({ phrases: { forward: [" "], inverse: [] } })).toEqual({
      valid: true,
      errors: [],
      warnings: [
        'No "Reads as" phrase: a fact with this relation can only be read with its name.',
        `No "Reads backwards as" phrase: a fact with this relation can't be read from its other side.`,
      ],
    });
  });
});

describe("relation writer: checkModel", () => {
  const setup = () => {
    const archivist = {
      getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) =>
        uids.map((uid) => ({
          uid,
          facts: [{ lh_object_name: ENTITIES[uid]?.[0] }],
        })),
      ),
      getEntitiesMetadata: jest.fn(
        async (uids: Uid[]) =>
          new Map(
            uids.map((uid) => [
              uid,
              { nature: ENTITIES[uid][1], category: ENTITIES[uid][2] },
            ]),
          ),
      ),
      getRequiredRoleKinds: jest.fn(
        async (uid: Uid) => INHERITED[uid as keyof typeof INHERITED],
      ),
      getAncestors: jest.fn(async (uid: Uid) => ANCESTORS[uid] ?? []),
    };
    const writer = new RelationWriter(
      new RelationValidator(),
      new NameReader(archivist as any),
      archivist as any,
    );
    return { writer, archivist };
  };

  it("looks up the picks in the caller's collections, and the inherited roles of the relation supertypes", async () => {
    const { writer, archivist } = setup();

    const verdict = await writer.checkModel(
      {
        ...payload,
        supertypes: [INVOLVEMENT_AS_PERFORMER, null, CAR],
        definitions: ["x", "", "y"],
        role1: CAR,
      },
      { visibleCollections: ["1000006985"] },
    );

    expect(archivist.getEntitiesMetadata).toHaveBeenCalledTimes(1);
    expect(archivist.getEntitiesMetadata).toHaveBeenCalledWith(
      [INVOLVEMENT_AS_PERFORMER, CAR, INSPECTOR],
      ["1000006985"],
    );
    expect(archivist.getRequiredRoleKinds.mock.calls).toEqual([
      [INVOLVEMENT_AS_PERFORMER],
    ]);
    expect(archivist.getAncestors.mock.calls).toEqual([
      [INSPECTOR, ["1000006985"]],
    ]);
    expect(verdict.errors).toEqual([
      "car is a kind of physical object, not of relation, so it can't be the supertype.",
      "Role-1: car is not a kind of role.",
    ]);
  });

  it("asks nothing when nothing is picked", async () => {
    const { writer, archivist } = setup();

    const verdict = await writer.checkModel(
      { ...payload, supertypes: [null], role2: null },
      { visibleCollections: ["1000006985"] },
    );

    expect(archivist.getEntitiesMetadata).not.toHaveBeenCalled();
    expect(archivist.getRequiredRoleKinds).not.toHaveBeenCalled();
    expect(archivist.getAncestors).not.toHaveBeenCalled();
    expect(verdict.errors).toEqual(["Pick a supertype."]);
  });

  it("keeps the old validation for a model that isn't the payload", async () => {
    const { writer, archivist } = setup();

    await writer.checkModel(
      { nature: "kind", name: "inspection" },
      { visibleCollections: ["1000006985"] },
    );

    expect(archivist.getEntitiesMetadata).not.toHaveBeenCalled();
  });
});
