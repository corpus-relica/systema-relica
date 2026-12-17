import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf, RowValue } from "@relica/types";
import { ArchivistService } from "../../foundation/core/archivist/archivist.service";
import { NameReader } from "../../orchestration/definition/readers/name.reader";
import { PhysicalObjectWriter } from "../../domains/physical-object/definition/physical-object.writer";
import { PhysicalObjectValidator } from "../../domains/physical-object/shared/physical-object.validator";
import { AspectWriter } from "../../domains/aspect/definition/aspect.writer";
import { AspectValidator } from "../../domains/aspect/shared/aspect.validator";
import type { PayloadWriter } from "../session/materialize";
import { caller, kg, setup } from "./session-fixtures";
import { Uid } from "@relica/types";

// #1162/#1163: a session's facts come from the Modelling forms' own writers.
// A DNKPO session writes exactly what the Kind of Physical Object form writes
// for the same values, and a kind defined in a child procedure is referenced
// by the parent through the batch's temporary UIDs, with its name and
// category known to the writers' checks.

const COLLECTION = { uid: "1000000000", name: "" };

const ENTITIES: Record<
  number,
  { name: string; nature: string; category: string }
> = {
  "1000000500": {
    name: "bicycle",
    nature: "kind",
    category: "physical-object",
  },
  "1000000600": {
    name: "battery",
    nature: "kind",
    category: "physical-object",
  },
  "193426": { name: "transport", nature: "kind", category: "occurrence" },
  "550003": { name: "colour", nature: "kind", category: "aspect" },
  "551759": { name: "black", nature: "qualification", category: "aspect" },
  "1000000800": {
    name: "physical property",
    nature: "kind",
    category: "aspect",
  },
  "4289": { name: "intrinsic aspect", nature: "kind", category: "role" },
};

function realWriters(): PayloadWriter {
  const client = {
    getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) =>
      uids.map((uid) => ({
        uid,
        facts: ENTITIES[uid] ? [{ lh_object_name: ENTITIES[uid].name }] : [],
      })),
    ),
    getEntitiesMetadata: jest.fn(async (uids: Uid[]) => ({
      entities: uids
        .filter((uid) => ENTITIES[uid])
        .map((uid) => ({ uid, ...ENTITIES[uid] })),
    })),
    getQualifications: jest.fn(async () => []),
    getRelatedOnUIDSubtypeCone: jest.fn(async () => []),
    getSpecializationHierarchy: jest.fn(async () => ({ entities: [] })),
  };
  const archivist = new ArchivistService(client as any);
  const names = new NameReader(archivist);
  const po = new PhysicalObjectWriter(
    new PhysicalObjectValidator(),
    names,
    archivist,
  );
  const aspect = new AspectWriter(new AspectValidator(), names, archivist);
  return {
    async writeModel(model, visibleCollections) {
      const writer = model.modelType === "kind-of-aspect" ? aspect : po;
      const validation = await writer.checkModel(model, { visibleCollections });
      const facts = await writer.generateFacts(model as any, {
        preview: true,
        allowPartial: true,
        visibleCollections,
      });
      return { facts, validation };
    },
  };
}

const E_BIKE_FORM: PayloadOf<"kind-of-physical-object"> = {
  modelType: "kind-of-physical-object",
  uid: "1",
  name: "e-bike",
  nature: "kind",
  category: "physical-object",
  definitions: ["that has an electric motor to assist pedalling"],
  supertypes: ["1000000500"],
  defining_aspects: [
    {
      name: "colour of an e-bike",
      aspect: "550003",
      value: "551759",
      newValue: null,
    },
  ],
  defining_components: [
    { part: "1000000600", perWhole: { min: 1, max: 1 }, perPart: null },
  ],
  intended_functions: ["193426"],
  defining_roles: [],
  alt_names: { synonyms: ["pedelec"], abbrevs: [], codes: [] },
  meta: { collection: COLLECTION },
};

async function finish(runtime: any, sessionId: string) {
  let vm = await runtime.get(sessionId, caller());
  while (vm.status === "in-progress") {
    vm = await runtime.apply(sessionId, { type: "NEXT" }, caller());
    if (vm.validationIssues.length)
      throw new Error(vm.validationIssues[0].message);
  }
  return vm;
}

describe("sessions write with the forms' writers", () => {
  it("writes what the Kind of Physical Object form writes for the same values", async () => {
    const writer = realWriters();
    const { runtime } = setup({ writer });
    const { sessionId } = await runtime.init(
      "DNKPO",
      {
        "dnkpo-what": {
          name: "e-bike",
          supertype: kg("1000000500", "bicycle"),
          definition: "that has an electric motor to assist pedalling",
        },
        "dnkpo-names": { synonyms: ["pedelec"] },
        "dnkpo-aspects": {
          "defining-aspects": [
            { aspect: kg("550003", "colour"), value: kg("551759", "black") },
          ],
        },
        "dnkpo-parts": {
          "defining-components": [
            {
              part: kg("1000000600", "battery"),
              "per-whole": { min: 1, max: 1 },
            },
          ],
        },
        "dnkpo-functions": {
          "intended-functions": [kg("193426", "transport")],
        },
      },
      caller(),
    );
    const pending = await finish(runtime, sessionId);
    expect(pending.status).toBe("pending-commit");
    expect(pending.preview.errors).toEqual([]);

    const form = await writer.writeModel(E_BIKE_FORM, [COLLECTION.uid]);
    const strip = (facts: any[]) =>
      facts.map(({ collection_uid, collection_name, ...rest }) => rest);
    expect(strip(pending.preview.facts)).toEqual(strip(form.facts));
  });

  it("writes a new aspect kind defined along the way, and the parent refers to it and its value", async () => {
    const { runtime } = setup({ writer: realWriters() });
    const { sessionId } = await runtime.init(
      "DNKPO",
      {
        "dnkpo-what": {
          name: "e-bike",
          supertype: kg("1000000500", "bicycle"),
          definition: "that has an electric motor",
        },
      },
      caller(),
    );
    await runtime.apply(sessionId, { type: "NEXT" }, caller());
    await runtime.apply(sessionId, { type: "SKIP" }, caller());
    // "What sets it apart": a new kind of aspect for the aspect cell
    await runtime.apply(
      sessionId,
      {
        type: "PUSH_CHILD",
        fieldId: "defining-aspects",
        procedureId: "DNKA",
        target: { row: 0, column: "aspect" },
        name: "propulsion",
      },
      caller(),
    );
    await runtime.apply(
      sessionId,
      {
        type: "SET_FIELD",
        fieldId: "supertype",
        value: kg("1000000800", "physical property"),
      },
      caller(),
    );
    await runtime.apply(
      sessionId,
      {
        type: "SET_FIELD",
        fieldId: "definition",
        value: "that is how a vehicle is driven",
      },
      caller(),
    );
    await runtime.apply(sessionId, { type: "NEXT" }, caller());
    await runtime.apply(
      sessionId,
      {
        type: "SET_FIELD",
        fieldId: "values",
        value: [{ name: "electric", definition: "" }],
      },
      caller(),
    );
    await runtime.apply(sessionId, { type: "NEXT" }, caller());
    let vm = await runtime.apply(sessionId, { type: "SKIP" }, caller());
    expect(vm.stack).toHaveLength(1);
    const rows = vm.resolvedFields[0].currentValue as RowValue[];
    // The person types the value the new aspect kind already has
    vm = await runtime.apply(
      sessionId,
      {
        type: "SET_FIELD",
        fieldId: "defining-aspects",
        value: [{ ...rows[0], value: "electric" }],
      },
      caller(),
    );
    vm = await finish(runtime, sessionId);

    const facts = vm.preview.facts;
    const triples = facts.map(
      (f: any) =>
        `${f.lh_object_uid}:${f.lh_object_name} > ${f.rel_type_uid} > ${f.rh_object_uid}:${f.rh_object_name}`,
    );
    expect(vm.preview.errors).toEqual([]);
    expect(triples).toEqual(
      expect.arrayContaining([
        "1:propulsion > 1146 > 1000000800:physical property",
        "2:electric > 1726 > 1:propulsion",
        "3:e-bike > 1146 > 1000000500:bicycle",
        "1000000500:bicycle > 5652 > 1:propulsion",
        "3:e-bike > 5738 > 4:propulsion of an e-bike",
        "1:propulsion > 5343 > 4:propulsion of an e-bike",
        "4:propulsion of an e-bike > 5283 > 2:electric",
      ]),
    );
    // "electric" is written once, by the new aspect kind
    expect(
      triples.filter((t: string) => t.includes("electric > 1726")),
    ).toHaveLength(1);
    expect(triples.join("\n")).not.toContain("Entity");
  });
});
