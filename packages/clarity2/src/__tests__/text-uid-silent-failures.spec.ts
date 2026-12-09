import { describe, it, expect, jest } from "@jest/globals";

import { ArchivistService } from "../foundation/core/archivist/archivist.service";
import { rowsOf } from "../foundation/core/entity/fact-refs";
import { DefinitionReader } from "../orchestration/definition/readers/definition.reader";
import { UnresolvedEntityError } from "../orchestration/definition/readers/entity-names";
import { ModelReader } from "../orchestration/definition/readers/model.reader";
import { ArchivistKGDelegate } from "../workflow/session/archivist-kg-delegate";
import { finalizeDefiningAspects } from "../workflow/session/procedures/shared";

// #31: places where text UIDs used to give a wrong answer with no error. Each
// case fails on the code before #31 (a `typeof … "number"` guard, a fallback
// answer, a number-keyed set).

const SCOPE = ["1000000000"];

describe("ArchivistService refuses rather than guesses (#31)", () => {
  const service = (client: any) => new ArchivistService(client);

  it("throws when Archivist has no type for a thing, instead of answering kind", async () => {
    const getEntityType = jest.fn(async () => ({}));
    await expect(
      service({ getEntityType }).getEntityType("40018"),
    ).rejects.toBeInstanceOf(UnresolvedEntityError);
    await expect(
      service({
        getEntityType: jest.fn(async () => ({ type: "individual" })),
      }).getEntityType("40018"),
    ).resolves.toBe("individual");
  });

  it("throws when Archivist has no category, and keeps a real anything", async () => {
    await expect(
      service({
        getEntityCategory: jest.fn(async () => null),
      }).getEntityCategory("40018", SCOPE),
    ).rejects.toBeInstanceOf(UnresolvedEntityError);
    await expect(
      service({
        getEntityCategory: jest.fn(async () => "anything"),
      }).getEntityCategory("730000", SCOPE),
    ).resolves.toBe("anything");
  });

  it.each([
    ["a number", 40018],
    ['"0"', "0"],
    ["a padded UID", "040018"],
  ])("refuses %s before asking Archivist", async (_, uid) => {
    const client = {
      getEntityType: jest.fn(),
      getAllRelatedFacts: jest.fn(async () => []),
    };
    await expect(service(client).getEntityType(uid as any)).rejects.toThrow(
      "getEntityType: ",
    );
    // a reader that answers [] when Archivist fails still refuses a non-UID
    await expect(
      service(client).getAllRelatedFacts(uid as any, SCOPE),
    ).rejects.toThrow(TypeError);
    expect(client.getEntityType).not.toHaveBeenCalled();
    expect(client.getAllRelatedFacts).not.toHaveBeenCalled();
  });
});

describe("readers on text UIDs (#31)", () => {
  it("reads a definition's parent from text, and gives none as null", async () => {
    const reader = (facts: any[]) =>
      new DefinitionReader({
        getDefinitiveFacts: jest.fn(async () => facts),
      } as any);
    const supertype = {
      lh_object_uid: "40018",
      rel_type_uid: "1146",
      rh_object_uid: "730044",
      rh_object_name: "physical object",
      partial_definition: "that moves",
      full_definition: "is a physical object that moves",
    };
    await expect(
      reader([supertype]).getDefinition("40018", SCOPE),
    ).resolves.toEqual({
      definition: [
        "40018",
        "730044",
        "physical object",
        "is a physical object that moves",
      ],
    });
    const [, parent] = (await reader([]).getDefinition("40018", SCOPE))
      .definition;
    expect(parent).toBeNull();
    await expect(reader([]).getDefinition(40018 as any, SCOPE)).rejects.toThrow(
      "a UID is text",
    );
  });

  it("reads classified models whose facts carry text UIDs", async () => {
    const archivist = {
      getClassifiedRecursive: jest.fn(async () => [
        { lh_object_uid: "1000000099", rel_type_uid: "1225" },
        "1000000100",
      ]),
    };
    const reader: any = Object.create(ModelReader.prototype);
    reader.archivistService = archivist;
    reader.logger = { debug() {}, warn() {}, error() {} };
    reader.readModelBatch = jest.fn(async (uids: string[]) =>
      uids.map((uid) => ({ uid })),
    );
    await expect(reader.readClassifiedModels("40018", SCOPE)).resolves.toEqual([
      { uid: "1000000099" },
      { uid: "1000000100" },
    ]);
  });

  it("matches one relation given as text, not its characters", () => {
    const facts = [
      { fact_uid: "2", rel_type_uid: "1146" },
      { fact_uid: "1", rel_type_uid: "1" },
      { fact_uid: "3", rel_type_uid: "4" },
    ];
    expect(rowsOf(facts, "1146")).toEqual([facts[0]]);
  });
});

describe("modelling sessions on text UIDs (#31)", () => {
  const context = { nameOf: () => "colour", subjectName: "car" } as any;

  it("keeps a picked value a pick, and typed text that looks like a UID a new value", () => {
    const [picked, typed] = finalizeDefiningAspects(
      [
        { name: "", aspect: { pick: "550003" }, value: { pick: "551759" } },
        { name: "", aspect: { pick: "550003" }, value: "551759" },
      ],
      context,
    );
    expect(picked).toMatchObject({
      aspect: { pick: "550003" },
      value: { pick: "551759" },
      newValue: null,
    });
    expect(typed).toMatchObject({
      value: null,
      newValue: { name: "551759", definition: "" },
    });
  });

  it("gives each GEL suggestion its UID, as text", async () => {
    const delegate = new ArchivistKGDelegate({
      executeQuery: jest.fn(async () => ({
        vars: [{ uid: 1, possibleValues: ["550003"] }],
        facts: [
          {
            lh_object_uid: "40018",
            rel_type_uid: "5652",
            rh_object_uid: "550003",
            rh_object_name: "colour",
          },
        ],
      })),
    } as any);
    await expect(
      delegate.executeGEL(["40018 > =5652 > ?1"], 1, {
        visibleCollections: SCOPE,
      }),
    ).resolves.toEqual([{ uid: "550003", name: "colour", isDraft: false }]);
  });
});
