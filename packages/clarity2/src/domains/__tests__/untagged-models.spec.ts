import { describe, it, expect } from "@jest/globals";

import { AspectWriter } from "../aspect/definition/aspect.writer";
import { OccurrenceWriter } from "../occurrence/definition/occurrence.writer";
import { PhysicalObjectWriter } from "../physical-object/definition/physical-object.writer";
import { RelationWriter } from "../relation/definition/relation.writer";
import { RoleWriter } from "../role/definition/role.writer";

// #1247: a kind is written only from its form's payload. A model without a
// `modelType` tag used to be checked against the quintessential read
// schemas; now every writer refuses it, in the preview's checks and in
// generateFacts, naming the payload to send. Refusing needs no Archivist, so
// the writers are built without their dependencies.

const build = <T>(Writer: new (...args: any[]) => T): T =>
  new (Writer as any)();

const WRITERS = [
  {
    category: "physical-object",
    writer: () => build(PhysicalObjectWriter),
    payload: "kind-of-physical-object",
  },
  {
    category: "aspect",
    writer: () => build(AspectWriter),
    payload: "kind-of-aspect",
  },
  {
    category: "role",
    writer: () => build(RoleWriter),
    payload: "kind-of-role",
  },
  {
    category: "relation",
    writer: () => build(RelationWriter),
    payload: "kind-of-relation",
  },
  {
    category: "occurrence",
    writer: () => build(OccurrenceWriter),
    payload: "kind-of-occurrence",
  },
];

describe.each(WRITERS)(
  "an untagged kind of $category",
  ({ category, writer, payload }) => {
    // Shaped like the old read model, which used to pass.
    const untagged = {
      uid: "1",
      name: "new kind",
      nature: "kind",
      category,
      supertypes: ["730000"],
      definitions: ["that is new"],
    };

    it("is refused by the preview's checks, naming the payload", async () => {
      const verdict = await writer().checkModel(untagged, {
        visibleCollections: ["1"],
      });
      expect(verdict.valid).toBe(false);
      expect(verdict.errors).toEqual([expect.stringContaining(payload)]);
    });

    it("gets no facts", async () => {
      await expect(
        writer().generateFacts(untagged as any, {
          preview: true,
          allowPartial: true,
          visibleCollections: ["1"],
        }),
      ).rejects.toThrow(payload);
    });
  },
);
