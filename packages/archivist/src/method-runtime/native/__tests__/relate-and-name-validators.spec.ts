import { ASSERT_VALIDATORS } from "../native-registry";
import type { MethodContext } from "../../method-runtime.types";
import { Uid } from "@relica/types";

/**
 * #1269: the checks behind `relateTo` (`assert: factMayBeWritten`) and
 * `addAlias` (`assert: nameMayBeGiven`). Lineages, visibility, existing facts,
 * names and Submit's verdict are mocked; Submit's check itself is tested with
 * FactService.
 */

const CALLER = "1000";
const HIDDEN = "2000";

// Who is defined where (a defining fact on the left, in that collection).
const DEFINED_IN: Record<Uid, Uid> = {
  "10": CALLER, // Trinity
  "11": CALLER, // Neo
  "12": HIDDEN, // someone the caller can't see
  "20": CALLER, // a kind of relation
  "21": CALLER, // a kind of occurrence
  "22": CALLER, // a kind of physical object
};

const NAMES: Record<Uid, string> = {
  "10": "Trinity",
  "11": "Neo",
  "20": "being in love with",
  "21": "driving",
  "22": "car",
  "5644": "involvement as participant",
  "1190": "assembly of a part in a whole",
  "5151": "is a subtype of",
  "1981": "synonym",
  "4691": "translation of a term",
  "910040": "French",
  "42": "blue",
};

const LINEAGES: Record<Uid, Uid[]> = {
  "5644": ["4767", "2850", "730000"],
  "1190": ["4662", "2850", "730000"],
  "1146": ["2850", "730000"],
  "5151": ["1146", "2850", "730000"], // a subtype of specialization
  "1225": ["2850", "730000"],
  "1981": ["1980", "2850", "730000"],
  "1726": ["1146", "2850", "730000"],
};

const KINDS = new Set(["20", "21", "22"]);
const CATEGORIES: Record<Uid, string> = {
  "20": "relation",
  "21": "occurrence",
  "22": "physical object",
  "10": "physical object",
};
const LANGUAGES = new Set(["910040"]); // French > 1726 > natural language

function makeCtx(
  opts: {
    existing?: Record<string, unknown>[];
    verdict?: {
      valid: boolean;
      message?: string;
      validationErrors: { message: string }[];
    };
    params?: Record<string, unknown>;
    visibleCollections?: Uid[];
  } = {},
) {
  const execQuery = jest.fn(async (sql: string, params: unknown[]) => {
    const uid = params[0] as Uid;
    if (sql.includes("SELECT lh_object_name")) {
      return NAMES[uid] ? [{ lh_object_name: NAMES[uid] }] : [];
    }
    if (sql.includes("rel_type_uid IN ('1146', '1225', '1726')")) {
      const scope = params[1] as Uid[];
      return scope.includes(DEFINED_IN[uid]) ? [{ "?column?": 1 }] : [];
    }
    if (sql.includes("rel_type_uid = '1146' LIMIT 1")) {
      return KINDS.has(uid) ? [{ "?column?": 1 }] : [];
    }
    if (sql.includes("rel_type_uid = '1726' AND rh_object_uid")) {
      return LANGUAGES.has(uid) ? [{ "?column?": 1 }] : [];
    }
    throw new Error(`unexpected query: ${sql}`);
  });
  const checkBatch = jest.fn(
    async (_facts: unknown[]) =>
      opts.verdict ?? { valid: true, validationErrors: [] },
  );
  const ctx = {
    graphService: { execQuery },
    factService: {
      checkBatch,
      // FactService's duplicate rule (#810), pinned in duplicates.spec.
      duplicatesOf: jest.fn(async () =>
        (opts.existing ?? []).map((row) => ({
          index: 0,
          message: `${row.lh_object_name} ${row.rel_type_name} ${row.rh_object_name} already exists (fact ${row.fact_uid})`,
        })),
      ),
    },
    cacheService: {
      lineageOf: jest.fn(async (uid: Uid) => LINEAGES[uid] ?? []),
    },
    gellishBaseService: {
      _getCategoryInternal: jest.fn(
        async (uid: Uid) => CATEGORIES[uid] ?? "anything",
      ),
    },
    visibleCollections: opts.visibleCollections ?? [CALLER],
    params: opts.params ?? {},
  } as unknown as MethodContext;
  return { ctx, execQuery, checkBatch };
}

const mayBeWritten = ASSERT_VALIDATORS.factMayBeWritten;
const mayBeGiven = ASSERT_VALIDATORS.nameMayBeGiven;

describe("factMayBeWritten (#1269)", () => {
  it("lets a fact Submit accepts through, checking exactly that fact", async () => {
    const { ctx, checkBatch } = makeCtx();
    await expect(mayBeWritten(ctx, ["10", "5644", "11"])).resolves.toEqual({
      valid: true,
    });
    expect(checkBatch).toHaveBeenCalledWith([
      { lh_object_uid: "10", rel_type_uid: "5644", rh_object_uid: "11" },
    ]);
  });

  it.each([
    ["1146", "makes a kind: use createKind"],
    ["5151", "makes a kind: use createKind"],
    [
      "1225",
      "classifies an individual: use create, createOccurrence or reclassify",
    ],
    ["1981", "gives a thing a name: use addAlias"],
    ["1726", "qualifies a kind with a value: use addQualification"],
  ])(
    "refuses relation %s and its subtypes, pointing at their method",
    async (rel, msg) => {
      const { ctx, checkBatch } = makeCtx();
      const verdict = await mayBeWritten(ctx, ["10", rel, "11"]);
      expect(verdict.valid).toBe(false);
      expect(verdict.message).toContain(msg);
      expect(checkBatch).not.toHaveBeenCalled();
    },
  );

  it("refuses opaquely when an end isn't visible, naming neither", async () => {
    const { ctx } = makeCtx();
    const verdict = await mayBeWritten(ctx, ["10", "5644", "12"]);
    expect(verdict).toEqual({
      valid: false,
      message: "relateTo: your privileges do not permit relating 10 to 12",
    });
  });

  it("sees nothing with an empty scope", async () => {
    const { ctx } = makeCtx({ visibleCollections: [] });
    expect((await mayBeWritten(ctx, ["10", "5644", "11"])).valid).toBe(false);
  });

  it("refuses a fact that exists either way round, naming it", async () => {
    const { ctx, checkBatch } = makeCtx({
      existing: [
        {
          fact_uid: "2000001",
          lh_object_name: "Neo",
          rel_type_name: "has as participant",
          rh_object_name: "Trinity",
        },
      ],
    });
    await expect(mayBeWritten(ctx, ["10", "5644", "11"])).resolves.toEqual({
      valid: false,
      message: "Neo has as participant Trinity already exists (fact 2000001)",
    });
    expect(checkBatch).not.toHaveBeenCalled();
  });

  it("refuses with Submit's reasons", async () => {
    const { ctx } = makeCtx({
      verdict: {
        valid: false,
        message: "Batch validation failed",
        validationErrors: [
          {
            message:
              "(Trinity) can't play role1 (part) of relation (is a part of)",
          },
        ],
      },
    });
    await expect(mayBeWritten(ctx, ["10", "1190", "11"])).resolves.toEqual({
      valid: false,
      message: "(Trinity) can't play role1 (part) of relation (is a part of)",
    });
  });
});

describe("nameMayBeGiven (#1269)", () => {
  it.each(["1981", "1982", "1983", "5523"])(
    "lets relation %s name anything",
    async (rel) => {
      const { ctx } = makeCtx();
      await expect(mayBeGiven(ctx, ["10", rel])).resolves.toEqual({
        valid: true,
      });
    },
  );

  it("refuses a relation that isn't a name relation", async () => {
    const { ctx } = makeCtx();
    const verdict = await mayBeGiven(ctx, ["10", "4691"]);
    expect(verdict.valid).toBe(false);
    expect(verdict.message).toContain(
      `"translation of a term" (4691) isn't a name relation`,
    );
  });

  it("gives an inverse only to a kind of relation", async () => {
    const { ctx } = makeCtx();
    await expect(mayBeGiven(ctx, ["20", "1986"])).resolves.toEqual({
      valid: true,
    });
    await expect(mayBeGiven(ctx, ["10", "1986"])).resolves.toEqual({
      valid: false,
      message: `An inverse is a name for a kind of relation, and "Trinity" (10) isn't one`,
    });
  });

  it("gives a forward phrase (6066) only to a kind of relation (#17)", async () => {
    const { ctx } = makeCtx();
    await expect(mayBeGiven(ctx, ["20", "6066"])).resolves.toEqual({
      valid: true,
    });
    await expect(mayBeGiven(ctx, ["10", "6066"])).resolves.toEqual({
      valid: false,
      message: `A forward phrase is a name for a kind of relation, and "Trinity" (10) isn't one`,
    });
  });

  it("gives a noun or active form only to a kind of occurrence", async () => {
    const { ctx } = makeCtx();
    await expect(mayBeGiven(ctx, ["21", "1984"])).resolves.toEqual({
      valid: true,
    });
    await expect(mayBeGiven(ctx, ["21", "1985"])).resolves.toEqual({
      valid: true,
    });
    expect((await mayBeGiven(ctx, ["22", "1985"])).message).toBe(
      `An active form is a name for a kind of occurrence, and "car" (22) isn't one`,
    );
  });

  it("checks a given language is one", async () => {
    expect(
      await mayBeGiven(makeCtx({ params: { languageUid: "910040" } }).ctx, [
        "10",
        "1981",
      ]),
    ).toEqual({ valid: true });
    expect(
      await mayBeGiven(makeCtx({ params: { languageUid: "589211" } }).ctx, [
        "10",
        "1983",
      ]),
    ).toEqual({ valid: true });
    expect(
      await mayBeGiven(makeCtx({ params: { languageUid: "42" } }).ctx, [
        "10",
        "1981",
      ]),
    ).toEqual({ valid: false, message: `"blue" (42) isn't a language` });
  });
});
