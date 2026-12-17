import {
  EntitiesMetadataInputSchema,
  EntitiesMetadataMessageSchema,
  EntitiesMetadataResultSchema,
  EntityCategorySchema,
  EntityNatureSchema,
  ENTITY_METADATA_BATCH_LIMIT,
} from "../entities";

describe("entity metadata contract", () => {
  it.each([1, 0, "0", "-1", "1.5", "", "9007199254740992", "car"])(
    "rejects invalid UID %s",
    (uid) => {
      expect(
        EntitiesMetadataInputSchema.safeParse({ uids: [uid] }).success,
      ).toBe(false);
    },
  );
  it("accepts empty, duplicate and maximum-sized batches; rejects oversized/missing input", () => {
    for (const uids of [
      [],
      ["1", "1"],
      Array(ENTITY_METADATA_BATCH_LIMIT).fill("1"),
    ]) {
      expect(EntitiesMetadataInputSchema.parse({ uids }).uids).toEqual(uids);
    }
    expect(
      EntitiesMetadataInputSchema.safeParse({ uids: Array(501).fill("1") })
        .success,
    ).toBe(false);
    expect(EntitiesMetadataInputSchema.safeParse({}).success).toBe(false);
  });
  it("requires internal scope, allows empty scope, and strips client-supplied REST scope", () => {
    expect(
      EntitiesMetadataMessageSchema.safeParse({ uids: ["1"] }).success,
    ).toBe(false);
    expect(
      EntitiesMetadataMessageSchema.safeParse({
        uids: ["1"],
        visibleCollections: null,
      }).success,
    ).toBe(false);
    expect(
      EntitiesMetadataMessageSchema.parse({
        uids: ["1"],
        visibleCollections: [],
      }).visibleCollections,
    ).toEqual([]);
    expect(
      EntitiesMetadataInputSchema.parse({
        uids: ["1"],
        visibleCollections: ["999"],
      }),
    ).toEqual({ uids: ["1"] });
  });
  it("asks for depth only internally: REST input strips a client-supplied withDepth (#1401)", () => {
    expect(
      EntitiesMetadataMessageSchema.parse({
        uids: ["1"],
        visibleCollections: [],
        withDepth: true,
      }).withDepth,
    ).toBe(true);
    expect(
      EntitiesMetadataMessageSchema.safeParse({
        uids: ["1"],
        visibleCollections: [],
        withDepth: "yes",
      }).success,
    ).toBe(false);
    expect(
      EntitiesMetadataInputSchema.parse({ uids: ["1"], withDepth: true }),
    ).toEqual({ uids: ["1"] });
  });
  it("answers depth as an optional whole number of steps (#1401)", () => {
    for (const depth of [0, 7]) {
      expect(
        EntitiesMetadataResultSchema.parse({
          entities: [{ uid: "1", nature: "kind", category: "role", depth }],
        }).entities[0].depth,
      ).toBe(depth);
    }
    expect(
      EntitiesMetadataResultSchema.parse({
        entities: [{ uid: "1", nature: "kind", category: "role" }],
      }).entities[0],
    ).not.toHaveProperty("depth");
    for (const depth of [-1, 1.5, "2", null]) {
      expect(
        EntitiesMetadataResultSchema.safeParse({
          entities: [{ uid: "1", nature: "kind", category: "role", depth }],
        }).success,
      ).toBe(false);
    }
  });
  it("accepts every nature/category and rejects legacy spelling or unresolved nature", () => {
    for (const nature of EntityNatureSchema.options)
      for (const category of EntityCategorySchema.options) {
        expect(
          EntitiesMetadataResultSchema.parse({
            entities: [{ uid: "1", nature, category }],
          }).entities,
        ).toHaveLength(1);
      }
    expect(
      EntitiesMetadataResultSchema.safeParse({
        entities: [{ uid: "1", nature: "kind", category: "physical object" }],
      }).success,
    ).toBe(false);
    expect(
      EntitiesMetadataResultSchema.safeParse({
        entities: [{ uid: "1", nature: "unresolved", category: "anything" }],
      }).success,
    ).toBe(false);
  });
});
