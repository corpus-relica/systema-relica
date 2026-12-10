import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { RoleWriter } from "../definition/role.writer";
import { Uid } from "@relica/types";

// #1112: the Kind of Role form's payload becomes the new role kind's
// definition: one specialization per supertype (the library's partial/full
// split), the kind that plays it (5343), its possessor for a role of an
// aspect (5738), the relations that require it (5944/5945) and its
// alternative names.

const COLLECTION = { uid: "1000006985", name: "benson's Facts" };
const ROLE_OF_A_PERSON = "990202";
const PERSON = "990010";
const INVOLVEMENT_AS_PERFORMER = "4761";
const INTRINSIC_ASPECT = "4289";
const DIAMETER = "550188";
const TREE = "990012";
const ORGANIZATIONAL_POSITION = "990128";

const NAMES: Record<Uid, string> = {
  [ROLE_OF_A_PERSON]: "role of a person",
  [PERSON]: "person",
  [INVOLVEMENT_AS_PERFORMER]: "involvement as performer",
  [INTRINSIC_ASPECT]: "intrinsic aspect",
  [DIAMETER]: "diameter",
  [TREE]: "tree",
  [ORGANIZATIONAL_POSITION]: "organizational position",
};

// The fact spec's samples (#1112 intent review).
const welder: PayloadOf<"kind-of-role"> = {
  modelType: "kind-of-role",
  uid: "1",
  name: "welding inspector",
  nature: "kind",
  category: "role",
  definitions: ["that checks welds against their specification"],
  supertypes: [ROLE_OF_A_PERSON],
  player: PERSON,
  possessor: null,
  requiring_relations: [
    { relation: INVOLVEMENT_AS_PERFORMER, position: "role-2" },
  ],
  alt_names: { synonyms: ["weld inspector"], abbrevs: [], codes: [] },
  meta: { collection: COLLECTION },
};

const trunkDiameter: PayloadOf<"kind-of-role"> = {
  ...welder,
  name: "trunk diameter",
  definitions: ["that is the diameter of the trunk of a tree"],
  supertypes: [INTRINSIC_ASPECT],
  player: DIAMETER,
  possessor: TREE,
  requiring_relations: [],
  alt_names: { synonyms: [], abbrevs: [], codes: [] },
};

const lookups: Uid[][] = [];
const writer = () =>
  new RoleWriter(
    {} as any,
    new NameReader({
      getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) => {
        lookups.push(uids);
        return uids.map((uid) => ({
          uid,
          facts: [{ lh_object_name: NAMES[uid] ?? `name of ${uid}` }],
        }));
      }),
    } as any),
    {} as any,
  );

const options = {
  preview: true,
  allowPartial: true,
  visibleCollections: [COLLECTION.uid],
};

const rows = (facts: any[]) =>
  facts.map((f) => ({
    lh: [f.lh_object_uid, f.lh_object_name],
    rel: [f.rel_type_uid, f.rel_type_name],
    rh: [f.rh_object_uid, f.rh_object_name],
    partial: f.partial_definition,
    full: f.full_definition,
  }));

describe("role writer: Kind of Role payload (#1112)", () => {
  it("writes the welding inspector's facts: the specialization, the player, the requiring relation and the synonym", async () => {
    const facts = await writer().generateFacts(welder, options);

    expect(rows(facts)).toEqual([
      {
        lh: ["1", "welding inspector"],
        rel: ["1146", "is a specialization of"],
        rh: [ROLE_OF_A_PERSON, "role of a person"],
        partial: "that checks welds against their specification",
        full: "is a role of a person that checks welds against their specification",
      },
      {
        lh: [PERSON, "person"],
        rel: ["5343", "can by definition possibly play a role as a"],
        rh: ["1", "welding inspector"],
        partial: "",
        full: undefined,
      },
      {
        lh: [INVOLVEMENT_AS_PERFORMER, "involvement as performer"],
        rel: ["5945", "has by definition as second role a"],
        rh: ["1", "welding inspector"],
        partial: "",
        full: undefined,
      },
      {
        lh: ["1", "weld inspector"],
        rel: ["1981", "is a synonym of"],
        rh: ["1", "welding inspector"],
        partial: "",
        full: undefined,
      },
    ]);
    for (const fact of facts) {
      expect(fact).toMatchObject({
        collection_uid: COLLECTION.uid,
        collection_name: COLLECTION.name,
      });
    }
  });

  it("writes the trunk diameter's facts: a role of a diameter, and an intrinsic aspect of a tree", async () => {
    const facts = await writer().generateFacts(trunkDiameter, options);

    expect(rows(facts)).toEqual([
      {
        lh: ["1", "trunk diameter"],
        rel: ["1146", "is a specialization of"],
        rh: [INTRINSIC_ASPECT, "intrinsic aspect"],
        partial: "that is the diameter of the trunk of a tree",
        full: "is an intrinsic aspect that is the diameter of the trunk of a tree",
      },
      {
        lh: [DIAMETER, "diameter"],
        rel: ["5343", "can by definition possibly play a role as a"],
        rh: ["1", "trunk diameter"],
        partial: "",
        full: undefined,
      },
      {
        lh: [TREE, "tree"],
        rel: ["5738", "has by definition as possible intrinsic aspect a"],
        rh: ["1", "trunk diameter"],
        partial: "",
        full: undefined,
      },
    ]);
  });

  it("marks only the alternative names as proposed, as the other kind forms do", async () => {
    const facts = await writer().generateFacts(welder, options);

    expect(facts.map((f) => f.approval_status)).toEqual([
      undefined,
      undefined,
      undefined,
      "proposed",
    ]);
  });

  it("writes one specialization per supertype, each with its own definition", async () => {
    const facts = await writer().generateFacts(
      {
        ...welder,
        supertypes: [ROLE_OF_A_PERSON, ORGANIZATIONAL_POSITION],
        definitions: ["that checks welds", "that a company fills"],
        player: null,
        requiring_relations: [],
        alt_names: { synonyms: [], abbrevs: [], codes: [] },
      },
      options,
    );

    expect(rows(facts)).toEqual([
      {
        lh: ["1", "welding inspector"],
        rel: ["1146", "is a specialization of"],
        rh: [ROLE_OF_A_PERSON, "role of a person"],
        partial: "that checks welds",
        full: "is a role of a person that checks welds",
      },
      {
        lh: ["1", "welding inspector"],
        rel: ["1146", "is a specialization of"],
        rh: [ORGANIZATIONAL_POSITION, "organizational position"],
        partial: "that a company fills",
        full: "is an organizational position that a company fills",
      },
    ]);
  });

  it("writes a requiring relation on the side it names", async () => {
    const facts = await writer().generateFacts(
      {
        ...welder,
        requiring_relations: [
          { relation: INVOLVEMENT_AS_PERFORMER, position: "role-1" },
        ],
      },
      options,
    );

    expect(
      rows(facts).filter((r) => r.lh[0] === INVOLVEMENT_AS_PERFORMER),
    ).toEqual([
      expect.objectContaining({
        rel: ["5944", "has by definition as first role a"],
      }),
    ]);
  });

  it("skips empty rows, trims the names and looks up only what was picked", async () => {
    lookups.length = 0;
    const facts = await writer().generateFacts(
      {
        ...welder,
        name: " welding inspector ",
        supertypes: [ROLE_OF_A_PERSON, null],
        definitions: ["that checks welds", ""],
        player: null,
        requiring_relations: [{ relation: null, position: "role-1" }],
        alt_names: { synonyms: [" "], abbrevs: [" WI "], codes: [] },
      },
      options,
    );

    expect(lookups).toEqual([[ROLE_OF_A_PERSON]]);
    expect(rows(facts).map((r) => [r.lh, r.rel[0], r.rh])).toEqual([
      [
        ["1", "welding inspector"],
        "1146",
        [ROLE_OF_A_PERSON, "role of a person"],
      ],
      [["1", "WI"], "1982", ["1", "welding inspector"]],
    ]);
  });

  it("refuses a model without the payload tag", async () => {
    await expect(
      writer().generateFacts(
        { uid: "1", name: "inspector", nature: "kind", category: "role" },
        options,
      ),
    ).rejects.toThrow("Kind of Role form's payload");
  });
});

// A misspelt field fails to compile: the writer takes the typed payload.
export function misspeltPayloadFailsToCompile(w: RoleWriter) {
  return w.generateFacts({
    ...welder,
    // @ts-expect-error the payload has `player`, not `players`
    players: [PERSON],
  });
}
