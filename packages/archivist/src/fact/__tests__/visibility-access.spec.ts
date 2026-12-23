import { publicCollectionsQuery } from "../public-collections";
import {
  assertThingsAvailable,
  NEW_IN_BATCH,
  newlyNamed,
  seenDefinitionsQuery,
  ThingUnavailableError,
  unavailableThings,
} from "../visibility-access";

const SEEN = ["1225", "1146", "1190", "730044"];

const graph = () =>
  jest.fn(async (sql: string, _params: unknown[]) => {
    if (sql === publicCollectionsQuery) return [{ uid: "1049" }];
    if (sql === seenDefinitionsQuery) return SEEN.map((uid) => ({ uid }));
    throw new Error(`Unexpected query: ${sql}`);
  });

const fact = (more: Record<string, unknown> = {}) => ({
  lh_object_uid: "730044",
  rel_type_uid: "1190",
  rh_object_uid: "730044",
  ...more,
});

describe("what a fact may name (#190)", () => {
  it("finds each unavailable thing, by fact and column", async () => {
    const run = graph();
    const facts = [
      fact(),
      fact({ lh_object_uid: "1000000001", rh_object_uid: "1000000002" }),
      fact({
        rel_type_uid: "1000000003",
        lh_role_uid: "1000000004",
        rh_role_uid: "1000000005",
        uom_uid: "1000000006",
        lh_context_uid: "1000000007",
        validity_context_uid: "1000000008",
        valid_ctx_uid: "1000000009",
        language_uid: "1000000010",
      }),
    ];

    await expect(unavailableThings(run, facts, ["500"])).resolves.toEqual([
      { index: 1, field: "lh", uid: "1000000001" },
      { index: 1, field: "rh", uid: "1000000002" },
      { index: 2, field: "rel", uid: "1000000003" },
      { index: 2, field: "general", uid: "1000000004" },
      { index: 2, field: "general", uid: "1000000005" },
      { index: 2, field: "general", uid: "1000000006" },
      { index: 2, field: "general", uid: "1000000007" },
      { index: 2, field: "valid_ctx", uid: "1000000008" },
      { index: 2, field: "valid_ctx", uid: "1000000009" },
      { index: 2, field: "general", uid: "1000000010" },
    ]);
    const [, params] = run.mock.calls.find(
      ([sql]) => sql === seenDefinitionsQuery,
    )!;
    expect(params[1]).toEqual(["500", "1049"]);
  });

  it("passes the root, days, numbers, temporary UIDs and introduced things", async () => {
    const facts = [
      "730000",
      "20261001",
      "#340E-2",
      "1",
      "99",
      "1000000001",
    ].map((uid) => fact({ rh_object_uid: uid }));
    await expect(
      unavailableThings(graph(), facts, [], { introduced: ["1000000001"] }),
    ).resolves.toEqual([]);
  });

  it("passes a temporary UID only where it becomes a new thing", async () => {
    const facts = [fact({ rel_type_uid: "2", uom_uid: "3" })];
    const uids = async (newIn?: typeof NEW_IN_BATCH) =>
      (await unavailableThings(graph(), facts, [], { newIn })).map(
        ({ uid }) => uid,
      );
    await expect(uids()).resolves.toEqual(["2", "3"]);
    await expect(uids(NEW_IN_BATCH)).resolves.toEqual(["3"]);
  });

  it("doesn't pass a date that is no day, or a value that isn't text", async () => {
    const facts = [
      fact({ rh_object_uid: "20261340" }),
      fact({ rh_object_uid: 730000 }),
    ];
    await expect(unavailableThings(graph(), facts, [])).resolves.toEqual([
      { index: 0, field: "rh", uid: "20261340" },
      { index: 1, field: "rh", uid: 730000 },
    ]);
  });

  it("asks nothing when every column is empty or needs no look-up", async () => {
    const run = graph();
    await unavailableThings(
      run,
      [{ lh_object_uid: "1", rh_object_uid: "", uom_uid: null }],
      [],
    );
    expect(run).not.toHaveBeenCalled();
  });

  it("throws the first unavailable thing's refusal, and nothing for an internal caller", async () => {
    const facts = [fact({ rh_object_uid: "1000000002" })];
    const scope = {
      visibleCollections: ["500"],
      writableCollections: ["500"],
      isAdmin: true,
    };
    const refusal = await assertThingsAvailable(graph(), facts, scope).catch(
      (error) => error,
    );
    expect(refusal).toBeInstanceOf(ThingUnavailableError);
    expect(refusal.message).toBe("1000000002 is unavailable");
    await expect(
      assertThingsAvailable(graph(), facts, null),
    ).resolves.toBeUndefined();
  });

  it("answers only what an update names that the fact didn't", () => {
    const stored = fact({ lh_object_uid: "1000000001", uom_uid: null });
    expect(
      newlyNamed(stored, {
        lh_object_uid: "730044",
        rh_object_uid: "1000000001",
        rel_type_uid: "1000000003",
        uom_uid: null,
        partial_definition: "x",
      }),
    ).toEqual({ rel_type_uid: "1000000003" });
  });
});
