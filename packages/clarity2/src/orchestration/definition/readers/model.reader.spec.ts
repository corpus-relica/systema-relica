import { Test, TestingModule } from "@nestjs/testing";
import { ModelReader } from "./model.reader";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { PhysicalObjectReader } from "../../../domains/physical-object/definition/physical-object.reader";
import { PhysicalObjectIndividualReader } from "../../../domains/physical-object/individual/physical-object-individual.reader";
import { AspectReader } from "../../../domains/aspect/definition/aspect.reader";
import { AspectIndividualReader } from "../../../domains/aspect/individual/aspect-individual.reader";
import { InformationReader } from "../../../domains/information/definition/information.reader";
import { InformationIndividualReader } from "../../../domains/information/individual/information-individual.reader";
import { RoleReader } from "../../../domains/role/definition/role.reader";
import { RelationReader } from "../../../domains/relation/definition/relation.reader";
import { RelationIndividualReader } from "../../../domains/relation/individual/relation-individual.reader";
import { OccurrenceReader } from "../../../domains/occurrence/definition/occurrence.reader";
import { OccurrenceIndividualReader } from "../../../domains/occurrence/individual/occurrence-individual.reader";
import { StateReader } from "../../../domains/state/definition/state.reader";
import { StateIndividualReader } from "../../../domains/state/individual/state-individual.reader";
import { TypeDetector } from "../validation/type.detector";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";
import { devReadings } from "../../../foundation/core/entity/__tests__/dev-readings";

/**
 * Routing regression guard for #885: information entities must dispatch to
 * the dedicated information readers (NOT the #866 aspect-reader stopgap),
 * while genuine aspects keep routing to the aspect readers.
 */
describe("ModelReader routing", () => {
  let reader: ModelReader;
  let archivistService: {
    getEntityType: jest.Mock;
    getEntityCategory: jest.Mock;
    getMethodDefKindUid: jest.Mock;
    getClassificationFacts: jest.Mock;
    getEntityName: jest.Mock;
    getDefinitions: jest.Mock;
    getKindValues: jest.Mock;
    getAllRelatedFacts: jest.Mock;
    getConeUids: jest.Mock;
  };
  let aspectReader: { retrieveKindOfAspectModel: jest.Mock };
  let aspectIndividualReader: { retrieveIndividualAspectModel: jest.Mock };
  let informationReader: { retrieveKindOfInformationModel: jest.Mock };
  let informationIndividualReader: {
    retrieveIndividualInformationModel: jest.Mock;
  };
  let stateReader: { retrieveKindOfStateModel: jest.Mock };
  let stateIndividualReader: { retrieveIndividualStateModel: jest.Mock };
  let entityModelService: {
    retrieveKindOfEntityModel: jest.Mock;
    retrieveIndividualEntityModel: jest.Mock;
  };

  beforeEach(async () => {
    archivistService = {
      getEntityType: jest.fn(),
      getEntityCategory: jest.fn(),
      getMethodDefKindUid: jest.fn().mockResolvedValue(null),
      getClassificationFacts: jest.fn().mockResolvedValue([]),
      getEntityName: jest.fn(),
      getDefinitions: jest.fn().mockResolvedValue([]),
      getKindValues: jest.fn(),
      getAllRelatedFacts: jest.fn().mockResolvedValue([]),
      ...devReadings(),
      getConeUids: jest.fn(async (uid: number) =>
        uid === 1273 ? new Set([1273, 5046]) : new Set([uid]),
      ),
    };
    aspectReader = {
      retrieveKindOfAspectModel: jest.fn().mockResolvedValue({
        uid: 1,
        name: "a",
        nature: "kind",
        category: "aspect",
        definitions: [],
        supertypes: [],
      }),
    };
    aspectIndividualReader = {
      retrieveIndividualAspectModel: jest.fn().mockResolvedValue({
        uid: 2,
        name: "ia",
        nature: "individual",
        category: "aspect",
        classifiers: [],
      }),
    };
    informationReader = {
      retrieveKindOfInformationModel: jest.fn().mockResolvedValue({
        uid: 970100,
        name: "document",
        nature: "kind",
        category: "information",
        definitions: [],
        supertypes: [],
      }),
    };
    informationIndividualReader = {
      retrieveIndividualInformationModel: jest.fn().mockResolvedValue({
        uid: 490211,
        name: "doc",
        nature: "individual",
        category: "information",
        classifiers: [],
      }),
    };

    stateReader = {
      retrieveKindOfStateModel: jest.fn().mockResolvedValue({
        uid: 1000004334,
        name: "weather state",
        nature: "kind",
        category: "state",
        definitions: [],
        supertypes: [{ uid: 790123, name: "kind 790123" }],
      }),
    };

    stateIndividualReader = {
      retrieveIndividualStateModel: jest.fn().mockResolvedValue({
        uid: 1000006384,
        name: "San Francisco - state",
        nature: "individual",
        category: "state",
        classifiers: [{ uid: 1000004334, name: "kind 1000004334" }],
      }),
    };

    entityModelService = {
      retrieveKindOfEntityModel: jest.fn().mockResolvedValue({
        uid: 970178,
        name: "collection of facts",
        nature: "kind",
        category: "anything",
        definitions: [],
        supertypes: [{ uid: 2849, name: "kind 2849" }],
        values: [],
        values_total: 0,
        value_of: [],
      }),
      retrieveIndividualEntityModel: jest.fn(async (uid: number) => ({
        uid,
        name: `individual ${uid}`,
        nature: "individual",
        category: "anything",
        classifiers: [{ uid: 970178, name: "kind 970178" }],
      })),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ModelReader,
        { provide: ArchivistService, useValue: archivistService },
        { provide: EntityBaseService, useValue: entityModelService },
        { provide: PhysicalObjectReader, useValue: {} },
        { provide: PhysicalObjectIndividualReader, useValue: {} },
        { provide: AspectReader, useValue: aspectReader },
        { provide: AspectIndividualReader, useValue: aspectIndividualReader },
        { provide: InformationReader, useValue: informationReader },
        {
          provide: InformationIndividualReader,
          useValue: informationIndividualReader,
        },
        { provide: RoleReader, useValue: {} },
        { provide: RelationReader, useValue: {} },
        { provide: RelationIndividualReader, useValue: {} },
        { provide: OccurrenceReader, useValue: {} },
        { provide: OccurrenceIndividualReader, useValue: {} },
        { provide: StateReader, useValue: stateReader },
        { provide: StateIndividualReader, useValue: stateIndividualReader },
        { provide: TypeDetector, useValue: {} },
      ],
    }).compile();

    reader = module.get<ModelReader>(ModelReader);
  });

  it("routes information KINDS to the information reader, not the aspect reader", async () => {
    archivistService.getEntityType.mockResolvedValue("kind");
    archivistService.getEntityCategory.mockResolvedValue("information");

    const model = await reader.readModel(970100, [1]);
    expectReadModel(model);

    expect(
      informationReader.retrieveKindOfInformationModel,
    ).toHaveBeenCalledWith(970100, [1]);
    expect(aspectReader.retrieveKindOfAspectModel).not.toHaveBeenCalled();
    expect((model as any).category).toBe("information");
  });

  it("routes information INDIVIDUALS to the information reader, not the aspect reader", async () => {
    archivistService.getEntityType.mockResolvedValue("individual");
    archivistService.getEntityCategory.mockResolvedValue("information");

    const model = await reader.readModel(490211, [1]);
    expectReadModel(model);

    expect(
      informationIndividualReader.retrieveIndividualInformationModel,
    ).toHaveBeenCalledWith(490211, [1]);
    expect(
      aspectIndividualReader.retrieveIndividualAspectModel,
    ).not.toHaveBeenCalled();
    expect((model as any).category).toBe("information");
  });

  it("still runs method-definition enrichment after the information case (break, not return)", async () => {
    archivistService.getEntityType.mockResolvedValue("individual");
    archivistService.getEntityCategory.mockResolvedValue("information");

    await reader.readModel(490211, [1]);

    // enrichWithMethodDefinition's first probe — proves the post-switch
    // enrichment path executed (#798 invariant).
    expect(archivistService.getMethodDefKindUid).toHaveBeenCalled();
  });

  it("genuine aspects still route to the aspect readers", async () => {
    archivistService.getEntityType.mockResolvedValue("kind");
    archivistService.getEntityCategory.mockResolvedValue("aspect");
    await reader.readModel(790300, [1]);
    expect(aspectReader.retrieveKindOfAspectModel).toHaveBeenCalledWith(
      790300,
      [1],
    );
    expect(
      informationReader.retrieveKindOfInformationModel,
    ).not.toHaveBeenCalled();

    archivistService.getEntityType.mockResolvedValue("individual");
    archivistService.getEntityCategory.mockResolvedValue("aspect");
    await reader.readModel(790301, [1]);
    expect(
      aspectIndividualReader.retrieveIndividualAspectModel,
    ).toHaveBeenCalledWith(790301, [1]);
    expect(
      informationIndividualReader.retrieveIndividualInformationModel,
    ).not.toHaveBeenCalled();
  });

  it("routes state KINDS to the state reader (#1155)", async () => {
    archivistService.getEntityType.mockResolvedValue("kind");
    archivistService.getEntityCategory.mockResolvedValue("state");

    const model = await reader.readModel(1000004334, [1]);
    expectReadModel(model);

    expect(stateReader.retrieveKindOfStateModel).toHaveBeenCalledWith(
      1000004334,
      [1],
    );
    expect((model as any).category).toBe("state");
  });

  it("routes state INDIVIDUALS to the state reader, then enriches (#1155)", async () => {
    archivistService.getEntityType.mockResolvedValue("individual");
    archivistService.getEntityCategory.mockResolvedValue("state");

    const model = await reader.readModel(1000006384, [1]);
    expectReadModel(model);

    expect(
      stateIndividualReader.retrieveIndividualStateModel,
    ).toHaveBeenCalledWith(1000006384, [1]);
    expect((model as any).category).toBe("state");
    // break, not return: method-definition enrichment still runs (#798).
    expect(archivistService.getMethodDefKindUid).toHaveBeenCalled();
  });

  // #1226: these answered "Unknown individual category" before.
  it.each([
    ["a collection", 1049, "anything"],
    ["an ordered triple", 1000000172, "anything"],
    ["a coordinate system (a role individual)", 1000000151, "role"],
  ])(
    "gives %s the common individual model, with its category",
    async (_label, uid, category) => {
      archivistService.getEntityType.mockResolvedValue("individual");
      archivistService.getEntityCategory.mockResolvedValue(category);

      const model = await reader.readModel(uid, [1]);
      expectReadModel(model);

      expect(
        entityModelService.retrieveIndividualEntityModel,
      ).toHaveBeenCalledWith(uid, [1]);
      expect(model).toMatchObject({ uid, nature: "individual", category });
      // break, not return: method-definition enrichment still runs (#798).
      expect(archivistService.getMethodDefKindUid).toHaveBeenCalled();
    },
  );

  it("gives an anything kind the common kind model (#1226)", async () => {
    archivistService.getEntityType.mockResolvedValue("kind");
    archivistService.getEntityCategory.mockResolvedValue("anything");

    const model = await reader.readModel(970178, [1]);
    expectReadModel(model);

    expect(entityModelService.retrieveKindOfEntityModel).toHaveBeenCalledWith(
      970178,
      [1],
    );
    expect(model).toMatchObject({ uid: 970178, category: "anything" });
  });

  it("gives a value its names: a unit named by its symbol keeps its term (#1227)", async () => {
    archivistService.getEntityType.mockResolvedValue("qualification");
    archivistService.getEntityCategory.mockResolvedValue("relation");
    archivistService.getEntityName.mockResolvedValue("megaohm");
    archivistService.getKindValues.mockResolvedValue({
      values: [],
      total: 0,
      valueOf: [{ uid: 570599, name: "electric resistance scale" }],
    });
    archivistService.getAllRelatedFacts.mockResolvedValue([
      {
        fact_uid: 1,
        lh_object_uid: 570200,
        lh_object_name: "megaohm",
        rel_type_uid: 5523,
        rel_type_name: "is symbolised by",
        rh_object_uid: 570200,
        rh_object_name: "Mohm",
      },
    ]);

    const model = (await reader.readModel(570200, [1])) as any;
    expectReadModel(model);

    expect(model.names).toEqual([
      {
        name: "Mohm",
        relation: { uid: 5523, name: "is symbolised by" },
        language: null,
        factUid: 1,
        of: "megaohm",
      },
    ]);
  });

  it("gives a piece of information made as a value what it is about and its carriers (#1233)", async () => {
    archivistService.getEntityType.mockResolvedValue("qualification");
    archivistService.getEntityCategory.mockResolvedValue("information");
    archivistService.getEntityName.mockResolvedValue("Roof inspection notes");
    archivistService.getKindValues.mockResolvedValue({
      values: [],
      total: 0,
      valueOf: [{ uid: 970002, name: "information" }],
    });
    archivistService.getAllRelatedFacts.mockResolvedValue([
      {
        fact_uid: 1,
        lh_object_uid: 1000006900,
        lh_object_name: "the roof",
        rel_type_uid: 5046,
        rh_object_uid: 1000007100,
      },
      {
        fact_uid: 2,
        lh_object_uid: 1000007101,
        lh_object_name: "notes.pdf",
        rel_type_uid: 4996,
        rh_object_uid: 1000007100,
      },
    ]);

    const model = (await reader.readModel(1000007100, [1])) as any;
    expectReadModel(model);

    expect(model.about).toEqual([{ uid: 1000006900, name: "the roof" }]);
    expect(model.carriers).toEqual([{ uid: 1000007101, name: "notes.pdf" }]);
  });

  describe("a value (#1156)", () => {
    beforeEach(() => {
      archivistService.getEntityType.mockResolvedValue("qualification");
      archivistService.getEntityName.mockResolvedValue("overcast");
      archivistService.getKindValues.mockResolvedValue({
        values: [],
        total: 0,
        valueOf: [{ uid: 1000004336, name: "sky condition" }],
      });
    });

    it("reads a value as a value model that says what it is a value of", async () => {
      archivistService.getEntityCategory.mockResolvedValue("aspect");

      const model = await reader.readModel(1000004351, [1]);
      expectReadModel(model);

      expect(model).toEqual({
        uid: 1000004351,
        name: "overcast",
        nature: "qualification",
        category: "aspect",
        definitions: [],
        values: [],
        values_total: 0,
        value_of: [{ uid: 1000004336, name: "sky condition" }],
        versions: [],
        version_of: [],
        names: [],
        about: [],
        carriers: [],
        other_relations: [],
      });
      expect(archivistService.getKindValues).toHaveBeenCalledWith(
        1000004351,
        [1],
        25,
      );
      expect(aspectReader.retrieveKindOfAspectModel).not.toHaveBeenCalled();
    });

    it("lists a standard's editions, and what an edition is a version of", async () => {
      archivistService.getEntityCategory.mockResolvedValue("information");
      // The library: "MSS SP-75, 1998 edition" > 1393 > "MSS SP-75", and the
      // 1993 edition likewise; the two editions aren't linked to each other.
      archivistService.getAllRelatedFacts.mockResolvedValue([
        {
          lh_object_uid: 491999,
          lh_object_name: "MSS SP-75, 1998 edition",
          rel_type_uid: 1393,
          rh_object_uid: 491997,
          rh_object_name: "MSS SP-75",
        },
        {
          lh_object_uid: 491998,
          lh_object_name: "MSS SP-75, 1993 edition",
          rel_type_uid: 1393,
          rh_object_uid: 491997,
          rh_object_name: "MSS SP-75",
        },
      ]);

      const standard = await reader.readModel(491997, [1]);
      expectReadModel(standard);
      expect(standard).toMatchObject({
        versions: [
          { uid: 491998, name: "MSS SP-75, 1993 edition" },
          { uid: 491999, name: "MSS SP-75, 1998 edition" },
        ],
        version_of: [],
      });

      const edition = await reader.readModel(491999, [1]);
      expectReadModel(edition);
      expect(edition).toMatchObject({
        versions: [],
        version_of: [{ uid: 491997, name: "MSS SP-75" }],
      });
    });

    it("writes a physical object's category with a hyphen", async () => {
      archivistService.getEntityCategory.mockResolvedValue("physical object");

      const model = await reader.readModel(1000004351, [1]);
      expectReadModel(model);

      expect(model).toMatchObject({ category: "physical-object" });
    });

    it("calls an unknown category anything", async () => {
      archivistService.getEntityCategory.mockResolvedValue("something new");

      const model = await reader.readModel(1000004351, [1]);
      expectReadModel(model);

      expect(model).toMatchObject({ category: "anything" });
    });
  });
});
