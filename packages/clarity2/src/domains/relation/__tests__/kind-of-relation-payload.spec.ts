import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { RelationWriter } from "../definition/relation.writer";
import { Uid } from "@relica/types";

// #1113: the Kind of Relation form's payload becomes the new relation kind's
// definition: one specialization per supertype (the library's partial/full
// split), the roles it narrows (5944/5945), how a fact with it reads (6066
// forward, 1986 inverse), which are its alternative names. Only the
// specializations carry a definition.

const COLLECTION = { uid: "1000006985", name: "benson's Facts" };
const INVOLVEMENT_AS_PERFORMER = "4761";
const INVOLVEMENT_AS_MECHANISM = "5687";
const BEING_PERFORMED = "5529";
const INSPECTOR = "640043";

const NAMES: Record<Uid, string> = {
  [INVOLVEMENT_AS_PERFORMER]: "involvement as performer",
  [INVOLVEMENT_AS_MECHANISM]: "involvement as mechanism",
  [BEING_PERFORMED]: "being performed",
  [INSPECTOR]: "inspector",
};

// The fact spec's sample (#1113 intent review).
const inspection: PayloadOf<"kind-of-relation"> = {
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
  meta: { collection: COLLECTION },
};

const lookups: Uid[][] = [];
const writer = () =>
  new RelationWriter(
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

const RELATION: [Uid, string] = ["1", "involvement as inspector"];

describe("relation writer: Kind of Relation payload (#1113)", () => {
  it("writes the sample's facts: the specialization, the narrowed role-2 and the two phrases", async () => {
    const facts = await writer().generateFacts(inspection, options);

    expect(rows(facts)).toEqual([
      {
        lh: RELATION,
        rel: ["1146", "is a specialization of"],
        rh: [INVOLVEMENT_AS_PERFORMER, "involvement as performer"],
        partial:
          "that indicates that the performer checks the result against a specification",
        full: "is an involvement as performer that indicates that the performer checks the result against a specification",
      },
      {
        lh: RELATION,
        rel: ["5945", "has by definition as second role a"],
        rh: [INSPECTOR, "inspector"],
        partial: "",
        full: undefined,
      },
      {
        lh: ["1", "has as inspector"],
        rel: ["6066", "is a base phrase for"],
        rh: RELATION,
        partial: "",
        full: undefined,
      },
      {
        lh: ["1", "is inspector in"],
        rel: ["1986", "is an inverse phrase for"],
        rh: RELATION,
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

  it("writes no role fact when the relation keeps the roles it inherits", async () => {
    const facts = await writer().generateFacts(
      { ...inspection, role2: null },
      options,
    );

    expect(rows(facts).map((r) => r.rel[0])).toEqual(["1146", "6066", "1986"]);
  });

  it("writes role-1 on 5944 and role-2 on 5945, the relation first", async () => {
    const facts = await writer().generateFacts(
      { ...inspection, role1: BEING_PERFORMED },
      options,
    );

    expect(
      rows(facts).filter((r) => r.rel[0] === "5944" || r.rel[0] === "5945"),
    ).toEqual([
      expect.objectContaining({
        lh: RELATION,
        rel: ["5944", "has by definition as first role a"],
        rh: [BEING_PERFORMED, "being performed"],
      }),
      expect.objectContaining({
        lh: RELATION,
        rel: ["5945", "has by definition as second role a"],
        rh: [INSPECTOR, "inspector"],
      }),
    ]);
  });

  it("marks only the phrases as proposed, as the other kind forms do their alternative names", async () => {
    const facts = await writer().generateFacts(inspection, options);

    expect(facts.map((f) => f.approval_status)).toEqual([
      undefined,
      undefined,
      "proposed",
      "proposed",
    ]);
  });

  it("writes one specialization per supertype, each with its own definition", async () => {
    const facts = await writer().generateFacts(
      {
        ...inspection,
        supertypes: [INVOLVEMENT_AS_PERFORMER, INVOLVEMENT_AS_MECHANISM],
        definitions: ["that checks the result", "that uses an instrument"],
        role2: null,
        phrases: { forward: [], inverse: [] },
      },
      options,
    );

    expect(rows(facts)).toEqual([
      {
        lh: RELATION,
        rel: ["1146", "is a specialization of"],
        rh: [INVOLVEMENT_AS_PERFORMER, "involvement as performer"],
        partial: "that checks the result",
        full: "is an involvement as performer that checks the result",
      },
      {
        lh: RELATION,
        rel: ["1146", "is a specialization of"],
        rh: [INVOLVEMENT_AS_MECHANISM, "involvement as mechanism"],
        partial: "that uses an instrument",
        full: "is an involvement as mechanism that uses an instrument",
      },
    ]);
  });

  it("writes every phrase, forward phrases first; a noun synonym is a forward phrase too", async () => {
    const facts = await writer().generateFacts(
      {
        ...inspection,
        role2: null,
        phrases: {
          forward: [
            "has as inspector",
            "is inspected by",
            "inspection involvement",
          ],
          inverse: ["is inspector in", "inspects"],
        },
      },
      options,
    );

    expect(rows(facts).map((r) => [r.lh[1], r.rel[0]])).toEqual([
      ["involvement as inspector", "1146"],
      ["has as inspector", "6066"],
      ["is inspected by", "6066"],
      ["inspection involvement", "6066"],
      ["is inspector in", "1986"],
      ["inspects", "1986"],
    ]);
    expect(facts.slice(1).every((f) => f.partial_definition === "")).toBe(true);
  });

  it("skips empty rows, trims the names and looks up only what was picked", async () => {
    lookups.length = 0;
    const facts = await writer().generateFacts(
      {
        ...inspection,
        name: " involvement as inspector ",
        supertypes: [INVOLVEMENT_AS_PERFORMER, null],
        definitions: ["that checks the result", ""],
        role2: null,
        phrases: { forward: [" has as inspector "], inverse: [" "] },
      },
      options,
    );

    expect(lookups).toEqual([[INVOLVEMENT_AS_PERFORMER]]);
    expect(rows(facts).map((r) => [r.lh, r.rel[0], r.rh])).toEqual([
      [
        RELATION,
        "1146",
        [INVOLVEMENT_AS_PERFORMER, "involvement as performer"],
      ],
      [["1", "has as inspector"], "6066", RELATION],
    ]);
  });

  it("refuses a model without the payload tag", async () => {
    await expect(
      writer().generateFacts(
        { uid: "1", name: "inspection", nature: "kind", category: "relation" },
        options,
      ),
    ).rejects.toThrow("Kind of Relation form's payload");
  });
});

// A misspelt field fails to compile: the writer takes the typed payload.
export function misspeltPayloadFailsToCompile(w: RelationWriter) {
  return w.generateFacts({
    ...inspection,
    // @ts-expect-error the payload has `role2`, not `required_role2`
    required_role2: INSPECTOR,
  });
}
