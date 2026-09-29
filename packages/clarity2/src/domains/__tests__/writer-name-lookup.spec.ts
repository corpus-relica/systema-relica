import { describe, it, expect, jest, beforeEach } from "@jest/globals";

import { NameReader } from "../../orchestration/definition/readers/name.reader";
import { UnresolvedEntityError } from "../../orchestration/definition/readers/entity-names";
import { PhysicalObjectWriter } from "../physical-object/definition/physical-object.writer";
import { AspectWriter } from "../aspect/definition/aspect.writer";
import { InformationWriter } from "../../foundation/primitives/instancing/information/information.writer";

// #1103: the writers look up referenced entities' names in the caller's
// collections (from Portal's session), never in an empty scope or the model's.

const CALLER = [1000006985, 1049];
const known: Record<number, string> = {
  40018: "car",
  790229: "aspect",
  970002: "information",
  1000006985: "benson's Facts",
};

let archivist: { getDefinitiveFactsBatch: jest.Mock<any> };

beforeEach(() => {
  archivist = {
    getDefinitiveFactsBatch: jest.fn(async (uids: number[]) =>
      uids.map((uid) => ({
        uid,
        facts: known[uid] ? [{ lh_object_name: known[uid] }] : [],
      })),
    ),
  };
});

const options = (visibleCollections?: number[]) => ({
  preview: true,
  allowPartial: true,
  visibleCollections,
});

describe("physical-object writer", () => {
  const writer = () =>
    new PhysicalObjectWriter(
      {} as any,
      new NameReader(archivist as any),
      archivist as any,
    );
  // The Kind of Physical Object payload (#1110).
  const sportsCar = {
    modelType: "kind-of-physical-object",
    uid: 1,
    name: "sports car",
    nature: "kind",
    category: "physical-object",
    supertypes: [40018],
    definitions: ["that is built for speed"],
    defining_aspects: [],
    defining_components: [],
    intended_functions: [],
    defining_roles: [],
    alt_names: { synonyms: [], abbrevs: [], codes: [], inverses: [] },
    meta: { collection: { uid: 1000006985, name: "benson's Facts" } },
  } as any;

  it("names a UID-only supertype from the caller's collections", async () => {
    const facts = await writer().generateFacts(sportsCar, options(CALLER));

    expect(archivist.getDefinitiveFactsBatch).toHaveBeenCalledWith(
      [40018],
      CALLER,
    );
    expect(facts[0]).toMatchObject({
      rh_object_uid: 40018,
      rh_object_name: "car",
    });
  });

  it("fails on a supertype the caller can't see, with no placeholder", async () => {
    await expect(
      writer().generateFacts(
        { ...sportsCar, supertypes: [1900000001] },
        options(CALLER),
      ),
    ).rejects.toBeInstanceOf(UnresolvedEntityError);
  });

  it("refuses to look up names without the caller's collections", async () => {
    await expect(
      writer().generateFacts(sportsCar, options(undefined)),
    ).rejects.toThrow("Name lookup needs the caller's visible collections");
    expect(archivist.getDefinitiveFactsBatch).not.toHaveBeenCalled();
  });
});

describe("aspect writer", () => {
  it("names a UID-only supertype from the caller's collections", async () => {
    const writer = new AspectWriter(
      {} as any,
      new NameReader(archivist as any),
      archivist as any,
    );

    const facts = await writer.generateFacts(
      {
        nature: "kind",
        uid: 1,
        name: "gloss",
        supertypes: [790229],
        definitions: ["how shiny a surface is"],
      } as any,
      options(CALLER),
    );

    expect(archivist.getDefinitiveFactsBatch).toHaveBeenCalledWith(
      [790229],
      CALLER,
    );
    expect(facts[0]).toMatchObject({ rh_object_name: "aspect" });
  });
});

describe("information writer", () => {
  it("uses the caller's collections, not the ones the model claims", async () => {
    const writer = new InformationWriter(archivist as any);

    const facts = await writer.generateFacts(
      {
        nature: "kind",
        uid: 1,
        name: "field notes",
        supertypes: [970002],
        definitions: ["notes taken in the field"],
        meta: { collection: 1000006985 },
        visibleCollections: [1, 2, 3],
      },
      options(CALLER),
    );

    expect(archivist.getDefinitiveFactsBatch).toHaveBeenCalledWith(
      [970002, 1000006985],
      CALLER,
    );
    expect(facts[0]).toMatchObject({
      rh_object_name: "information",
      collection_name: "benson's Facts",
    });
  });
});
