import { PullService } from "../pull.service";
import { MAX_RECURSE_DEPTH, MAX_RECURSE_NODES } from "../pull.recursion";
import { AllowedEdge, FactRow, PullEntity, PullSpec } from "../pull.types";
import { Uid } from "@relica/types";

// The pull query is replaced by an in-memory walk over `facts` that follows the
// same rules as buildPullQuery's SQL (edges matched on the full path, the depth
// guard, one anchor or many), so these tests drive whole multi-level pulls.
jest.mock("../pull.parse", () => {
  const actual = jest.requireActual("../pull.parse");
  return {
    ...actual,
    buildPullQuery: (
      edges: AllowedEdge[],
      maxDepth: number,
      anchors: "one" | "many" = "one",
    ) => JSON.stringify({ pull: true, edges, maxDepth, anchors }),
  };
});

const VISIBLE = "1";
const HIDDEN = "2";

let nextFactUid = 1;
function fact(
  lh: Uid,
  rel: Uid,
  rh: Uid,
  extra: Partial<FactRow> = {},
): FactRow {
  return {
    // a counter; what a fact carries is a UID, text
    fact_uid: String(nextFactUid++),
    lh_object_uid: lh,
    lh_object_name: `thing ${lh}`,
    rel_type_uid: rel,
    rel_type_name: `rel ${rel}`,
    rh_object_uid: rh,
    rh_object_name: `thing ${rh}`,
    collection_uid: VISIBLE,
    ...extra,
  };
}

const token = (step: { relTypeUid: Uid; reverse: boolean }) =>
  `${step.reverse ? "R" : "F"}${step.relTypeUid}`;

function walk(facts: FactRow[], query: any, params: any[]): FactRow[] {
  const { edges, maxDepth, anchors } = query as {
    edges: AllowedEdge[];
    maxDepth: number;
    anchors: "one" | "many";
  };
  const roots: Uid[] = anchors === "many" ? params[0] : [params[0]];
  const out: FactRow[] = [];
  let frontier = roots.map((uid) => ({ uid, path: [] as string[] }));
  while (frontier.length) {
    const next: typeof frontier = [];
    for (const { uid, path } of frontier) {
      if (path.length > 0 && path.length >= Math.max(maxDepth, 1)) {
        continue;
      }
      for (const edge of edges) {
        if (edge.pathPrefix.map(token).join(".") !== path.join(".")) {
          continue;
        }
        for (const f of facts) {
          const near = edge.reverse ? f.rh_object_uid : f.lh_object_uid;
          if (near !== uid || !edge.relTypeUids.includes(f.rel_type_uid)) {
            continue;
          }
          const p = [...path, token(edge)];
          out.push({ ...f, path: p });
          next.push({
            uid: edge.reverse ? f.lh_object_uid : f.rh_object_uid,
            path: p,
          });
        }
      }
    }
    frontier = next;
  }
  return out;
}

// A thing's defining fact, as loadRootFact(s) picks it: its 1225.
function definingFacts(facts: FactRow[], uids: Uid[]): FactRow[] {
  return uids
    .map((uid) =>
      facts.find((f) => f.lh_object_uid === uid && f.rel_type_uid === "1225"),
    )
    .filter((f): f is FactRow => !!f);
}

function makeService(facts: FactRow[]) {
  const execQuery = jest.fn(async (sql: string, params: any[]) => {
    if (sql.startsWith("{")) {
      return walk(facts, JSON.parse(sql), params);
    }
    if (sql.includes("DISTINCT ON")) {
      return definingFacts(facts, params[0]);
    }
    return definingFacts(facts, [params[0]]);
  });
  const service = new PullService(
    { execQuery } as any,
    {
      lineageOf: jest.fn().mockResolvedValue([]),
      allDescendantsOf: jest.fn().mockResolvedValue([]),
    } as any,
    { getCategory: jest.fn().mockResolvedValue("occurrence") } as any,
  );
  const pullQueries = () =>
    execQuery.mock.calls.filter(([sql]) => sql.startsWith("{")).length;
  return { service, execQuery, pullQueries };
}

// The hand-written equivalent: the step written out `depth` times.
function handNested(
  shape: Record<string, any>,
  key: string,
  step: Record<string, any>,
  depth: number,
): Record<string, any> {
  if (depth === 0) {
    return { ...shape };
  }
  return {
    ...shape,
    [key]: { ...step, ...handNested(shape, key, step, depth - 1) },
  };
}

function withoutSummary(result: PullEntity): PullEntity {
  const { _pull, ...rest } = result;
  return rest;
}

const OCCURS_BEFORE = "1388";
const CLASSIFICATION = "1225";
const PART_OF = "1190";
const PERFORMER = "4761";

describe("PullService — _recurse (#1344)", () => {
  beforeEach(() => {
    nextFactUid = 1;
  });

  // A scene of five beats, A..E, each with a kind and a performer.
  const beats = ["101", "102", "103", "104", "105"];
  const sceneFacts = () => [
    ...beats.map((b) => fact(b, CLASSIFICATION, "900")),
    ...beats.map((b, i) => fact(b, PERFORMER, i % 2 === 0 ? "801" : "800")),
    ...beats.slice(0, -1).map((b, i) => fact(b, OCCURS_BEFORE, beats[i + 1])),
  ];
  const beatShape = {
    kind: { _via: CLASSIFICATION, name: { _field: "rh_object_name" } },
    by: { _via: PERFORMER, _array: true, name: { _field: "rh_object_name" } },
  };

  it("pulls a whole chain with one recursive node, equal to the hand-nested spec", async () => {
    const facts = sceneFacts();
    const recursive = makeService(facts);
    const result = await recursive.service.pull(
      "101",
      { ...beatShape, next: { _via: OCCURS_BEFORE, _recurse: true } },
      [VISIBLE],
    );

    const nested = makeService(facts);
    const expected = await nested.service.pull(
      "101",
      handNested(beatShape, "next", { _via: OCCURS_BEFORE }, beats.length),
      [VISIBLE],
    );

    expect(withoutSummary(result)).toEqual(expected);
    expect(result._pull).toEqual({ truncated: false, nodes: 4 });
    // The main query, then one query per link.
    expect(recursive.pullQueries()).toBe(5);

    let beat = result;
    const order = [beat._uid];
    while (beat.next) {
      beat = beat.next as PullEntity;
      order.push(beat._uid);
    }
    expect(order).toEqual(beats);
  });

  it("repeats a nested node: fields come from the fact that reached each thing", async () => {
    const SCENE = "50";
    const facts = [fact(SCENE, "5000", "101"), ...sceneFacts()];
    const shape = { name: { _field: "rh_object_name" }, ...beatShape };
    const spec: PullSpec = {
      first: {
        _via: "5000",
        ...shape,
        next: { _via: OCCURS_BEFORE, _recurse: true },
      },
    };
    const expectedSpec: PullSpec = {
      first: {
        _via: "5000",
        ...handNested(shape, "next", { _via: OCCURS_BEFORE }, beats.length),
      },
    };

    const result = await makeService(facts).service.pull(SCENE, spec, [
      VISIBLE,
    ]);
    const expected = await makeService(facts).service.pull(
      SCENE,
      expectedSpec,
      [VISIBLE],
    );

    expect(withoutSummary(result)).toEqual(expected);
    const second = (result.first as PullEntity).next as PullEntity;
    expect(second.name).toEqual({
      _factUid: second._factUid,
      value: "thing 102",
    });
  });

  it("gives each thing a root step reached the root's own fields, from its defining fact", async () => {
    const facts = sceneFacts();
    const { service, execQuery } = makeService(facts);
    const result = await service.pull(
      "101",
      {
        name: { _field: "lh_object_name" },
        next: { _via: OCCURS_BEFORE, _recurse: true },
      },
      [VISIBLE],
    );

    const second = result.next as PullEntity;
    const third = second.next as PullEntity;
    expect(result.name).toMatchObject({ value: "thing 101" });
    expect(second.name).toMatchObject({ value: "thing 102" });
    expect(third.name).toMatchObject({ value: "thing 103" });
    // The fields' fact is the thing's 1225, not the 1388 that reached it.
    const classifying = facts.find(
      (f) => f.lh_object_uid === "102" && f.rel_type_uid === CLASSIFICATION,
    )!;
    expect((second.name as any)._factUid).toBe(classifying.fact_uid);
    // One batched lookup per level, not one per thing.
    expect(
      execQuery.mock.calls.filter(([sql]) => sql.includes("DISTINCT ON")),
    ).toHaveLength(4);
  });

  it("stops after n steps for _recurse: n, without a truncation mark", async () => {
    const { service, pullQueries } = makeService(sceneFacts());
    const result = await service.pull(
      "101",
      { ...beatShape, next: { _via: OCCURS_BEFORE, _recurse: 2 } },
      [VISIBLE],
    );

    const second = result.next as PullEntity;
    const third = second.next as PullEntity;
    expect(third._uid).toBe("103");
    expect(third.kind).toBeDefined();
    expect(third.next).toBeUndefined();
    expect(third._truncated).toBeUndefined();
    expect(result._pull).toEqual({ truncated: false, nodes: 2 });
    expect(pullQueries()).toBe(3);
  });

  it("_recurse: n equals the step written out n times, arrays included", async () => {
    const facts = bikeFacts();
    const spec: PullSpec = {
      parts: {
        ...partsStep,
        ...partsShape,
        sub: { ...partsStep, _recurse: 1 },
      },
    };
    const expectedSpec: PullSpec = {
      parts: { ...partsStep, ...handNested(partsShape, "sub", partsStep, 1) },
    };

    const result = await makeService(facts).service.pull(BIKE, spec, [VISIBLE]);
    const expected = await makeService(facts).service.pull(BIKE, expectedSpec, [
      VISIBLE,
    ]);

    expect(withoutSummary(result)).toEqual(expected);
    // The kit is at the limit: no `sub` key, though it has a part.
    const [kit] = (result.parts as PullEntity[])[0].sub as PullEntity[];
    expect(kit._uid).toBe("31");
    expect(kit).not.toHaveProperty("sub");
    expect(kit._truncated).toBeUndefined();
  });

  it("fetches further when a thing already fetched turns out to be fewer steps in", async () => {
    // Beats 101..105 in a chain. Beat 101's part tree reaches 303 two steps
    // in (301 > 302 > 303), so with _recurse: 2 its part 304 is past the
    // limit there. Beat 104, fetched later, has 303 one step in (309 > 303),
    // so 304 is within the limit under beat 104 and must be fetched then.
    const facts = [
      ...sceneFacts(),
      fact("301", PART_OF, "101"),
      fact("302", PART_OF, "301"),
      fact("303", PART_OF, "302"),
      fact("304", PART_OF, "303"),
      fact("309", PART_OF, "104"),
      fact("303", PART_OF, "309"),
    ];
    const parts = { ...partsStep, ...partsShape };
    const spec: PullSpec = {
      parts: { ...parts, sub: { ...partsStep, _recurse: 2 } },
      next: { _via: OCCURS_BEFORE, _recurse: true },
    };
    const expectedSpec = handNested(
      { parts: { ...parts, ...handNested(partsShape, "sub", partsStep, 2) } },
      "next",
      { _via: OCCURS_BEFORE },
      beats.length,
    );

    const result = await makeService(facts).service.pull("101", spec, [
      VISIBLE,
    ]);
    const expected = await makeService(facts).service.pull(
      "101",
      expectedSpec,
      [VISIBLE],
    );

    expect(withoutSummary(result)).toEqual(expected);
    const fourth = ((result.next as PullEntity).next as PullEntity)
      .next as PullEntity;
    const [part] = fourth.parts as PullEntity[];
    const [shared] = part.sub as PullEntity[];
    expect(shared._uid).toBe("303");
    expect((shared.sub as PullEntity[]).map((p) => p._uid)).toEqual(["304"]);
    expect(result._pull!.truncated).toBe(false);
  });

  it("marks a loop and stops there: A before B before C before A", async () => {
    const facts = [
      fact("1", CLASSIFICATION, "900"),
      fact("2", CLASSIFICATION, "900"),
      fact("3", CLASSIFICATION, "900"),
      fact("1", OCCURS_BEFORE, "2"),
      fact("2", OCCURS_BEFORE, "3"),
      fact("3", OCCURS_BEFORE, "1"),
    ];
    const { service, pullQueries } = makeService(facts);
    const result = await service.pull(
      "1",
      { kind: beatShape.kind, next: { _via: OCCURS_BEFORE, _recurse: true } },
      [VISIBLE],
    );

    const c = (result.next as PullEntity).next as PullEntity;
    expect(c._uid).toBe("3");
    expect(c.next).toEqual({
      _uid: "1",
      _factUid: expect.any(String),
      _loop: true,
    });
    expect(result._pull).toEqual({ truncated: false, nodes: 3 });
    // A is never fetched again.
    expect(pullQueries()).toBe(3);
  });

  // A bike: two wheels, and one spoke kit that is part of both wheels.
  const BIKE = "10";
  const bikeFacts = () => [
    fact("21", PART_OF, BIKE),
    fact("22", PART_OF, BIKE),
    fact("31", PART_OF, "21"),
    fact("31", PART_OF, "22"),
    fact("41", PART_OF, "31"),
  ];
  const partsShape = { name: { _field: "lh_object_name" } };
  const partsStep = { _via: PART_OF, _reverse: true, _array: true };

  it("walks a tree in reverse and shows a shared part in full under both wholes", async () => {
    const facts = bikeFacts();
    const spec: PullSpec = {
      parts: {
        ...partsStep,
        ...partsShape,
        sub: { ...partsStep, _recurse: true },
      },
    };
    const expectedSpec: PullSpec = {
      parts: { ...partsStep, ...handNested(partsShape, "sub", partsStep, 4) },
    };

    const recursive = makeService(facts);
    const result = await recursive.service.pull(BIKE, spec, [VISIBLE]);
    const expected = await makeService(facts).service.pull(BIKE, expectedSpec, [
      VISIBLE,
    ]);

    expect(withoutSummary(result)).toEqual(expected);
    const wheels = result.parts as PullEntity[];
    for (const wheel of wheels) {
      const [kit] = wheel.sub as PullEntity[];
      expect(kit._uid).toBe("31");
      expect((kit.sub as PullEntity[]).map((p) => p._uid)).toEqual(["41"]);
    }
    expect(result._pull).toEqual({ truncated: false, nodes: 4 });
    // The kit is fetched once, though it shows twice: the wheels came with the
    // main query, then the kit, then the spoke.
    expect(recursive.pullQueries()).toBe(3);
  });

  it("follows the step's own collection rules: a hidden link ends the chain", async () => {
    const facts = sceneFacts();
    facts.find(
      (f) => f.rel_type_uid === OCCURS_BEFORE && f.lh_object_uid === "102",
    )!.collection_uid = HIDDEN;
    const { service } = makeService(facts);
    const result = await service.pull(
      "101",
      { ...beatShape, next: { _via: OCCURS_BEFORE, _recurse: true } },
      [VISIBLE],
    );

    const second = result.next as PullEntity;
    expect(second._uid).toBe("102");
    expect(second.next).toBeUndefined();
    expect(result._pull).toEqual({ truncated: false, nodes: 1 });
  });

  it("repeats a shape inside a repeated shape, equal to the hand-nested spec", async () => {
    // Beats in a chain; each beat has a part tree.
    const facts = [
      ...sceneFacts(),
      fact("201", PART_OF, "101"),
      fact("202", PART_OF, "201"),
      fact("203", PART_OF, "103"),
      fact("202", PART_OF, "203"), // 202 is part of two things in two beats
    ];
    const parts = { ...partsStep, ...partsShape };
    const spec: PullSpec = {
      ...beatShape,
      parts: { ...parts, sub: { ...partsStep, _recurse: true } },
      next: { _via: OCCURS_BEFORE, _recurse: true },
    };
    const beatWithParts = {
      ...beatShape,
      parts: { ...parts, ...handNested(partsShape, "sub", partsStep, 3) },
    };
    const expectedSpec = handNested(
      beatWithParts,
      "next",
      { _via: OCCURS_BEFORE },
      beats.length,
    );

    const result = await makeService(facts).service.pull("101", spec, [
      VISIBLE,
    ]);
    const expected = await makeService(facts).service.pull(
      "101",
      expectedSpec,
      [VISIBLE],
    );

    expect(withoutSummary(result)).toEqual(expected);
  });

  it(`marks the cut at ${MAX_RECURSE_DEPTH} steps when _recurse: true runs on`, async () => {
    const length = MAX_RECURSE_DEPTH + 5;
    const facts = Array.from({ length }, (_, i) =>
      fact(String(1000 + i), OCCURS_BEFORE, String(1001 + i)),
    );
    const { service } = makeService(facts);
    const result = await service.pull(
      "1000",
      { next: { _via: OCCURS_BEFORE, _recurse: true } },
      [VISIBLE],
    );

    let beat = result;
    let steps = 0;
    while (beat.next) {
      beat = beat.next as PullEntity;
      steps += 1;
    }
    expect(steps).toBe(MAX_RECURSE_DEPTH);
    expect(beat._truncated).toBe(true);
    expect(beat._truncatedReason).toBe("depth");
    expect(result._pull).toEqual({
      truncated: true,
      reason: "depth",
      nodes: MAX_RECURSE_DEPTH,
    });
  });

  it("marks the cut when the things fetched would pass the node budget", async () => {
    const ROOT = "1";
    const facts = Array.from({ length: MAX_RECURSE_NODES + 3 }, (_, i) =>
      fact(String(10_000 + i), PART_OF, ROOT),
    );
    const { service } = makeService(facts);
    const result = await service.pull(
      ROOT,
      { sub: { ...partsStep, _recurse: true } },
      [VISIBLE],
    );

    expect(result.sub as PullEntity[]).toHaveLength(MAX_RECURSE_NODES);
    expect(result._truncated).toBe(true);
    expect(result._truncatedReason).toBe("budget");
    expect(result._pull).toEqual({
      truncated: true,
      reason: "budget",
      nodes: MAX_RECURSE_NODES,
    });
  });

  it("marks the cut when shared things would show past the node budget", async () => {
    // Twelve levels, each thing reaching the next by two facts: few things to
    // fetch, but the answer doubles at every level.
    const facts: FactRow[] = [];
    for (let level = 1; level <= 12; level += 1) {
      facts.push(fact(String(level), OCCURS_BEFORE, String(level + 1)));
      facts.push(fact(String(level), OCCURS_BEFORE, String(level + 1)));
    }
    const { service, pullQueries } = makeService(facts);
    const result = await service.pull(
      "1",
      { next: { _via: OCCURS_BEFORE, _array: true, _recurse: true } },
      [VISIBLE],
    );

    expect(pullQueries()).toBe(13);
    expect(result._pull).toEqual({
      truncated: true,
      reason: "budget",
      nodes: MAX_RECURSE_NODES,
    });
    const cut: PullEntity[] = [];
    const visit = (entity: PullEntity) => {
      if (entity._truncated) {
        cut.push(entity);
      }
      ((entity.next as PullEntity[]) ?? []).forEach(visit);
    };
    visit(result);
    expect(cut.length).toBeGreaterThan(0);
    expect(cut.every((e) => e._truncatedReason === "budget")).toBe(true);
  });

  it("leaves a spec without _recurse as it was: no summary", async () => {
    const { service } = makeService(sceneFacts());
    const result = await service.pull("101", beatShape, [VISIBLE]);
    expect(result._pull).toBeUndefined();
  });
});
