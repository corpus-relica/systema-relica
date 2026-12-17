import { describe, it, expect } from "@jest/globals";
import { materializeSession, previewKey } from "../session/materialize";
import type { PayloadWriter } from "../session/materialize";
import { Uid, tempUid } from "@relica/types";

/** The temp after `uid`, as the writers number new values. */
const after = (uid: Uid, n: number): Uid => tempUid(Number(uid) + n);

// #1163: one batch from several payloads; review finding: a new value two
// payloads add to the same stored aspect kind is written once. Drafts are
// known by negative text ids ("-1", …) and a reference to one is a
// `{draft: id}` marker (#31).

const kind = (uid: Uid, name: string, aspects: any[] = []) =>
  ({
    modelType: "kind-of-physical-object",
    uid,
    name,
    nature: "kind",
    category: "physical-object",
    definitions: ["that is new"],
    supertypes: ["1000000500"],
    defining_aspects: aspects,
    defining_components: [],
    intended_functions: [],
    defining_roles: [],
    alt_names: { synonyms: [], abbrevs: [], codes: [] },
    meta: { collection: { uid: null, name: "" } },
  }) as any;

/** Writes a 1726 fact for each new value, numbered after the kind's temp. */
const writer: PayloadWriter & { seen: any[] } = {
  seen: [],
  async writeModel(model) {
    writer.seen.push(JSON.parse(JSON.stringify(model)));
    const facts: any[] = [
      {
        lh_object_uid: model.uid,
        lh_object_name: model.name,
        rel_type_uid: "1146",
        rh_object_uid: "1000000500",
      },
    ];
    let n = 1;
    for (const row of model.defining_aspects) {
      if (row.newValue) {
        facts.push({
          lh_object_uid: after(model.uid, n++),
          lh_object_name: row.newValue.name,
          rel_type_uid: "1726",
          rh_object_uid: row.aspect,
        });
      }
    }
    return { facts, validation: { errors: [], warnings: [] } };
  },
};

describe("materializeSession", () => {
  it("adds a new value once when two payloads type it for the same stored aspect", async () => {
    writer.seen.length = 0;
    const row = {
      name: "",
      aspect: "550010",
      value: null,
      newValue: { name: "Electric", definition: "" },
    };
    const result = await materializeSession(
      [
        {
          draftUid: "-2",
          name: "hub motor",
          category: "physical-object",
          label: "Kind",
          payload: kind("-2", "hub motor", [row]),
        },
        {
          draftUid: "-1",
          name: "e-bike",
          category: "physical-object",
          label: "Kind",
          payload: kind("-1", "e-bike", [
            { ...row, newValue: { name: "electric", definition: "" } },
          ]),
        },
      ],
      writer,
      { visibleCollections: ["1"] },
    );
    const values = result.facts.filter((f) => f.rel_type_uid === "1726");
    expect(values).toHaveLength(1);
    expect(writer.seen[1].defining_aspects[0]).toMatchObject({
      value: "2",
      newValue: null,
    });
  });

  it("reports a payload of the wrong shape instead of writing it", async () => {
    const bad = { ...kind("-1", "e-bike"), definitions: [{ x: 1 }] };
    const result = await materializeSession(
      [
        {
          draftUid: "-1",
          name: "e-bike",
          category: "physical-object",
          label: "Kind",
          payload: bad,
        },
      ],
      writer,
      { visibleCollections: ["1"] },
    );
    expect(result.facts).toEqual([]);
    expect(result.errors[0]).toContain("definitions");
  });

  it("keys the preview on the payloads, not the collection", () => {
    const a = kind("-1", "e-bike");
    const b = {
      ...kind("-1", "e-bike"),
      meta: { collection: { uid: "7", name: "x" } },
    };
    expect(
      previewKey([
        { draftUid: "-1", name: "", category: "", label: "", payload: a },
      ]),
    ).toBe(
      previewKey([
        { draftUid: "-1", name: "", category: "", label: "", payload: b },
      ]),
    );
  });
  it("numbers a payload that refers to one written after it (a child picking its parent, #1157)", async () => {
    const seen: any[] = [];
    // A 1146 for the kind, a new value numbered after it, and a 5536 to
    // whatever the payload's intended_functions name.
    const numbering: PayloadWriter = {
      async writeModel(model) {
        seen.push(JSON.parse(JSON.stringify(model)));
        const facts: any[] = [
          {
            lh_object_uid: model.uid,
            rel_type_uid: "1146",
            rh_object_uid: "1000000500",
          },
        ];
        let n = 1;
        for (const row of model.defining_aspects) {
          if (row.newValue) {
            facts.push({
              lh_object_uid: after(model.uid, n++),
              lh_object_name: row.newValue.name,
              rel_type_uid: "1726",
              rh_object_uid: row.aspect,
            });
          }
        }
        for (const uid of model.intended_functions) {
          facts.push({
            lh_object_uid: uid,
            rel_type_uid: "5536",
            rh_object_uid: model.uid,
          });
        }
        return { facts, validation: { errors: [], warnings: [] } };
      },
    };
    const aspect = (value: string) => ({
      name: "",
      aspect: "550010",
      value: null,
      newValue: { name: value, definition: "" },
    });
    // The child (written first) refers to its parent; the parent to the child.
    const child = {
      ...kind("-2", "hub motor", [aspect("Electric")]),
      intended_functions: [{ draft: "-1" }],
    };
    const parent = {
      ...kind("-1", "e-bike", [aspect("Red")]),
      intended_functions: [{ draft: "-2" }],
    };
    const result = await materializeSession(
      [
        {
          draftUid: "-2",
          name: "hub motor",
          category: "physical-object",
          label: "Kind",
          payload: child,
        },
        {
          draftUid: "-1",
          name: "e-bike",
          category: "physical-object",
          label: "Kind",
          payload: parent,
        },
      ],
      numbering,
      { visibleCollections: ["1"] },
    );
    expect(result.errors).toEqual([]);
    expect(result.temps.get("-2")).toBe("1");
    expect(result.temps.get("-1")).toBe("3"); // after the child's value, 2
    const by = (rel: Uid, lh: Uid) =>
      result.facts.find(
        (f) => f.rel_type_uid === rel && f.lh_object_uid === lh,
      );
    expect(by("1726", "2")?.lh_object_name).toBe("Electric");
    expect(by("1726", "4")?.lh_object_name).toBe("Red");
    expect(by("5536", "3")?.rh_object_uid).toBe("1"); // the child's reference to its parent
    expect(by("5536", "1")?.rh_object_uid).toBe("3");
  });
});
