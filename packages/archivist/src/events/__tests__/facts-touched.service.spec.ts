import { FactsTouchedService, RESYNC_CHUNK } from "../facts-touched.service";
import { ThingChange, ThingChangeBus } from "../thing-change-bus.service";
import { Uid } from "@relica/types";

/**
 * #951: after direct SQL, `facts:touched` reads the named facts again and
 * announces them like the services' own writes, so the taxonomy caches, the
 * embeddings and Aperture's environments all follow.
 */
describe("FactsTouchedService (#951)", () => {
  const stored = (fact_uid: Uid, lh: Uid, rel: Uid, rh: Uid) => ({
    fact_uid,
    lh_object_uid: lh,
    rel_type_uid: rel,
    rh_object_uid: rh,
  });

  function setup(rows: ReturnType<typeof stored>[]) {
    const graph = {
      execQuery: jest.fn(async (_query: string, [uids]: [Uid[]]) =>
        rows.filter((row) => uids.includes(row.fact_uid)),
      ),
    };
    const summary = {
      entities: 1,
      c3Errors: [],
      c3Fallbacks: [],
      failed: [],
    };
    const cache = { reconcile: jest.fn(async () => summary) };
    const bus = new ThingChangeBus();
    const announced: ThingChange[] = [];
    bus.onChange((change) => announced.push(change));
    const service = new FactsTouchedService(graph as any, cache as any, bus);
    return { service, graph, cache, announced, summary };
  }

  it("announces the facts as they now read, and the missing ones", async () => {
    const { service, announced } = setup([stored("2001", "10", "1225", "20")]);

    const result = await service.touch({ factUids: ["2001", "2002"] });

    expect(result).toEqual({
      facts: 1,
      missing: ["2002"],
      entities: 0,
      taxonomy: null,
    });
    expect(announced).toEqual([
      {
        kind: "facts-resynced",
        rows: [stored("2001", "10", "1225", "20")],
        missing: ["2002"],
      },
    ]);
  });

  it("reconciles the taxonomy for 1146/1726 facts and the named entities", async () => {
    const { service, cache, summary } = setup([
      stored("2001", "10", "1146", "20"),
      stored("2002", "11", "1726", "21"),
      stored("2003", "12", "1225", "22"),
    ]);

    const result = await service.touch({
      factUids: ["2001", "2002", "2003"],
      entityUids: ["10", "13"],
    });

    expect(cache.reconcile).toHaveBeenCalledWith(["10", "11", "13"]);
    expect(result.taxonomy).toBe(summary);
  });

  it("re-embeds each named entity", async () => {
    const { service, announced } = setup([]);

    const result = await service.touch({ entityUids: ["13", "13", "14"] });

    expect(result.entities).toBe(2);
    expect(announced).toEqual([
      { kind: "thing-changed", uid: "13" },
      { kind: "thing-changed", uid: "14" },
    ]);
  });

  it(`announces at most ${RESYNC_CHUNK} facts at a time`, async () => {
    const rows = Array.from({ length: RESYNC_CHUNK + 1 }, (_, i) =>
      stored(String(3000 + i), "10", "1225", "20"),
    );
    const { service, announced } = setup(rows);

    await service.touch({ factUids: rows.map((row) => row.fact_uid) });

    expect(
      announced.map((change) =>
        change.kind === "facts-resynced" ? change.rows.length : null,
      ),
    ).toEqual([RESYNC_CHUNK, 1]);
  });

  it("reads many fact UIDs in a few queries", async () => {
    const { service, graph } = setup([]);

    await service.touch({
      factUids: Array.from({ length: 2_500 }, (_, i) => String(5000 + i)),
    });

    expect(graph.execQuery).toHaveBeenCalledTimes(3);
  });
});
