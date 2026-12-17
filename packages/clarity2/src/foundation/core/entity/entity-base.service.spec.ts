import { EntityBaseService } from "./entity-base.service";
import { ArchivistService } from "../archivist/archivist.service";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";

describe("EntityBaseService", () => {
  const archivist = {
    getEntityName: jest.fn(),
    getSupertypeRefs: jest.fn(),
    getDefinitions: jest.fn(),
    getKindValues: jest.fn(),
    getSubtypeRefs: jest.fn(),
    getIndividualRefs: jest.fn(),
    getAllRelatedFacts: jest.fn(),
    getClassifierRefs: jest.fn(),
  };
  const service = new EntityBaseService(
    archivist as unknown as ArchivistService,
  );

  beforeEach(() => {
    for (const fn of Object.values(archivist)) fn.mockReset();
  });

  describe("retrieveKindOfEntityModel", () => {
    beforeEach(() => {
      archivist.getEntityName.mockResolvedValue("electric resistance scale");
      archivist.getSupertypeRefs.mockResolvedValue([
        { uid: "1733", name: "scale" },
      ]);
      archivist.getDefinitions.mockResolvedValue([
        "is a scale typically expressed in Ohm",
      ]);
      archivist.getKindValues.mockResolvedValue({
        values: [{ uid: "570104", name: "ohm" }],
        total: 7,
        valueOf: [],
      });
      archivist.getSubtypeRefs.mockResolvedValue({ refs: [], total: 0 });
      archivist.getIndividualRefs.mockResolvedValue({ refs: [], total: 0 });
      archivist.getAllRelatedFacts.mockResolvedValue([]);
    });

    it("gives every kind its values, the first 25, with how many there are (#1226)", async () => {
      const model = await service.retrieveKindOfEntityModel("570599", [
        "1",
        "2",
      ]);
      expectReadModel(model);

      expect(model).toMatchObject({
        uid: "570599",
        name: "electric resistance scale",
        nature: "kind",
        category: "anything",
        definitions: ["is a scale typically expressed in Ohm"],
        values: [{ uid: "570104", name: "ohm" }],
        values_total: 7,
        value_of: [],
      });
      expect(archivist.getKindValues).toHaveBeenCalledWith(
        "570599",
        ["1", "2"],
        25,
      );
    });

    it("names its supertypes (#1227, #1247)", async () => {
      archivist.getSupertypeRefs.mockResolvedValue([
        { uid: "2849", name: "plural object" },
        { uid: "4000", name: "second parent" },
      ]);

      const model = await service.retrieveKindOfEntityModel("970178", ["1"]);
      expectReadModel(model);

      expect(model.supertypes).toEqual([
        { uid: "2849", name: "plural object" },
        { uid: "4000", name: "second parent" },
      ]);
    });

    it("lists its first subtypes and individuals with how many there are (#1227)", async () => {
      archivist.getSubtypeRefs.mockResolvedValue({
        refs: [{ uid: "700009", name: "capital city" }],
        total: 4,
      });
      archivist.getIndividualRefs.mockResolvedValue({
        refs: [{ uid: "1000003765", name: "San Francisco" }],
        total: 433,
      });

      const model = await service.retrieveKindOfEntityModel("700008", ["1"]);
      expectReadModel(model);

      expect(model).toMatchObject({
        subtypes: [{ uid: "700009", name: "capital city" }],
        subtypes_total: 4,
        individuals: [{ uid: "1000003765", name: "San Francisco" }],
        individuals_total: 433,
      });
      expect(archivist.getSubtypeRefs).toHaveBeenCalledWith(
        "700008",
        ["1"],
        25,
      );
      expect(archivist.getIndividualRefs).toHaveBeenCalledWith(
        "700008",
        ["1"],
        25,
      );
    });

    it("lists its names (#1227)", async () => {
      archivist.getAllRelatedFacts.mockResolvedValue([
        {
          fact_uid: "1",
          lh_object_uid: "570599",
          lh_object_name: "resistance scale",
          rel_type_uid: "1981",
          rel_type_name: "is a synonym of",
          rh_object_uid: "570599",
          rh_object_name: "electric resistance scale",
        },
      ]);

      const model = await service.retrieveKindOfEntityModel("570599", ["1"]);
      expectReadModel(model);

      expect(model.names).toEqual([
        {
          name: "resistance scale",
          relation: { uid: "1981", name: "is a synonym of" },
          language: null,
          factUid: "1",
        },
      ]);
    });
  });

  describe("retrieveIndividualEntityModel (#1227)", () => {
    it("names its kinds and lists its names (#1227, #1247)", async () => {
      archivist.getClassifierRefs.mockResolvedValue([
        { uid: "1000004334", name: "weather state" },
      ]);
      archivist.getEntityName.mockResolvedValue("San Francisco - state");
      archivist.getAllRelatedFacts.mockResolvedValue([]);

      const model = await service.retrieveIndividualEntityModel("1000006384", [
        "1",
      ]);
      expectReadModel(model);

      expect(model).toEqual({
        uid: "1000006384",
        name: "San Francisco - state",
        nature: "individual",
        category: "anything",
        classifiers: [{ uid: "1000004334", name: "weather state" }],
        names: [],
        other_relations: [],
      });
    });
  });
});
