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
    rel_type_uid: "5138",
    rh_object_uid: rh,
  });

  let environments: any[];
  let repository: { find: jest.Mock; save: jest.Mock; query: jest.Mock };
  let service: EnvironmentService;

  /** The environments whose facts were written, by id. */
  const written = () => repository.query.mock.calls.map(([, [, id]]) => id);

  beforeEach(() => {
    environments = [
      {
        id: "env-a",
        userId: "1",
        facts: [
          fact("10", "1", "2"),
          fact("11", "2", "3"),
          fact("12", "4", "5"),
        ],
      },
      {
        id: "env-b",
        userId: "2",
        facts: [fact("11", "2", "3"), fact("13", "3", "6")],
      },
      { id: "env-c", userId: "3", facts: [fact("14", "7", "8")] },
    ];
    repository = {
      find: jest.fn(async () => environments),
      save: jest.fn(async (environment) => environment),
      query: jest.fn(async () => []),
    };
    service = new EnvironmentService(repository as any, {} as any);
  });

  it("removes deleted facts from every environment holding them", async () => {
    const evicted = await service.evictDeleted(["11"]);

    expect(evicted.map((e) => e.environment.id)).toEqual(["env-a", "env-b"]);
    expect(environments[0].facts.map((f) => f.fact_uid)).toEqual(["10", "12"]);
    expect(environments[1].facts.map((f) => f.fact_uid)).toEqual(["13"]);
    expect(evicted.map((e) => e.removedFactUids)).toEqual([["11"], ["11"]]);
  });

  it("reports only the entities nothing left in the environment refers to", async () => {
    const evicted = await service.evictDeleted(["11"]);

    // env-a still has 2 (fact 10); 3 is gone. env-b still has 3 (fact 13); 2 is gone.
    expect(evicted[0].orphanedEntityUids).toEqual(["3"]);
    expect(evicted[1].orphanedEntityUids).toEqual(["2"]);
  });

  it("removes every fact touching a deleted entity", async () => {
    const evicted = await service.evictDeleted([], ["2"]);

    expect(environments[0].facts.map((f) => f.fact_uid)).toEqual(["12"]);
    expect(environments[1].facts.map((f) => f.fact_uid)).toEqual(["13"]);
    expect(evicted[0].removedFactUids).toEqual(["10", "11"]);
    expect(evicted[0].orphanedEntityUids.sort()).toEqual(["1", "2", "3"]);
  });

  it("evicts one # number without touching another (#32)", async () => {
    // Number("#34E-1") and Number("#340E-2") are both NaN, and a Set holds
    // one NaN: compared as numbers, deleting either evicted both.
    environments[2].facts = [
      fact("14", "7", "#34E-1"),
      fact("15", "7", "#340E-2"),
    ];

    const evicted = await service.evictDeleted([], ["#34E-1"]);

    expect(evicted).toHaveLength(1);
    expect(evicted[0].removedFactUids).toEqual(["14"]);
    expect(evicted[0].orphanedEntityUids).toEqual(["#34E-1"]);
    expect(environments[2].facts).toEqual([fact("15", "7", "#340E-2")]);
  });

  it("reports a # number as orphaned only when nothing left mentions it (#32)", async () => {
    environments[2].facts = [
      fact("14", "#34E-1", "8"),
      fact("15", "#340E-2", "9"),
    ];

    const evicted = await service.evictDeleted(["14"]);

    expect(evicted[0].orphanedEntityUids.sort()).toEqual(["#34E-1", "8"]);
  });

  it("saves only the environments that changed", async () => {
    await service.evictDeleted(["14"]);

    expect(written()).toEqual(["env-c"]);
  });

  it("changes nothing when no environment holds the facts", async () => {
    expect(await service.evictDeleted(["99"], ["98"])).toEqual([]);
    expect(repository.query).not.toHaveBeenCalled();
  });

  it("leaves the environment's updated_at alone (#1377)", async () => {
    await service.evictDeleted(["14"]);

    // The newest environment opens by default: an eviction nobody in it
    // asked for must not make it the newest. save() would stamp it.
    expect(repository.save).not.toHaveBeenCalled();
    const [sql, [facts, id]] = repository.query.mock.calls[0];
    expect(sql).toBe("UPDATE environments SET facts = $1::jsonb WHERE id = $2");
    expect(JSON.parse(facts)).toEqual([]);
    expect(id).toBe("env-c");
  });
});

/**
 * #1377: rewrites of existing facts (an edit, a rename, a collection update)
 * reach every environment holding the facts, as Archivist announced them.
 */
describe("EnvironmentService.applyChanges (#1377)", () => {
  const fact = (fact_uid: any, extra: Record<string, unknown> = {}) => ({
    fact_uid,
    lh_object_uid: "1",
    lh_object_name: "Dick Jones",
    rel_type_uid: "5138",
    rh_object_uid: "2",
    rh_object_name: "Oakland",
    collection_uid: "500",
    collection_name: "Notes",
    ...extra,
  });

  let environments: any[];
  let repository: { find: jest.Mock; save: jest.Mock; query: jest.Mock };
  let service: EnvironmentService;

  const written = () => repository.query.mock.calls.map(([, [, id]]) => id);

  beforeEach(() => {
    environments = [
      { id: "env-a", userId: "1", facts: [fact("10"), fact("11")] },
      { id: "env-b", userId: "2", facts: [fact("11")] },
      {
        id: "env-c",
        userId: "3",
        facts: [fact("12", { collection_uid: "600" })],
      },
    ];
    repository = {
      find: jest.fn(async () => environments),
      save: jest.fn(async (environment) => environment),
      query: jest.fn(async () => []),
    };
    service = new EnvironmentService(repository as any, {} as any);
  });

  it("renames in every environment holding the facts, only the columns given", async () => {
    const changed = await service.applyChanges([
      { fact_uid: "10", set: { lh_object_name: "Richard Jones" } },
      { fact_uid: "11", set: { lh_object_name: "Richard Jones" } },
    ]);

    expect(changed.map((c) => c.environment.id)).toEqual(["env-a", "env-b"]);
    expect(environments[0].facts).toEqual([
      fact("10", { lh_object_name: "Richard Jones" }),
      fact("11", { lh_object_name: "Richard Jones" }),
    ]);
    expect(changed[1].facts).toEqual([
      fact("11", { lh_object_name: "Richard Jones" }),
    ]);
    expect(written()).toEqual(["env-a", "env-b"]);
  });

  it("replaces an edited fact with the row as it now reads", async () => {
    // A direction swap: the two sides change places.
    const swapped = fact("11", {
      lh_object_uid: "2",
      lh_object_name: "Oakland",
      rh_object_uid: "1",
      rh_object_name: "Dick Jones",
    });

    const changed = await service.applyChanges([
      { fact_uid: "11", set: swapped },
    ]);

    expect(changed.map((c) => c.facts)).toEqual([[swapped], [swapped]]);
    expect(environments[0].facts).toEqual([fact("10"), swapped]);
  });

  it("never adds a fact an environment doesn't hold (an edit after an eviction)", async () => {
    const changed = await service.applyChanges([
      { fact_uid: "99", set: fact("99") },
      { fact_uid: "12", set: { rh_object_name: "Berkeley" } },
    ]);

    expect(changed.map((c) => c.environment.id)).toEqual(["env-c"]);
    expect(environments[0].facts.map((f) => f.fact_uid)).toEqual(["10", "11"]);
    expect(environments[2].facts.map((f) => f.fact_uid)).toEqual(["12"]);
  });

  it("tells # number fact UIDs apart (#32)", async () => {
    // Keyed by Number(), every non-digit UID was the same NaN key.
    environments[2].facts = [fact("#1E-1"), fact("#2E-1")];

    const changed = await service.applyChanges([
      { fact_uid: "#1E-1", set: { rh_object_name: "Berkeley" } },
    ]);

    expect(changed[0].facts).toEqual([
      fact("#1E-1", { rh_object_name: "Berkeley" }),
    ]);
    expect(environments[2].facts[1].rh_object_name).toBe("Oakland");
  });

  it("names every held fact of a renamed collection, with its classification as rewritten", async () => {
    environments[2].facts.push(
      fact("13", {
        lh_object_uid: "600",
        lh_object_name: "Old notes",
        rel_type_uid: "1225",
        collection_uid: "700",
      }),
    );
    const classification = fact("13", {
      lh_object_uid: "600",
      lh_object_name: "Field notes",
      rel_type_uid: "1225",
      collection_uid: "700",
    });

    const changed = await service.applyChanges(
      [{ fact_uid: "13", set: classification }],
      { uid: "600", name: "Field notes" },
    );

    expect(changed.map((c) => c.environment.id)).toEqual(["env-c"]);
    expect(environments[2].facts).toEqual([
      fact("12", { collection_uid: "600", collection_name: "Field notes" }),
      classification,
    ]);
  });

  it("writes nothing when the environments already read that way", async () => {
    const changed = await service.applyChanges([
      { fact_uid: "10", set: { lh_object_name: "Dick Jones" } },
    ]);

    expect(changed).toEqual([]);
    expect(repository.query).not.toHaveBeenCalled();
  });

  it("does nothing for no changes", async () => {
    expect(await service.applyChanges([])).toEqual([]);
    expect(repository.find).not.toHaveBeenCalled();
  });

  it("leaves the environment's updated_at alone", async () => {
    await service.applyChanges([
      { fact_uid: "12", set: { rh_object_name: "Berkeley" } },
    ]);

    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.query.mock.calls[0][0]).toBe(
      "UPDATE environments SET facts = $1::jsonb WHERE id = $2",
    );
  });
});
