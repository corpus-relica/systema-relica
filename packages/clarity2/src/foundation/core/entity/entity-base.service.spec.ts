import { EntityBaseService } from "./entity-base.service";
import { ArchivistService } from "../archivist/archivist.service";

describe("EntityBaseService.retrieveKindOfEntityModel (#1226)", () => {
  const archivist = {
    getEntityName: jest.fn().mockResolvedValue("electric resistance scale"),
    getSupertypes: jest.fn().mockResolvedValue([1733]),
    getDefinitions: jest
      .fn()
      .mockResolvedValue(["is a scale typically expressed in Ohm"]),
    getKindValues: jest.fn().mockResolvedValue({
      values: [{ uid: 570104, name: "ohm" }],
      total: 7,
      valueOf: [],
    }),
  };
  const service = new EntityBaseService(
    archivist as unknown as ArchivistService,
  );

  it("gives every kind its values, the first 25, with how many there are", async () => {
    const model = await service.retrieveKindOfEntityModel(570599, [1, 2]);

    expect(model).toEqual({
      uid: 570599,
      name: "electric resistance scale",
      nature: "kind",
      category: "anything",
      definitions: ["is a scale typically expressed in Ohm"],
      supertypes: [1733],
      values: [{ uid: 570104, name: "ohm" }],
      values_total: 7,
      value_of: [],
    });
    expect(archivist.getKindValues).toHaveBeenCalledWith(570599, [1, 2], 25);
  });
});
