import { ASSERT_VALIDATORS } from "../native-registry";
import type { MethodContext } from "../../method-runtime.types";
import { Uid } from "@relica/types";

/**
 * #1268: the kind-category checks behind `assert: kindMayBeInstantiated(...)`
 * and `assert: kindInCategoryOf(...)`. Categories and names are mocked; the
 * category function itself is `_getCategoryImpl`'s (tested elsewhere).
 */

const CATEGORIES: Record<Uid, string> = {
  "730044": "physical object",
  "160170": "role",
  "970002": "information",
  "790229": "aspect",
  "193671": "occurrence",
  "790123": "state",
  "2850": "relation",
  "730000": "anything",
  // kinds under them
  "40": "physical object", // car
  "41": "role", // automobile manufacturer
  "42": "relation", // positioning in a 3D space
  "43": "occurrence", // driving
  "44": "state", // being cold
  "45": "aspect", // angle
  "46": "information", // finding
  "47": "anything", // an orphan kind
};

const NAMES: Record<Uid, string> = {
  "40": "car",
  "41": "automobile manufacturer",
  "42": "positioning in a 3D space",
  "43": "driving",
  "44": "being cold",
  "45": "angle",
  "46": "finding",
};

function makeCtx(visibleCollections: Uid[] = ["1000"]) {
  const getCategory = jest.fn(async (uid: Uid) => CATEGORIES[uid]);
  const execQuery = jest.fn(async (_sql: string, params: unknown[]) => {
    const name = NAMES[params[0] as Uid];
    return name ? [{ lh_object_name: name }] : [];
  });
  const ctx = {
    gellishBaseService: { _getCategoryInternal: getCategory },
    graphService: { execQuery },
    visibleCollections,
  } as unknown as MethodContext;
  return { ctx, getCategory, execQuery };
}

const mayBe = ASSERT_VALIDATORS.kindMayBeInstantiated;
const inCategory = ASSERT_VALIDATORS.kindInCategoryOf;

describe("kindMayBeInstantiated (#1268)", () => {
  it.each([
    ["40", "physical object"],
    ["43", "occurrence"],
    ["44", "state"],
    ["45", "aspect"],
    ["46", "information"],
    ["47", "anything (an orphan, the root, a cold cache)"],
    ["730000", "the root itself"],
  ])("accepts %s (%s)", async (uid) => {
    const { ctx } = makeCtx();
    await expect(mayBe(ctx, [uid])).resolves.toEqual({ valid: true });
  });

  it("refuses a role, naming it", async () => {
    const { ctx } = makeCtx();
    const verdict = await mayBe(ctx, ["41"]);
    expect(verdict.valid).toBe(false);
    expect(verdict.message).toBe(
      '"automobile manufacturer" (41) is a role, and nothing can be classified as a role',
    );
  });

  it("refuses a relation", async () => {
    const { ctx } = makeCtx();
    const verdict = await mayBe(ctx, ["42"]);
    expect(verdict.valid).toBe(false);
    expect(verdict.message).toMatch(/is a relation, and nothing can be/);
  });

  it("reads the category unscoped, so an empty scope can't let a role through", async () => {
    const { ctx, getCategory } = makeCtx([]);
    const verdict = await mayBe(ctx, ["41"]);
    expect(getCategory).toHaveBeenCalledWith("41");
    expect(verdict.valid).toBe(false);
  });

  it("names a kind the caller can't see only by its UID", async () => {
    const { ctx, execQuery } = makeCtx([]);
    const verdict = await mayBe(ctx, ["41"]);
    expect(execQuery).not.toHaveBeenCalled();
    expect(verdict.message).toMatch(/^kind 41 is a role/);
  });

  it("looks the name up in the caller's collections", async () => {
    const { ctx, execQuery } = makeCtx(["7", "8"]);
    await mayBe(ctx, ["41"]);
    expect(execQuery).toHaveBeenCalledWith(expect.any(String), [
      "41",
      ["7", "8"],
    ]);
  });

  it("needs exactly one argument", async () => {
    const { ctx } = makeCtx();
    await expect(mayBe(ctx, [])).rejects.toThrow(/expects 1 argument/);
    await expect(mayBe(ctx, ["40", "41"])).rejects.toThrow(
      /expects 1 argument/,
    );
  });
});

describe("kindInCategoryOf (#1268)", () => {
  it.each([
    ["40", "730044"],
    ["43", "193671"],
    ["44", "790123"],
    ["45", "790229"],
    ["46", "970002"],
    ["42", "2850"],
    ["193671", "193671"],
  ])("accepts kind %s in the category of root %s", async (kind, root) => {
    const { ctx } = makeCtx();
    await expect(inCategory(ctx, [kind, root])).resolves.toEqual({
      valid: true,
    });
  });

  it("refuses a physical object where an occurrence is needed", async () => {
    const { ctx } = makeCtx();
    const verdict = await inCategory(ctx, ["40", "193671"]);
    expect(verdict).toEqual({
      valid: false,
      message: '"car" (40) is a physical object, not a kind of occurrence',
    });
  });

  it("is exact: an occurrence kind is not a state kind", async () => {
    const { ctx } = makeCtx();
    const verdict = await inCategory(ctx, ["43", "790123"]);
    expect(verdict.valid).toBe(false);
    expect(verdict.message).toBe(
      '"driving" (43) is an occurrence, not a kind of state',
    );
  });

  it("is exact: a role and information are not aspects", async () => {
    const { ctx } = makeCtx();
    expect((await inCategory(ctx, ["41", "790229"])).valid).toBe(false);
    expect(await inCategory(ctx, ["46", "790229"])).toEqual({
      valid: false,
      message: '"finding" (46) is information, not a kind of aspect',
    });
  });

  it("refuses a kind with no category", async () => {
    const { ctx } = makeCtx();
    const verdict = await inCategory(ctx, ["47", "193671"]);
    expect(verdict.message).toBe(
      "kind 47 is in no category, not a kind of occurrence",
    );
  });

  it("needs exactly two arguments", async () => {
    const { ctx } = makeCtx();
    await expect(inCategory(ctx, ["40"])).rejects.toThrow(/expects 2 argument/);
  });
});
