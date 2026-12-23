import { ModelService } from "./model.service";

describe("ModelService.fetchPull", () => {
  it("adds _taxonomy from the hierarchy's entities, specific to general", async () => {
    const clarity = {
      fetchPull: jest.fn().mockResolvedValue({ data: { result: {} } }),
    };
    const archivist = {
      getSpecializationHierarchy: jest
        .fn()
        .mockResolvedValue({ entities: [{ uid: "10" }, { uid: "20" }] }),
    };
    const service = new ModelService(clarity as any, archivist as any);

    const pulled = await service.fetchPull("10", {}, ["7"]);

    expect(pulled.data.result._taxonomy).toEqual(["10", "20"]);
  });
});

describe("ModelService.scaffoldFacts", () => {
  it("scaffoldFacts passes the caller's collections to Clarity2", async () => {
    const clarity = { scaffoldFacts: jest.fn().mockResolvedValue({}) };
    const service = new ModelService(clarity as any, {} as any);

    await service.scaffoldFacts({ a: 1 }, { _uid: "1001" }, ["7"], { b: 2 });

    expect(clarity.scaffoldFacts.mock.calls).toEqual([
      [{ a: 1 }, { _uid: "1001" }, ["7"], { b: 2 }],
    ]);
  });
});
