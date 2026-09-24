import { EnvironmentService } from "./environment.service";

/**
 * #1050: evicting deleted facts from environments. Each environment is judged
 * by its own stored facts: it loses the deleted facts and every fact touching
 * a deleted entity, and reports the entities nothing left in it refers to.
 */
describe("EnvironmentService.evictDeleted (#1050)", () => {
  const fact = (fact_uid: any, lh: any, rh: any) => ({
    fact_uid,
    lh_object_uid: lh,
    rel_type_uid: 5138,
    rh_object_uid: rh,
  });

  let environments: any[];
  let repository: { find: jest.Mock; save: jest.Mock };
  let service: EnvironmentService;

  beforeEach(() => {
    environments = [
      {
        id: "env-a",
        userId: "1",
        facts: [fact(10, 1, 2), fact(11, 2, 3), fact(12, 4, 5)],
      },
      { id: "env-b", userId: "2", facts: [fact(11, 2, 3), fact(13, 3, 6)] },
      { id: "env-c", userId: "3", facts: [fact(14, 7, 8)] },
    ];
    repository = {
      find: jest.fn(async () => environments),
      save: jest.fn(async (environment) => environment),
    };
    service = new EnvironmentService(repository as any, {} as any);
  });

  it("removes deleted facts from every environment holding them", async () => {
    const evicted = await service.evictDeleted([11]);

    expect(evicted.map((e) => e.environment.id)).toEqual(["env-a", "env-b"]);
    expect(environments[0].facts.map((f) => f.fact_uid)).toEqual([10, 12]);
    expect(environments[1].facts.map((f) => f.fact_uid)).toEqual([13]);
    expect(evicted.map((e) => e.removedFactUids)).toEqual([[11], [11]]);
  });

  it("reports only the entities nothing left in the environment refers to", async () => {
    const evicted = await service.evictDeleted([11]);

    // env-a still has 2 (fact 10); 3 is gone. env-b still has 3 (fact 13); 2 is gone.
    expect(evicted[0].orphanedEntityUids).toEqual([3]);
    expect(evicted[1].orphanedEntityUids).toEqual([2]);
  });

  it("removes every fact touching a deleted entity", async () => {
    const evicted = await service.evictDeleted([], [2]);

    expect(environments[0].facts.map((f) => f.fact_uid)).toEqual([12]);
    expect(environments[1].facts.map((f) => f.fact_uid)).toEqual([13]);
    expect(evicted[0].removedFactUids).toEqual([10, 11]);
    expect(evicted[0].orphanedEntityUids.sort()).toEqual([1, 2, 3]);
  });

  it("matches UIDs stored as strings", async () => {
    environments[2].facts = [fact("14", "7", "8")];

    const evicted = await service.evictDeleted([14]);

    expect(evicted).toHaveLength(1);
    expect(evicted[0].removedFactUids).toEqual([14]);
    expect(evicted[0].orphanedEntityUids).toEqual([7, 8]);
    expect(environments[2].facts).toEqual([]);
  });

  it("saves only the environments that changed", async () => {
    await service.evictDeleted([14]);

    expect(repository.save).toHaveBeenCalledTimes(1);
    expect(repository.save).toHaveBeenCalledWith(environments[2]);
  });

  it("changes nothing when no environment holds the facts", async () => {
    expect(await service.evictDeleted([99], [98])).toEqual([]);
    expect(repository.save).not.toHaveBeenCalled();
  });
});
