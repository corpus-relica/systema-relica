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
import { TypeDetector } from "../validation/type.detector";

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
  };
  let aspectReader: { retrieveKindOfAspectModel: jest.Mock };
  let aspectIndividualReader: { retrieveIndividualAspectModel: jest.Mock };
  let informationReader: { retrieveKindOfInformationModel: jest.Mock };
  let informationIndividualReader: {
    retrieveIndividualInformationModel: jest.Mock;
  };

  beforeEach(async () => {
    archivistService = {
      getEntityType: jest.fn(),
      getEntityCategory: jest.fn(),
      getMethodDefKindUid: jest.fn().mockResolvedValue(null),
      getClassificationFacts: jest.fn().mockResolvedValue([]),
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

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ModelReader,
        { provide: ArchivistService, useValue: archivistService },
        { provide: EntityBaseService, useValue: {} },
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
        { provide: TypeDetector, useValue: {} },
      ],
    }).compile();

    reader = module.get<ModelReader>(ModelReader);
  });

  it("routes information KINDS to the information reader, not the aspect reader", async () => {
    archivistService.getEntityType.mockResolvedValue("kind");
    archivistService.getEntityCategory.mockResolvedValue("information");

    const model = await reader.readModel(970100, [1]);

    expect(informationReader.retrieveKindOfInformationModel).toHaveBeenCalledWith(
      970100,
      [1],
    );
    expect(aspectReader.retrieveKindOfAspectModel).not.toHaveBeenCalled();
    expect((model as any).category).toBe("information");
  });

  it("routes information INDIVIDUALS to the information reader, not the aspect reader", async () => {
    archivistService.getEntityType.mockResolvedValue("individual");
    archivistService.getEntityCategory.mockResolvedValue("information");

    const model = await reader.readModel(490211, [1]);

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
});
