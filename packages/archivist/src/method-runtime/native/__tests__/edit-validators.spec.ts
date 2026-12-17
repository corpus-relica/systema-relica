import { ASSERT_VALIDATORS } from "../native-registry";
import type { MethodContext } from "../../method-runtime.types";
import { Uid } from "@relica/types";

/**
 * #1262: the checks behind `changeSupertype` (`supertypeChangeValid`),
 * `reclassify` (`classificationChangeValid`) and the end state of both
 * (`endsGrounded`). Facts, lineages and categories are mocked; the queries
 * are answered from the small fact table below.
 */

const CALLER = "1000";
const HIDDEN = "2000";
const ANYTHING = "730000";

type Row = { lh: Uid; rel: Uid; rh: Uid; coll: Uid; name: string };

// lh > rel > rh in a collection; `name` is the lh's name on that fact.
const FACTS: Row[] = [
  {
    lh: "730044",
    rel: "1146",
    rh: ANYTHING,
    coll: CALLER,
    name: "physical object",
  },
  { lh: "30", rel: "1146", rh: "730044", coll: CALLER, name: "dog" },
  { lh: "31", rel: "1146", rh: "30", coll: CALLER, name: "poodle" },
  { lh: "32", rel: "1146", rh: "30", coll: CALLER, name: "toy dog" },
  { lh: "33", rel: "1146", rh: "31", coll: CALLER, name: "miniature poodle" },
  { lh: "34", rel: "1146", rh: "99", coll: CALLER, name: "orphan kind" },
  { lh: "35", rel: "1146", rh: "160170", coll: CALLER, name: "barker" },
  { lh: "36", rel: "1146", rh: "730044", coll: HIDDEN, name: "hidden kind" },
  { lh: "37", rel: "1146", rh: ANYTHING, coll: CALLER, name: "gadget" },
  { lh: "38", rel: "1146", rh: "37", coll: CALLER, name: "widget" },
  { lh: "39", rel: "1146", rh: "790229", coll: CALLER, name: "priority" },
  { lh: "40", rel: "1726", rh: "41", coll: CALLER, name: "blue" },
  { lh: "50", rel: "1225", rh: "31", coll: CALLER, name: "Fido" },
  { lh: "51", rel: "1225", rh: "31", coll: CALLER, name: "Rex" },
  { lh: "51", rel: "1225", rh: "32", coll: CALLER, name: "Rex" },
  { lh: "52", rel: "1225", rh: "31", coll: HIDDEN, name: "Hidden dog" },
  { lh: "53", rel: "1225", rh: "34", coll: CALLER, name: "Stray" },
];

const LINEAGES: Record<Uid, Uid[]> = {
  "30": ["30", "730044", ANYTHING],
  "31": ["31", "30", "730044", ANYTHING],
  "32": ["32", "30", "730044", ANYTHING],
  "33": ["33", "31", "30", "730044", ANYTHING],
  "34": ["34", "99"],
  "35": ["35", "160170", "790229", ANYTHING],
  "36": ["36", "730044", ANYTHING],
  "37": ["37", ANYTHING],
  "38": ["38", "37", ANYTHING],
  "39": ["39", "790229", ANYTHING],
  "730044": ["730044", ANYTHING],
  [ANYTHING]: [ANYTHING],
};

const CATEGORIES: Record<Uid, string> = {
  "30": "physical object",
  "31": "physical object",
  "32": "physical object",
  "33": "physical object",
  "35": "role",
  "36": "physical object",
  "39": "aspect",
  "730044": "physical object",
};

function makeCtx(
  opts: {
    visibleCollections?: Uid[];
    lineages?: Record<Uid, Uid[]>;
  } = {},
) {
  const scope = opts.visibleCollections ?? [CALLER];
  const lineages = opts.lineages ?? LINEAGES;
  const reaches = (u: Uid) => (lineages[u] ?? []).includes(ANYTHING);
  const execQuery = jest.fn(async (sql: string, params: unknown[]) => {
    const uid = params[0] as Uid;
    if (sql.includes("AS grounded")) {
      // groundingQuery (#1073), with no change: from the mocked lineages.
      return (params[0] as Uid[]).map((u) => ({
        uid: u,
        exists: true,
        lineage: reaches(u),
        grounded:
          reaches(u) ||
          FACTS.some((f) => f.lh === u && f.rel === "1225" && reaches(f.rh)),
      }));
    }
    if (sql.includes("SELECT lh_object_name")) {
      const coll = params[1] as Uid[];
      const row = FACTS.find(
        (f) =>
          f.lh === uid &&
          ["1146", "1726", "1225"].includes(f.rel) &&
          coll.includes(f.coll),
      );
      return row ? [{ lh_object_name: row.name }] : [];
    }
    if (sql.includes("rel_type_uid IN ('1146', '1225', '1726')")) {
      const coll = params[1] as Uid[];
      return FACTS.some((f) => f.lh === uid && coll.includes(f.coll))
        ? [{}]
        : [];
    }
    if (sql.includes("$3::text IS NULL")) {
      const [lh, rel, rh, coll] = params as [Uid, Uid, Uid | null, Uid[]];
      return FACTS.some(
        (f) =>
          f.lh === lh &&
          f.rel === rel &&
          (rh == null || f.rh === rh) &&
          coll.includes(f.coll),
      )
        ? [{}]
        : [];
    }
    if (sql.includes("rel_type_uid = '1146' LIMIT 1")) {
      return FACTS.some((f) => f.lh === uid && f.rel === "1146") ? [{}] : [];
    }
    if (sql.includes("SELECT DISTINCT rh_object_uid")) {
      return FACTS.filter((f) => f.lh === uid && f.rel === "1225").map((f) => ({
        rh_object_uid: String(f.rh),
      }));
    }
    throw new Error(`unexpected query: ${sql}`);
  });
  const ctx = {
    graphService: { execQuery },
    cacheService: {
      lineageOf: jest.fn(async (u: Uid) => lineages[u] ?? []),
    },
    gellishBaseService: {
      _getCategoryInternal: jest.fn(
        async (u: Uid) => CATEGORIES[u] ?? "anything",
      ),
    },
    visibleCollections: scope,
    params: {},
  } as unknown as MethodContext;
  return { ctx, execQuery };
}

const supertype = ASSERT_VALIDATORS.supertypeChangeValid;
const classification = ASSERT_VALIDATORS.classificationChangeValid;
const grounded = ASSERT_VALIDATORS.endsGrounded;

describe("supertypeChangeValid (#1262)", () => {
  it("lets a kind move to another kind of its category", async () => {
    const { ctx } = makeCtx();
    // poodle: dog → toy dog
    await expect(supertype(ctx, ["31", "30", "32"])).resolves.toEqual({
      valid: true,
    });
  });

  it("lets a kind move up to an ancestor", async () => {
    const { ctx } = makeCtx();
    // miniature poodle: poodle → dog
    await expect(supertype(ctx, ["33", "31", "30"])).resolves.toEqual({
      valid: true,
    });
  });

  it("lets a kind leave a supertype in no category for a real one", async () => {
    const { ctx } = makeCtx();
    // gadget: anything → physical object; widget: gadget → dog
    await expect(supertype(ctx, ["37", ANYTHING, "730044"])).resolves.toEqual({
      valid: true,
    });
    await expect(supertype(ctx, ["38", "37", "30"])).resolves.toEqual({
      valid: true,
    });
  });

  it("refuses a from that isn't a current supertype", async () => {
    const { ctx } = makeCtx();
    expect(await supertype(ctx, ["31", "32", "730044"])).toEqual({
      valid: false,
      message: '"toy dog" (32) isn\'t a supertype of "poodle" (31)',
    });
  });

  it("refuses an individual, pointing at reclassify", async () => {
    const { ctx } = makeCtx();
    const verdict = await supertype(ctx, ["50", "31", "32"]);
    expect(verdict.valid).toBe(false);
    expect(verdict.message).toBe(
      '"Fido" (50) isn\'t a kind: an individual is moved with reclassify',
    );
  });

  it("refuses moving to the same supertype, or to itself", async () => {
    const { ctx } = makeCtx();
    expect((await supertype(ctx, ["31", "30", "30"])).message).toBe(
      '"poodle" (31) is already a subtype of "dog" (30)',
    );
    expect((await supertype(ctx, ["31", "30", "31"])).message).toBe(
      '"poodle" (31) can\'t be its own supertype',
    );
  });

  it("refuses a cycle: a kind under the kind", async () => {
    const { ctx } = makeCtx();
    // poodle: dog → miniature poodle (which is under poodle)
    expect((await supertype(ctx, ["31", "30", "33"])).message).toBe(
      '"miniature poodle" (33) is under "poodle" (31), so it can\'t become its supertype (that would be a cycle)',
    );
  });

  it("refuses a to that isn't a kind, or doesn't reach anything", async () => {
    const { ctx } = makeCtx();
    expect((await supertype(ctx, ["31", "30", "40"])).message).toBe(
      '"blue" (40) isn\'t a kind',
    );
    expect((await supertype(ctx, ["31", "30", "34"])).message).toBe(
      '"orphan kind" (34) doesn\'t reach "anything" (730000), so nothing under it would either',
    );
  });

  it("refuses a change of category", async () => {
    const { ctx } = makeCtx();
    // poodle: dog (physical object) → barker (role)
    expect((await supertype(ctx, ["31", "30", "35"])).message).toBe(
      '"poodle" (31) is under "dog" (30), a physical object, and "barker" (35) is a role: a kind keeps its category',
    );
    // and into no category
    expect((await supertype(ctx, ["31", "30", "37"])).message).toMatch(
      /is in no category: a kind keeps/,
    );
  });

  it("refuses opaquely when the caller can't see one of the three", async () => {
    const { ctx } = makeCtx();
    const opaque = {
      valid: false,
      message:
        "changeSupertype: your privileges do not permit changing the supertype of 31",
    };
    expect(await supertype(ctx, ["31", "30", "36"])).toEqual(opaque);
    const { ctx: empty } = makeCtx({ visibleCollections: [] });
    expect(await supertype(empty, ["31", "30", "32"])).toEqual(opaque);
  });

  it("needs exactly three arguments", async () => {
    const { ctx } = makeCtx();
    await expect(supertype(ctx, ["31", "30"])).rejects.toThrow(
      /expects 3 argument/,
    );
  });
});

describe("classificationChangeValid (#1262)", () => {
  it("lets an individual move from one kind to another", async () => {
    const { ctx } = makeCtx();
    // Fido: poodle → toy dog
    await expect(classification(ctx, ["50", "31", "32"])).resolves.toEqual({
      valid: true,
    });
  });

  it("refuses a from it isn't classified as", async () => {
    const { ctx } = makeCtx();
    expect((await classification(ctx, ["50", "32", "30"])).message).toBe(
      '"Fido" (50) isn\'t classified as "toy dog" (32)',
    );
  });

  it("refuses a kind, pointing at changeSupertype", async () => {
    const { ctx } = makeCtx();
    expect((await classification(ctx, ["31", "30", "32"])).message).toBe(
      '"poodle" (31) is a kind: a kind is moved with changeSupertype',
    );
  });

  it("refuses a kind it already has, the same kind included", async () => {
    const { ctx } = makeCtx();
    expect((await classification(ctx, ["51", "31", "32"])).message).toBe(
      '"Rex" (51) is already classified as "toy dog" (32)',
    );
    expect((await classification(ctx, ["50", "31", "31"])).message).toBe(
      '"Fido" (50) is already classified as "poodle" (31)',
    );
  });

  it("refuses a new kind that isn't a kind, or doesn't reach anything", async () => {
    const { ctx } = makeCtx();
    expect((await classification(ctx, ["50", "31", "40"])).message).toBe(
      '"blue" (40) isn\'t a kind',
    );
    expect((await classification(ctx, ["50", "31", "34"])).message).toMatch(
      /"orphan kind" \(34\) doesn't reach "anything"/,
    );
  });

  it("refuses a change of category (#1338)", async () => {
    const { ctx } = makeCtx();
    // a dog can't become a role, nor an aspect that would belong to nothing
    expect((await classification(ctx, ["50", "31", "35"])).message).toBe(
      '"Fido" (50) is classified as "poodle" (31), a physical object, and "barker" (35) is a role: an individual keeps its category',
    );
    expect((await classification(ctx, ["50", "31", "39"])).message).toBe(
      '"Fido" (50) is classified as "poodle" (31), a physical object, and "priority" (39) is an aspect: an individual keeps its category',
    );
    // nor move into no category
    expect((await classification(ctx, ["50", "31", "37"])).message).toMatch(
      /"gadget" \(37\) is in no category: an individual keeps its category/,
    );
  });

  it("lets an individual of a kind in no category move to a real one", async () => {
    const { ctx } = makeCtx();
    // Stray: orphan kind (no category) → poodle
    await expect(classification(ctx, ["53", "34", "31"])).resolves.toEqual({
      valid: true,
    });
  });

  it("refuses opaquely when the caller can't see one of the three", async () => {
    const { ctx } = makeCtx();
    const opaque = {
      valid: false,
      message: "reclassify: your privileges do not permit reclassifying 52",
    };
    expect(await classification(ctx, ["52", "31", "32"])).toEqual(opaque);
    expect((await classification(ctx, ["50", "31", "36"])).message).toBe(
      "reclassify: your privileges do not permit reclassifying 50",
    );
  });
});

describe("endsGrounded (#1262)", () => {
  it("passes a kind whose lineage reaches anything", async () => {
    const { ctx } = makeCtx();
    await expect(grounded(ctx, ["31"])).resolves.toEqual({ valid: true });
  });

  it("passes an individual with a classification under a grounded kind", async () => {
    const { ctx } = makeCtx();
    await expect(grounded(ctx, ["50"])).resolves.toEqual({ valid: true });
  });

  it("refuses a kind whose lineage no longer reaches anything", async () => {
    const { ctx } = makeCtx({ lineages: { ...LINEAGES, "31": [] } });
    expect(await grounded(ctx, ["31"])).toEqual({
      valid: false,
      message:
        '"poodle" (31) would be left with no supertype or classification that reaches "anything" (730000)',
    });
  });

  it("refuses an individual whose only kind doesn't reach anything", async () => {
    const { ctx } = makeCtx();
    expect((await grounded(ctx, ["53"])).valid).toBe(false);
  });

  it("reads classifications in every collection: grounding is taxonomy", async () => {
    const { ctx } = makeCtx({ visibleCollections: [] });
    await expect(grounded(ctx, ["52"])).resolves.toEqual({ valid: true });
  });
});
