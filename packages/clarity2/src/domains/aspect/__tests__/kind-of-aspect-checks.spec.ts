import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { AspectWriter } from "../definition/aspect.writer";
import { AspectValidator, PickedSupertypes } from "../shared/aspect.validator";
import { Uid } from "@relica/types";

// #1111: Clarity2 checks that a Kind of Aspect is a complete definition,
// that each supertype is a kind of aspect, and that each value has a name of
// its own. The verdict travels with the preview, and the form keeps Submit
// shut on it.

type Payload = PayloadOf<"kind-of-aspect">;

const payload: Payload = {
  modelType: "kind-of-aspect",
  uid: "1",
  name: "ripeness",
  nature: "kind",
  category: "aspect",
  definitions: [
    "that indicates how far a fruit has developed towards being ready to eat",
  ],
  supertypes: ["551008"],
  values: [
    { name: "unripe", definition: "that is not yet ready to eat" },
    { name: "ripe", definition: "" },
  ],
  alt_names: { synonyms: ["degree of ripeness"], abbrevs: [], codes: [] },
  meta: { collection: { uid: "1000006985", name: "benson's Facts" } },
};

const KIND = "kind";
const ENTITIES: Record<Uid, [string, string, string]> = {
  "551008": ["quality", KIND, "aspect"],
  "551004": ["property", KIND, "aspect"],
  "4289": ["intrinsic aspect", KIND, "role"],
  "970002": ["information", KIND, "information"],
  "551759": ["red", "qualification", "aspect"],
  "670024": ["car", KIND, "physical-object"],
};

const picked: PickedSupertypes = {
  names: new Map(Object.entries(ENTITIES).map(([uid, [name]]) => [uid, name])),
  metadata: new Map(
    Object.entries(ENTITIES).map(([uid, [, nature, category]]) => [
      uid,
      { nature, category },
    ]),
  ),
};

const check = (changes: Partial<Payload>) =>
  new AspectValidator().checkKindOfAspect({ ...payload, ...changes }, picked);

describe("Kind of Aspect checks", () => {
  it("passes a complete definition", () => {
    expect(check({})).toEqual({ valid: true, errors: [], warnings: [] });
  });

  it("wants a name, a supertype and a definition for each supertype", () => {
    expect(check({ name: " " }).errors).toEqual(["The aspect needs a name."]);
    expect(check({ supertypes: [null] }).errors).toEqual(["Pick a supertype."]);
    expect(
      check({ supertypes: ["551008", "551004"], definitions: ["that x", " "] })
        .errors,
    ).toEqual(["Give the definition: what makes it a property?"]);
  });

  it("wants each supertype to be a kind of aspect, and says what it is instead", () => {
    expect(
      check({
        supertypes: ["4289", "970002", "551759", "670024"],
        definitions: ["that a", "that b", "that c", "that d"],
      }).errors,
    ).toEqual([
      "intrinsic aspect is a kind of role, not of aspect, so it can't be the supertype.",
      "information is a kind of information; a new kind of information is made with Define Kind of Information.",
      "red is a value, not a kind of aspect, so it can't be the supertype.",
      "car is not a kind of aspect, so it can't be the supertype.",
    ]);
  });

  it("ignores an empty supertype row next to a picked one", () => {
    expect(
      check({ supertypes: ["551008", null], definitions: ["that x", ""] })
        .valid,
    ).toBe(true);
  });

  it("wants each value to have a name of its own", () => {
    expect(
      check({
        values: [
          { name: "ripe", definition: "" },
          { name: " ", definition: "that is nothing" },
          { name: "Ripe ", definition: "" },
          { name: "ripeness", definition: "" },
        ],
      }).errors,
    ).toEqual([
      "Value 2: give it a name, or remove the row.",
      'Value 3: "Ripe" is already in the list.',
      "Value 4: a value can't have the aspect's own name.",
    ]);
  });
});

describe("aspect writer: checkModel", () => {
  const setup = () => {
    const archivist = {
      getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) =>
        uids.map((uid) => ({
          uid,
          facts: [{ lh_object_name: ENTITIES[uid]?.[0] }],
        })),
      ),
      getEntitiesMetadata: jest.fn(async () => picked.metadata),
    };
    const writer = new AspectWriter(
      new AspectValidator(),
      new NameReader(archivist as any),
      archivist as any,
    );
    return { writer, archivist };
  };

  it("looks up the supertypes' categories in the caller's collections", async () => {
    const { writer, archivist } = setup();

    const verdict = await writer.checkModel(
      {
        ...payload,
        supertypes: ["551008", null, "4289"],
        definitions: ["that x", "", "that y"],
      },
      { visibleCollections: ["1000006985"] },
    );

    expect(archivist.getEntitiesMetadata).toHaveBeenCalledWith(
      ["551008", "4289"],
      ["1000006985"],
    );
    expect(verdict.errors).toEqual([
      "intrinsic aspect is a kind of role, not of aspect, so it can't be the supertype.",
    ]);
  });

  it("asks nothing when no supertype is picked", async () => {
    const { writer, archivist } = setup();

    const verdict = await writer.checkModel(
      { ...payload, supertypes: [null] },
      { visibleCollections: ["1000006985"] },
    );

    expect(archivist.getEntitiesMetadata).not.toHaveBeenCalled();
    expect(verdict.errors).toEqual(["Pick a supertype."]);
  });

  it("keeps the old validation for a model that isn't the payload", async () => {
    const { writer, archivist } = setup();

    await writer.checkModel(
      { nature: "individual", name: "colour of my car" },
      { visibleCollections: ["1000006985"] },
    );

    expect(archivist.getEntitiesMetadata).not.toHaveBeenCalled();
  });
});
