import {
  FactNames,
  anyStoredNameQuery,
  relationWordingQuery,
} from "../fact-names";
import {
  publicCollectionsQuery,
  publicGroupQuery,
} from "../public-collections";
import { compareUids, Uid } from "@relica/types";

const OWN = "500";
const PUBLIC = "600";
const HIDDEN = "700";

type Row = Record<string, any>;
const fact = (
  lh: Uid,
  lhName: string,
  rel: Uid,
  rh: Uid,
  rhName: string,
  fact_uid: Uid | null,
  collection_uid: Uid | null = null,
): Row => ({
  fact_uid,
  lh_object_uid: lh,
  lh_object_name: lhName,
  rel_type_uid: rel,
  rh_object_uid: rh,
  rh_object_name: rhName,
  collection_uid,
});
const kind = (uid: Uid, name: string, fu: Uid) =>
  fact(uid, name, "1146", "2850", "relation", fu);
const phrase = (
  rel: Uid,
  text: string,
  fu: Uid | null,
  coll: Uid | null = null,
) => fact(rel, text, "6066", rel, "", fu, coll);
const inverse = (rel: Uid, text: string, fu: Uid) =>
  fact(rel, text, "1986", rel, "", fu);
const otherName = (rel: Uid, text: string, fu: Uid) =>
  fact(rel, text, "1981", rel, "", fu);

const GRAPH: Row[] = [
  kind("1225", "classification of an individual thing", "10"),
  phrase("1225", "is classified as a", "11"),
  otherName("1225", "classification", "12"),
  kind("1254", "composition of an occurrence", "20"),
  kind("5530", "by definition being involved as concerned", "30"),
  phrase("5530", "is by definition intended as indergoer of a", "31"),
  inverse("5530", "is by definition concerning a", "32"),
  kind("5138", "being located in a physical object", "40"),
  phrase("5138", "is a location that includes", "41"),
  inverse("5138", "is located in", "42"),
  kind("5139", "residing in", "45"),
  kind("4692", "containment of an individual physical object", "36"),
  phrase("4692", "is contained by", "37"),
  inverse("4692", "is container of", "38"),
  kind("1985", "active name for a term for a kind of occurrence", "46"),
  phrase("1985", "is a passive form of", "47"),
  inverse("1985", "is an active form of", "48"),
  kind("5644", "involvement as participant", "50"),
  phrase("5644", "is involved as participant in", "2000000051", HIDDEN),
  phrase("5644", "has as participant", "2000000052", PUBLIC),
  inverse("5644", "is participant in", "53"),
  fact("1000000001", "teapot", "1225", "730044", "physical object", "60"),
  fact("730000", "anything", "1146", "730000", "", "70"),
  fact("42", "", "1", "730000", "anything", "71"),
];

function harness() {
  const execQuery = jest.fn(async (query: string, params: any[]) => {
    const uids: Uid[] = params[0] ?? [];
    if (query === relationWordingQuery) {
      return GRAPH.filter(
        (f) =>
          uids.includes(f.lh_object_uid) &&
          (f.rel_type_uid === "1146" ||
            (["6066", "1986", "1981"].includes(f.rel_type_uid) &&
              f.rh_object_uid === f.lh_object_uid)),
      )
        .sort((a, b) => compareUids(a.fact_uid, b.fact_uid))
        .map((f) => ({
          uid: f.lh_object_uid,
          rel_type_uid: f.rel_type_uid,
          name: f.lh_object_name,
          collection_uid: f.collection_uid,
        }));
    }
    if (query === publicCollectionsQuery) return [{ uid: PUBLIC }];
    if (query === anyStoredNameQuery) {
      return GRAPH.flatMap((f) => [
        ...(uids.includes(f.lh_object_uid) && f.lh_object_name
          ? [{ uid: f.lh_object_uid, name: f.lh_object_name }]
          : []),
        ...(uids.includes(f.rh_object_uid) && f.rh_object_name
          ? [{ uid: f.rh_object_uid, name: f.rh_object_name }]
          : []),
      ]);
    }
    throw new Error("unexpected query");
  });
  const getNames = jest.fn(async (uid: Uid) => {
    const named = GRAPH.find(
      (f) =>
        f.lh_object_uid === uid &&
        ["1146", "1225", "1726"].includes(f.rel_type_uid) &&
        f.lh_object_uid !== f.rh_object_uid,
    );
    return named ? [named.lh_object_name] : [];
  });
  const allDescendantsOf = jest.fn(async (uid: Uid) =>
    uid === "5138" ? ["5139", "4692"] : [],
  );
  return {
    names: new FactNames(
      { execQuery } as any,
      { getNames } as any,
      { allDescendantsOf } as any,
    ),
    execQuery,
    getNames,
  };
}

const write = (rel: Uid, relName = "", extra: Row = {}) => ({
  lh_object_uid: "1000000001",
  lh_object_name: "teapot",
  rel_type_uid: rel,
  rel_type_name: relName,
  rh_object_uid: "730044",
  rh_object_name: "physical object",
  collection_uid: OWN,
  ...extra,
});

describe("FactNames.complete: the relation's name (#1109)", () => {
  it("names an unnamed relation by its forward phrase", async () => {
    const facts = [write("1225")];
    await harness().names.complete(facts, [OWN, PUBLIC]);
    expect(facts[0].rel_type_name).toBe("is classified as a");
  });

  it("turns the formal name into the phrase, and keeps any other phrase", async () => {
    const facts = [
      write("1225", "classification of an individual thing"),
      write("5644", "is participant in"),
    ];
    await harness().names.complete(facts, [OWN, PUBLIC]);
    expect(facts.map((f) => f.rel_type_name)).toEqual([
      "is classified as a",
      "is participant in",
    ]);
  });

  it("uses the relation's name when it has no phrase", async () => {
    const facts = [write("1254")];
    await harness().names.complete(facts, null);
    expect(facts[0].rel_type_name).toBe("composition of an occurrence");
  });

  it("counts global and public phrases, and those in the writer's collections", async () => {
    const own = [write("5644")];
    await harness().names.complete(own, [OWN]);
    expect(own[0].rel_type_name).toBe("has as participant");

    const hidden = [write("5644")];
    await harness().names.complete(hidden, [OWN, HIDDEN]);
    expect(hidden[0].rel_type_name).toBe("is involved as participant in");

    const internal = [write("5644")];
    await harness().names.complete(internal, null);
    expect(internal[0].rel_type_name).toBe("has as participant");
  });

  it("keeps the formal name for a swapped-tag relation", async () => {
    const facts = [
      write("5530"),
      write("5530", "by definition being involved as concerned"),
      write("5530", "is by definition concerning a"),
    ];
    await harness().names.complete(facts, null);
    expect(facts.map((f) => f.rel_type_name)).toEqual([
      "by definition being involved as concerned",
      "by definition being involved as concerned",
      "is by definition concerning a",
    ]);
  });

  it("names 5138 and its subtypes in the stored order, located first", async () => {
    const facts = [
      write("5138", "being located in a physical object"),
      write("5139"),
      write("4692"),
    ];
    await harness().names.complete(facts, null);
    expect(facts.map((f) => f.rel_type_name)).toEqual([
      "is located in",
      "residing in",
      "is contained by",
    ]);
  });

  it("turns a relation's other name (1981) into its phrase (#17)", async () => {
    const facts = [write("1225", "classification")];
    await harness().names.complete(facts, null);
    expect(facts[0].rel_type_name).toBe("is classified as a");
  });

  it("names an active form by its role-1-first phrase, tagged inverse", async () => {
    const facts = [
      fact("1000000001", "brewing", "1985", "1000000001", "teapot", null),
      fact("1000000001", "brews", "1985", "1000000001", "teapot", null),
    ];
    facts[1].rel_type_name = "active name for a term for a kind of occurrence";
    await harness().names.complete(facts, null);
    expect(facts.map((f) => f.rel_type_name)).toEqual([
      "is an active form of",
      "is an active form of",
    ]);
  });

  it("names a relation made in the same batch from the batch", async () => {
    const facts = [
      fact("1000000077", "is a teacup of", "1146", "2850", "relation", null),
      phrase("1000000077", "holds tea for", null),
      write("1000000077", "is a teacup of"),
    ];
    await harness().names.complete(facts, [OWN]);
    expect(facts[2].rel_type_name).toBe("holds tea for");
  });

  it("leaves temporary relations to the writer", async () => {
    const facts = [write("7")];
    const { names, execQuery } = harness();
    await names.complete(facts, null);
    expect(facts[0].rel_type_name).toBe("");
    expect(execQuery).not.toHaveBeenCalledWith(
      relationWordingQuery,
      expect.anything(),
    );
  });
});

describe("FactNames.complete: the things' names (#1109)", () => {
  it("fills an empty name from the batch, then from the thing's defining names", async () => {
    const facts = [
      write("1225", "", { lh_object_uid: "1000000009", lh_object_name: "cup" }),
      write("1225", "", {
        lh_object_uid: "1000000009",
        lh_object_name: "",
        rh_object_name: "",
      }),
    ];
    await harness().names.complete(facts, null);
    expect(facts[1]).toMatchObject({
      lh_object_name: "cup",
      rh_object_name: "physical object",
    });
  });

  it("falls back to a stored name for a thing with no defining fact", async () => {
    const facts = [
      write("1225", "", {
        lh_object_uid: "1000000001",
        lh_object_name: "",
        rh_object_uid: "730000",
        rh_object_name: "",
      }),
    ];
    await harness().names.complete(facts, null);
    expect(facts[0]).toMatchObject({
      lh_object_name: "teapot",
      rh_object_name: "anything",
    });
  });

  it("never fills a name row's left side or a symbol's right side", async () => {
    const synonym = fact("1000000001", "", "1981", "1000000001", "", null);
    const symbol = fact("1000000001", "", "5523", "1000000001", "", null);
    await harness().names.complete([synonym, symbol], null);
    expect(synonym).toMatchObject({
      lh_object_name: "",
      rh_object_name: "teapot",
    });
    expect(symbol).toMatchObject({ lh_object_name: "", rh_object_name: "" });
  });

  it("leaves temporary things and sent names alone", async () => {
    const facts = [
      write("1225", "", { lh_object_uid: "3", lh_object_name: "" }),
      write("1225", "", { rh_object_name: "kettle" }),
    ];
    const { names, getNames } = harness();
    await names.complete(facts, null);
    expect(facts[0].lh_object_name).toBe("");
    expect(facts[1].rh_object_name).toBe("kettle");
    expect(getNames).not.toHaveBeenCalledWith("3");
  });

  it("names a # number no fact names yet by its written text, and keeps a stored name (#28, #30)", async () => {
    const facts = [
      write("5025", "has on scale a value equal to", {
        rh_object_uid: "#340E-2",
        rh_object_name: "",
      }),
      write("5025", "has on scale a value equal to", {
        rh_object_uid: "#1000000",
        rh_object_name: "1,000,000",
      }),
      write("1726", "is a qualification of", {
        lh_object_uid: "#-5",
        lh_object_name: "",
        rh_object_uid: "730000",
        rh_object_name: "anything",
      }),
    ];
    await harness().names.complete(facts, null);
    expect(facts[0].rh_object_name).toBe("3.40");
    expect(facts[1].rh_object_name).toBe("1,000,000");
    expect(facts[2].lh_object_name).toBe("-5");
  });
});

describe("public collections (#182)", () => {
  it("reads public collections from global membership facts only", async () => {
    const { names, execQuery } = harness();
    await names.relationWordings([{ rel_type_uid: "5644" }], []);

    expect(execQuery).toHaveBeenCalledWith(publicCollectionsQuery, []);
    expect(publicCollectionsQuery).toContain(publicGroupQuery);
    expect(
      publicCollectionsQuery.match(/collection_uid IS NULL/g),
    ).toHaveLength(2);
    expect(publicGroupQuery).toContain("collection_uid IS NULL");
  });
});
