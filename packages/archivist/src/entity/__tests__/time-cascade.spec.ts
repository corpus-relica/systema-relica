import { DeleteScope } from "@relica/websocket-contracts";
import { CascadeFact, timeCascade } from "../time-cascade";
import { Uid } from "@relica/types";

/**
 * #1392: deleting an occurrence or a state takes along its period, the
 * period's points and their time values, each only when nothing outside the
 * delete uses it and the caller may delete it; anything else stays, quietly.
 */
const OWN = "500";
const PUBLIC = "600";
const HIDDEN = "700";

const userScope: DeleteScope = {
  visibleCollections: [OWN, PUBLIC],
  writableCollections: [OWN],
  isAdmin: false,
};

const TIME_RELATIONS = ["4800", "4871", "4872", "1785"];
const TIME_IN_MS = "1000000023";

const MEETING = "100";
const OTHER = "101";
const PERIOD = "200";
const OTHER_PERIOD = "201";
const BEGIN = "300";
const END = "301";
const BEGIN_VALUE = "400";
const END_VALUE = "401";

let nextFact = 1;
const fact = (
  lh: Uid,
  rel: Uid,
  rh: Uid,
  collection_uid: Uid | null = OWN,
  extra: Partial<CascadeFact> = {},
): CascadeFact => ({
  fact_uid: String(nextFact++), // pg answers bigints as text
  lh_object_uid: String(lh),
  rel_type_uid: rel,
  rh_object_uid: String(rh),
  collection_uid,
  ...extra,
});

/** A period with both ends, each point with its time value. */
const periodFacts = (period: Uid, collection = OWN) => [
  fact(period, "1225", "2064", collection),
  fact(period, "1384", BEGIN, collection),
  fact(period, "1281", END, collection),
];
const pointFacts = (point: Uid, value: Uid) => [
  fact(point, "1225", "550023"),
  fact(point, "5025", value),
];
const valueFacts = (value: Uid) => [fact(value, "1726", TIME_IN_MS)];

describe("timeCascade (#1392)", () => {
  let graph: CascadeFact[];
  let fetched: number[][];

  const fetch = async (uids: Uid[]) => {
    fetched.push(uids);
    return graph.filter((f) =>
      uids.some(
        (uid) =>
          f.lh_object_uid === uid ||
          f.rh_object_uid === uid ||
          (f.uom_uid != null && f.uom_uid === uid),
      ),
    );
  };
  const involving = (uid: Uid) =>
    graph.filter((f) => f.lh_object_uid === uid || f.rh_object_uid === uid);
  const cascade = (scope: DeleteScope | null = userScope, going = [MEETING]) =>
    timeCascade(going, going.flatMap(involving), TIME_RELATIONS, fetch, scope);

  beforeEach(() => {
    nextFact = 1;
    fetched = [];
    graph = [
      fact(MEETING, "1225", "193671"),
      fact(MEETING, "4872", PERIOD),
      ...periodFacts(PERIOD),
      ...pointFacts(BEGIN, BEGIN_VALUE),
      ...pointFacts(END, END_VALUE),
      ...valueFacts(BEGIN_VALUE),
      ...valueFacts(END_VALUE),
    ];
  });

  it("takes the period, its points and their values when nothing else uses them", async () => {
    const { uids, facts } = await cascade();

    expect(uids.sort()).toEqual(
      [PERIOD, BEGIN, END, BEGIN_VALUE, END_VALUE].sort(),
    );
    // Every fact but the meeting's own two, which the entity delete takes.
    expect(facts).toHaveLength(graph.length - 2);
  });

  it("keeps a point another period uses, and that point's value", async () => {
    graph.push(
      fact(OTHER, "4872", OTHER_PERIOD),
      fact(OTHER_PERIOD, "1225", "2064"),
      fact(OTHER_PERIOD, "1384", BEGIN),
    );

    const { uids } = await cascade();

    expect(uids.sort()).toEqual([PERIOD, END, END_VALUE].sort());
  });

  it("keeps a period that is another thing's deadline, and its points", async () => {
    graph.push(fact(OTHER, "4871", PERIOD));

    await expect(cascade()).resolves.toEqual({ uids: [], facts: [] });
  });

  it("takes a period two going things share, but only when both go", async () => {
    graph.push(fact(OTHER, "4872", PERIOD));

    expect((await cascade(userScope, [MEETING])).uids).toEqual([]);
    expect((await cascade(userScope, [MEETING, OTHER])).uids).toContain(PERIOD);
  });

  it("takes an end-only period (#1349), which has no begin", async () => {
    graph = graph.filter(
      (f) =>
        f.rel_type_uid !== "1384" &&
        f.lh_object_uid !== BEGIN &&
        f.lh_object_uid !== BEGIN_VALUE,
    );

    const { uids } = await cascade();

    expect(uids.sort()).toEqual([PERIOD, END, END_VALUE].sort());
  });

  it("takes a point the thing is anchored to directly (4800), with its value", async () => {
    graph = [
      fact(MEETING, "1225", "193671"),
      fact(MEETING, "4800", BEGIN),
      ...pointFacts(BEGIN, BEGIN_VALUE),
      ...valueFacts(BEGIN_VALUE),
    ];

    const { uids } = await cascade();

    expect(uids.sort()).toEqual([BEGIN, BEGIN_VALUE].sort());
  });

  it("keeps a value another fact uses as its unit", async () => {
    graph.push(fact(OTHER, "5025", "7", OWN, { uom_uid: END_VALUE }));

    const { uids } = await cascade();

    expect(uids).not.toContain(END_VALUE);
    expect(uids).toContain(END);
  });

  it("keeps a period whose facts the caller may not delete, and says nothing", async () => {
    graph = graph.filter((f) => f.lh_object_uid !== PERIOD);
    graph.push(...periodFacts(PERIOD, HIDDEN));

    await expect(cascade()).resolves.toEqual({ uids: [], facts: [] });
  });

  it("keeps a point used by a fact the caller can't see", async () => {
    graph.push(fact(OTHER, "4800", END, HIDDEN));

    const { uids } = await cascade();

    expect(uids).not.toContain(END);
    expect(uids).not.toContain(END_VALUE);
    expect(uids).toContain(BEGIN);
  });

  it("lets internal (null) callers take what sits in any collection", async () => {
    graph = graph.filter((f) => f.lh_object_uid !== PERIOD);
    graph.push(...periodFacts(PERIOD, HIDDEN));

    expect((await cascade(null)).uids).toContain(PERIOD);
  });

  it("ignores the other end of a time fact that isn't a period or a point", async () => {
    graph = [
      fact(MEETING, "1225", "193671"),
      fact(MEETING, "4872", OTHER),
      fact(OTHER, "1225", "730044"),
    ];

    await expect(cascade()).resolves.toEqual({ uids: [], facts: [] });
  });

  it("fetches nothing for a thing with no place in time", async () => {
    graph = [fact(MEETING, "1225", "193671")];

    await expect(cascade()).resolves.toEqual({ uids: [], facts: [] });
    expect(fetched).toEqual([]);
  });

  it("takes a deleted period's own points and values", async () => {
    const { uids } = await cascade(userScope, [PERIOD]);

    expect(uids.sort()).toEqual([BEGIN, END, BEGIN_VALUE, END_VALUE].sort());
  });
});
