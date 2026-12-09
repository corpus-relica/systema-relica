import {
  EntityLoadMultipleRequestSchema,
  EntityLoadRequestSchema,
  EntityUnloadMultipleRequestSchema,
} from "../aperture";

describe("Aperture environment contracts", () => {
  const environmentId = "2f6fc924-6e6c-4b0c-bf83-c298b2e5cf41";

  it.each([
    EntityLoadRequestSchema,
    EntityLoadMultipleRequestSchema,
    EntityUnloadMultipleRequestSchema,
  ])("accepts UUID environment IDs", (schema) => {
    const common = { userId: 42, environmentId, origin: "agent" };
    const payload =
      schema === EntityLoadRequestSchema
        ? { ...common, entityUid: "1000000081", visibleCollections: [] }
        : {
            ...common,
            entityUids: ["1000000081"],
            ...(schema === EntityLoadMultipleRequestSchema
              ? { visibleCollections: [] }
              : {}),
          };

    expect(schema.safeParse(payload).success).toBe(true);
  });

  it("keeps provenance optional without inventing a default actor", () => {
    expect(
      EntityLoadRequestSchema.parse({
        userId: 42,
        environmentId,
        entityUid: "1000000081",
        visibleCollections: [],
      }).origin,
    ).toBeUndefined();
  });
});
