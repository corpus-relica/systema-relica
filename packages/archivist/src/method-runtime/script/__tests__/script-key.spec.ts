import type { MethodScriptStep } from "@relica/websocket-contracts";
import { canonicalJson, normalisedRows, scriptKey } from "../script-key";
import { Uid } from "@relica/types";

/**
 * #1276: a script's key is the same for two runs that write the same facts
 * with different new UIDs, and differs when anything else differs.
 */
describe("scriptKey (#1276)", () => {
  const steps: MethodScriptStep[] = [
    { let: "neo", target: "730044", method: "create", args: { name: "Neo" } },
    { target: "$neo", method: "addAlias", args: { name: "Mr. Anderson" } },
  ];

  /** One run's facts: a new thing classified, then named. */
  const run = (thing: Uid, f1: Uid, f2: Uid, name = "Neo") => ({
    steps,
    collectionUid: "500",
    created: [
      {
        fact_uid: f2,
        lh_object_uid: thing,
        lh_object_name: "Mr. Anderson",
        rel_type_uid: "1981",
        rh_object_uid: thing,
        rh_object_name: name,
        collection_uid: "500",
        created_at: new Date(),
        effective_from: "2026-10-08T10:00:00Z",
      },
      {
        fact_uid: f1,
        lh_object_uid: thing,
        lh_object_name: name,
        rel_type_uid: "1225",
        rh_object_uid: "730044",
        rh_object_name: "physical object",
        collection_uid: "500",
        created_at: new Date(),
        effective_from: "2026-10-08T10:00:00Z",
      },
    ],
    deletedFactUids: ["2000000123"],
    mintedEntityUids: [thing],
    createdFactUids: [f1, f2],
  });

  it("is the same for two runs that mint different UIDs at different times", () => {
    const dryRun = scriptKey(run("1000000500", "2000000600", "2000000601"));
    const commit = scriptKey({
      ...run("1000000900", "2000000950", "2000000951"),
      created: run("1000000900", "2000000950", "2000000951").created.map(
        (row) => ({
          ...row,
          effective_from: "2026-10-09T08:00:00Z",
        }),
      ),
    });
    expect(commit).toBe(dryRun);
  });

  it("differs when the script differs", () => {
    const base = run("1000000500", "2000000600", "2000000601");
    const edited = {
      ...base,
      steps: [steps[0], { ...steps[1], args: { name: "Thomas" } }],
    };
    expect(scriptKey(edited)).not.toBe(scriptKey(base));
  });

  it("differs when the facts differ, e.g. a name changed since", () => {
    expect(
      scriptKey(run("1000000500", "2000000600", "2000000601", "Neo")),
    ).not.toBe(
      scriptKey(run("1000000900", "2000000950", "2000000951", "The One")),
    );
  });

  it("differs when a thing the script found is now a different thing", () => {
    // Same facts, but the "thing" was found, not minted: its UID counts.
    const found = {
      ...run("1000000500", "2000000600", "2000000601"),
      mintedEntityUids: [],
    };
    const other = {
      ...run("1000000501", "2000000600", "2000000601"),
      mintedEntityUids: [],
    };
    expect(scriptKey(found)).not.toBe(scriptKey(other));
  });

  it("differs when the run deletes different facts, or writes elsewhere", () => {
    const base = run("1000000500", "2000000600", "2000000601");
    expect(scriptKey({ ...base, deletedFactUids: [] })).not.toBe(
      scriptKey(base),
    );
    expect(scriptKey({ ...base, collectionUid: "501" })).not.toBe(
      scriptKey(base),
    );
  });

  it("names the run's own UIDs by first appearance, in creation order", () => {
    const rows = normalisedRows(
      [
        {
          fact_uid: "12",
          lh_object_uid: "7",
          rel_type_uid: "4996",
          rh_object_uid: "11",
        },
        {
          fact_uid: "11",
          lh_object_uid: "7",
          rel_type_uid: "1225",
          rh_object_uid: "40",
        },
      ],
      ["7"],
      ["11", "12"],
    );
    expect(rows).toEqual([
      { lh_object_uid: "new#1", rel_type_uid: "1225", rh_object_uid: "40" },
      { lh_object_uid: "new#1", rel_type_uid: "4996", rh_object_uid: "fact#1" },
    ]);
  });

  it("writes canonical JSON whatever the key order", () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: null }] })).toBe(
      canonicalJson({ a: [{ c: null, d: 2 }], b: 1 }),
    );
  });
});

/**
 * #1454: a method's facts carry who called it (author, author_uid), and the
 * key hashes both, so a script commits only under the caller whose rows were
 * reviewed. Another caller writes other rows: the commit is refused as
 * `changed` (decision P1).
 */
describe("scriptKey caller (#1454)", () => {
  const steps: MethodScriptStep[] = [
    { target: "730044", method: "create", args: { name: "Neo" } },
  ];
  const run = (
    thing: Uid,
    factUid: Uid,
    author: string,
    authorUid: string | null,
  ) => ({
    steps,
    collectionUid: "500",
    created: [
      {
        fact_uid: factUid,
        lh_object_uid: thing,
        lh_object_name: "Neo",
        rel_type_uid: "1225",
        rh_object_uid: "730044",
        rh_object_name: "physical object",
        collection_uid: "500",
        author,
        author_uid: authorUid,
        created_at: new Date(),
      },
    ],
    deletedFactUids: [],
    mintedEntityUids: [thing],
    createdFactUids: [factUid],
  });

  it("the same caller gives the same key and another caller another", () => {
    const benson = scriptKey(
      run("1000000500", "2000000600", "benson", "1000006983"),
    );
    // the same caller, other new UIDs: the same key
    expect(
      scriptKey(run("1000000900", "2000000950", "benson", "1000006983")),
    ).toBe(benson);
    // only the author differs
    expect(
      scriptKey(run("1000000500", "2000000600", "HugoEbris", "1000006983")),
    ).not.toBe(benson);
    // only the person UID differs (and none at all)
    expect(
      scriptKey(run("1000000500", "2000000600", "benson", "1000000081")),
    ).not.toBe(benson);
    expect(scriptKey(run("1000000500", "2000000600", "benson", null))).not.toBe(
      benson,
    );
    // the normalised rows say why: both columns are kept
    const [row] = normalisedRows(
      run("1000000500", "2000000600", "benson", "1000006983").created,
      [],
      [],
    ) as any[];
    expect([row.author, row.author_uid]).toEqual(["benson", "1000006983"]);
  });
});
