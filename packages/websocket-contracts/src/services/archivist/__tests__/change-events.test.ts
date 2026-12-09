import {
  CollectionUpdatedEventSchema,
  EntityRenamedEventSchema,
  FactUpdatedEventSchema,
} from "../change-events";
import { EntityEvents } from "../entities";
import { FactEvents } from "../facts";

describe("change events contract (#1377)", () => {
  it("names the events", () => {
    expect(FactEvents.UPDATED).toBe("fact:updated");
    expect(EntityEvents.RENAMED).toBe("entity:renamed");
    expect(EntityEvents.COLLECTION_UPDATED).toBe("entity:collection-updated");
  });

  it("reads a fact edit's triple as numbers and keeps its other columns", () => {
    const event = FactUpdatedEventSchema.parse({
      fact: {
        fact_uid: "2000000001",
        lh_object_uid: "1900983559",
        rel_type_uid: "1225",
        rh_object_uid: "990010",
        rel_type_name: "is classified as a",
      },
    });

    expect(event.fact).toEqual({
      fact_uid: "2000000001",
      lh_object_uid: "1900983559",
      rel_type_uid: "1225",
      rh_object_uid: "990010",
      rel_type_name: "is classified as a",
    });
  });

  it("reads a rename's changes per fact", () => {
    const event = EntityRenamedEventSchema.parse({
      entity_uid: "1900983559",
      new_name: "Richard Jones",
      changes: [
        { fact_uid: "2000000001", set: { lh_object_name: "Richard Jones" } },
      ],
    });

    expect(event).toEqual({
      entity_uid: "1900983559",
      new_name: "Richard Jones",
      changes: [
        { fact_uid: "2000000001", set: { lh_object_name: "Richard Jones" } },
      ],
    });
  });

  it.each([
    [{ entity_uid: "1", new_name: "x" }],
    [
      {
        entity_uid: "1",
        new_name: "x",
        changes: [{ fact_uid: "2", set: { a: 3 } }],
      },
    ],
  ])("refuses a rename missing what a copy needs: %j", (event) => {
    expect(EntityRenamedEventSchema.safeParse(event).success).toBe(false);
  });

  it("reads a collection update", () => {
    const event = CollectionUpdatedEventSchema.parse({
      collection_uid: "1000006985",
      collection_name: "Field notes",
      facts: [
        {
          fact_uid: "3",
          lh_object_uid: "1000006985",
          rel_type_uid: "1225",
          rh_object_uid: "970178",
        },
      ],
    });

    expect(event.collection_uid).toBe("1000006985");
    expect(event.facts).toHaveLength(1);
  });
});
