import { FactSchema } from "../archivist";

/**
 * #1453: a fact row carries reason (Gellish column 24), creator_uid (13)
 * and author_uid (6). FactSchema must name them: a zod object drops a key
 * it doesn't know, so an unnamed column would vanish from every parsed row.
 */
describe("Fact creator, author and reason columns (#1453)", () => {
  const fact = {
    fact_uid: "2000000001",
    lh_object_uid: "1000000001",
    rel_type_uid: "1225",
    rh_object_uid: "730044",
  };

  it("FactSchema keeps creator_uid, author_uid and reason in its parsed output, set or null", () => {
    const set = FactSchema.parse({
      ...fact,
      reason: "replaced",
      creator_uid: "1000000081",
      author_uid: "1000006983",
    });
    expect(set).toMatchObject({
      reason: "replaced",
      creator_uid: "1000000081",
      author_uid: "1000006983",
    });

    const empty = FactSchema.parse({
      ...fact,
      reason: null,
      creator_uid: null,
      author_uid: null,
    });
    expect(empty).toHaveProperty("reason", null);
    expect(empty).toHaveProperty("creator_uid", null);
    expect(empty).toHaveProperty("author_uid", null);

    // absent stays absent
    const absent = FactSchema.parse(fact);
    expect(absent).not.toHaveProperty("creator_uid");

    expect(FactSchema.safeParse({ ...fact, author_uid: "x" }).success).toBe(
      false,
    );
  });
});
