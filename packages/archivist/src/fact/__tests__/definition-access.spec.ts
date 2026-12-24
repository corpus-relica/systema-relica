import type { Uid } from "@relica/types";
import {
  CREATE_DENIED_MESSAGE,
  DeleteScope,
  isDefinitionRefusedMessage,
  isDenialMessage,
} from "@relica/websocket-contracts";
import { CreateDeniedError } from "../create-access";
import {
  assertDefinitionsAllowed,
  DefinitionNews,
  definitionMadeBy,
  DefinitionProblem,
  DefinitionRow,
  definitionsQuery,
  DefinitionWrite,
  judgeDefinitions,
} from "../definition-access";
import { publicCollectionsQuery } from "../public-collections";

const OWN = "1000000500";
const OWN_TOO = "1000000501";
const PUBLIC = "1000000600";
const HIDDEN = "1000000700";
const LIBRARY = "1045";

const X = "1000000001";
const P = "1000000002";
const NEW = "1000000003";
const NEW_PARENT = "1000000004";
const UNSEEN = "1000000005";
const ANYTHING = "730000";
const DAY = "20261224";
const MONTH = "20261200";
const NUMBER = "#340E-2";

const user: DeleteScope = {
  visibleCollections: [OWN, OWN_TOO, PUBLIC, LIBRARY],
  writableCollections: [OWN, OWN_TOO],
  defaultCollectionId: OWN,
  isAdmin: false,
};
const publisher: DeleteScope = {
  ...user,
  writableCollections: [OWN, PUBLIC],
};
const admin: DeleteScope = { ...user, isAdmin: true };

let lastFact = 2000000000;
const row = (
  uid: Uid,
  collection_uid: Uid | null,
  more: Partial<DefinitionRow> = {},
): DefinitionRow => ({
  role: "definition",
  fact_uid: String((lastFact += 1)),
  uid,
  name: `name of ${uid}`,
  collection_uid,
  collection_name: "fx",
  ...more,
});

const define = (
  lh: unknown,
  rh: unknown,
  collection_uid: unknown,
  rel: unknown = "1146",
): DefinitionWrite => ({
  lh_object_uid: lh,
  rel_type_uid: rel,
  rh_object_uid: rh,
  collection_uid,
});

const problemOf = (
  writes: DefinitionWrite[],
  rows: DefinitionRow[],
  scope: DeleteScope,
  news?: DefinitionNews,
  publicCollections: Uid[] = [PUBLIC, LIBRARY],
): DefinitionProblem | null =>
  judgeDefinitions(writes, { rows, publicCollections }, scope, news);

const ruleOf = (...args: Parameters<typeof problemOf>) =>
  problemOf(...args)?.rule ?? "allowed";

const run = (rows: DefinitionRow[], publicCollections = [PUBLIC, LIBRARY]) =>
  jest.fn(async (sql: string) =>
    sql === publicCollectionsQuery
      ? publicCollections.map((uid) => ({ uid }))
      : (rows as any[]),
  );

const answerOf = async (
  writes: DefinitionWrite[],
  rows: DefinitionRow[],
  scope: DeleteScope | null,
  news?: DefinitionNews,
) =>
  assertDefinitionsAllowed(
    run(rows),
    writes,
    scope,
    () => new CreateDeniedError(),
    news,
  ).then(
    () => "allowed",
    (error: Error) => error.message,
  );

describe("who may define a public entity (#178)", () => {
  it("refuses a user's definition of a public entity", () => {
    const parent = row(P, PUBLIC);
    for (const home of [PUBLIC, LIBRARY, null]) {
      for (const rel of ["1146", "1225", "1726"]) {
        const graph = [row(X, home), parent];
        expect(ruleOf([define(X, P, OWN, rel)], graph, user)).toBe("authority");
      }
    }
    expect(ruleOf([define(X, P, OWN, "1190")], [row(X, null)], user)).toBe(
      "allowed",
    );
    const alsoTheirs = [row(X, OWN), row(X, PUBLIC), parent];
    expect(ruleOf([define(X, P, OWN)], alsoTheirs, user)).toBe("authority");
    const twoHomes = [row(X, PUBLIC), row(X, LIBRARY), parent];
    expect(ruleOf([define(X, P, PUBLIC)], twoHomes, publisher)).toBe(
      "authority",
    );
  });

  it("reads a UID sent as a number as the UID it is stored as", () => {
    const sent = define(Number(X), Number(P), OWN, 1146);
    const graph = [row(X, PUBLIC), row(P, PUBLIC)];
    expect(ruleOf([sent], graph, user)).toBe("authority");
  });

  it("allows a new entity and the caller's own entity", () => {
    const parent = row(P, PUBLIC);
    const news = { introduced: [NEW] };
    expect(ruleOf([define("1", P, OWN)], [parent], user)).toBe("allowed");
    expect(ruleOf([define(NEW, P, OWN)], [parent], user, news)).toBe("allowed");
    expect(ruleOf([define(NEW, P, PUBLIC)], [parent], publisher, news)).toBe(
      "allowed",
    );
    for (const home of [OWN, OWN_TOO]) {
      const mine = [row(X, home), row(X, OWN), parent];
      expect(ruleOf([define(X, P, OWN)], mine, user)).toBe("allowed");
    }
    const onlyMine = [row(X, OWN), row(P, OWN)];
    expect(ruleOf([define(X, P, OWN)], onlyMine, user)).toBe("allowed");
  });

  it("asks for authority over every definition of a private entity", () => {
    const graph = [row(X, OWN), row(X, HIDDEN), row(P, PUBLIC)];
    expect(ruleOf([define(X, P, OWN)], graph, user)).toBe("authority");
    expect(ruleOf([define(X, P, OWN)], graph, admin)).toBe("authority");
  });

  it("refuses a public entity a private definition, admins included", () => {
    const graph = [row(X, PUBLIC), row(P, PUBLIC)];
    for (const scope of [admin, publisher]) {
      expect(problemOf([define(X, P, OWN)], graph, scope)).toEqual({
        rule: "destination",
        uid: X,
      });
      expect(ruleOf([define(X, P, PUBLIC)], graph, scope)).toBe("allowed");
    }
    expect(ruleOf([define(X, P, null)], graph, admin)).toBe("allowed");
  });

  it("refuses a public entity a private parent", () => {
    const graph = [row(X, PUBLIC), row(P, OWN)];
    for (const scope of [admin, publisher]) {
      expect(problemOf([define(X, P, PUBLIC)], graph, scope)).toEqual({
        rule: "dependency",
        uid: X,
        on: P,
      });
    }
    expect(ruleOf([define("1", P, PUBLIC)], graph, admin)).toBe("dependency");
    for (const universal of [ANYTHING, NUMBER, DAY]) {
      expect(ruleOf([define(X, universal, PUBLIC)], graph, admin)).toBe(
        "allowed",
      );
    }
  });

  it("refuses to make an entity public while a private definition of it remains", () => {
    const graph = [row(X, OWN), row(P, PUBLIC)];
    expect(problemOf([define(X, P, PUBLIC)], graph, admin)).toEqual({
      rule: "publishes",
      uid: X,
    });
  });

  it("judges an entity that only a public fact builds on as public", () => {
    const news = { introduced: [X] };
    const use = (home: Uid | null) => row(X, home, { role: "use" });
    const parent = row(P, PUBLIC);
    const on = (rows: DefinitionRow[], home: Uid | null, scope = admin) =>
      ruleOf([define(X, P, home)], [...rows, parent], scope, news);
    expect(on([use(PUBLIC)], OWN)).toBe("destination");
    expect(on([use(PUBLIC)], PUBLIC)).toBe("allowed");
    expect(on([use(PUBLIC)], OWN, user)).toBe("authority");
    expect(on([use(OWN)], OWN, user)).toBe("allowed");
  });

  it("judges the new facts of one write together", () => {
    const parent = row(P, PUBLIC);
    const childOf = define("1", "2", PUBLIC);
    const both = (home: Uid) => [childOf, define("2", P, home)];
    for (const [home, answer] of [
      [PUBLIC, "allowed"],
      [OWN, "dependency"],
    ] as const) {
      const writes = both(home);
      expect(ruleOf(writes, [parent], admin)).toBe(answer);
      expect(ruleOf([...writes].reverse(), [parent], admin)).toBe(answer);
    }
    const twice = [define("1", P, PUBLIC), define("1", P, OWN, "1726")];
    expect(ruleOf(twice, [parent], admin)).toBe("publishes");
    expect(ruleOf([...twice].reverse(), [parent], admin)).toBe("destination");
  });

  it("lets a new entity rest on one the same write defines later", () => {
    const news = { introduced: [NEW, NEW_PARENT] };
    const child = [define(NEW, NEW_PARENT, PUBLIC)];
    expect(ruleOf(child, [], admin, news)).toBe("allowed");
    expect(ruleOf(child, [row(NEW_PARENT, OWN)], admin, news)).toBe(
      "dependency",
    );
  });

  it("judges an update by the row before and after it", () => {
    const parent = row(P, PUBLIC);
    const stored = (home: Uid, rel = "1146") => ({
      fact_uid: "2100000000",
      ...define(X, P, home, rel),
    });
    const own = (home: Uid) => row(X, home, { fact_uid: "2100000000" });
    const update = (before: any, set: any, rows: DefinitionRow[], as = admin) =>
      ruleOf([definitionMadeBy(before, set)!], [...rows, parent], as, {
        newIn: [],
      });

    expect(
      update(stored(PUBLIC), { collection_uid: OWN }, [
        own(PUBLIC),
        row(X, PUBLIC),
      ]),
    ).toBe("destination");
    expect(update(stored(PUBLIC), { collection_uid: OWN }, [own(PUBLIC)])).toBe(
      "destination",
    );
    expect(update(stored(OWN), { collection_uid: PUBLIC }, [own(OWN)])).toBe(
      "allowed",
    );
    expect(
      update(stored(OWN), { collection_uid: PUBLIC }, [own(OWN), row(X, OWN)]),
    ).toBe("publishes");
    expect(
      update(stored(OWN, "1190"), { rel_type_uid: "1146" }, [row(X, PUBLIC)]),
    ).toBe("destination");
    expect(
      update(
        stored(OWN, "1190"),
        { rel_type_uid: "1146" },
        [row(X, PUBLIC)],
        user,
      ),
    ).toBe("authority");

    const unjudged: [any, any][] = [
      [stored(OWN), { partial_definition: "that is reworded" }],
      [stored(OWN), { collection_uid: OWN, rh_object_uid: P }],
      [stored(OWN), { rel_type_uid: "1190" }],
      [stored(OWN, "1190"), { collection_uid: PUBLIC }],
    ];
    for (const [before, set] of unjudged) {
      expect(definitionMadeBy(before, set)).toBeNull();
    }
  });

  it("judges an update with the new facts of the same write", () => {
    const moved = definitionMadeBy(
      { fact_uid: "2100000000", ...define(X, P, PUBLIC) },
      { rh_object_uid: NEW_PARENT },
    )!;
    const graph = [row(X, PUBLIC, { fact_uid: "2100000000" }), row(P, PUBLIC)];
    const news = (home: Uid) => ({
      introduced: [NEW_PARENT],
      newIn: [],
      alongside: [define(NEW_PARENT, P, home)],
    });
    expect(ruleOf([moved], graph, admin, news(OWN))).toBe("dependency");
    expect(ruleOf([moved], graph, admin, news(PUBLIC))).toBe("allowed");
  });

  it("refuses anyone a definition of anything", () => {
    for (const scope of [user, publisher, admin]) {
      for (const home of [OWN, PUBLIC, null]) {
        expect(
          ruleOf([define(ANYTHING, P, home)], [row(P, PUBLIC)], scope),
        ).toBe("anything");
      }
    }
    expect(
      ruleOf([define(ANYTHING, P, null)], [row(P, null)], admin, {}, []),
    ).toBe("anything");
  });

  it("exempts only the canonical definition of a date or a number", () => {
    const canonical = [
      [DAY, "1225", "550571"],
      [NUMBER, "1726", "928234"],
      ["#5", "1726", "920245"],
      ["#0", "1726", "920005"],
      ["#-5", "1726", "920005"],
    ];
    const other = [
      [DAY, "1225", P],
      [DAY, "1146", "550571"],
      [NUMBER, "1726", "928233"],
      [NUMBER, "1146", "928234"],
      [NUMBER, "1225", "928234"],
    ];
    const kinds = [P, "550571", "928233", "928234", "920245", "920005"].map(
      (uid) => row(uid, LIBRARY),
    );
    const judge = (fact: string[], home: Uid | null, scope: DeleteScope) =>
      ruleOf([define(fact[0], fact[2], home, fact[1])], kinds, scope);
    for (const fact of canonical) {
      expect(judge(fact, OWN, user)).toBe("allowed");
      expect(judge(fact, OWN, admin)).toBe("allowed");
    }
    for (const fact of other) {
      expect(judge(fact, OWN, user)).toBe("authority");
      expect(judge(fact, PUBLIC, publisher)).toBe("authority");
      expect(judge(fact, OWN, admin)).toBe("destination");
      expect(judge(fact, PUBLIC, admin)).toBe("allowed");
    }
    const month = [row(MONTH, LIBRARY), row("550571", LIBRARY)];
    expect(ruleOf([define(MONTH, "550571", OWN, "1225")], month, user)).toBe(
      "authority",
    );
  });

  it("passes over an entity the caller can't see", () => {
    const hidden = [row(UNSEEN, HIDDEN), row(X, PUBLIC), row(P, PUBLIC)];
    const missing = [row(X, PUBLIC), row(P, PUBLIC)];
    for (const graph of [hidden, missing]) {
      for (const scope of [user, admin]) {
        for (const home of [OWN, PUBLIC]) {
          expect(ruleOf([define(UNSEEN, P, home)], graph, scope)).toBe(
            "allowed",
          );
          expect(ruleOf([define(X, UNSEEN, home)], graph, scope)).toBe(
            "allowed",
          );
        }
      }
    }
  });

  it("judges a new entity that already has its UID", () => {
    const write = [define(NEW, P, PUBLIC)];
    const graph = [row(P, OWN)];
    expect(ruleOf(write, graph, admin)).toBe("allowed");
    expect(ruleOf(write, graph, admin, { introduced: [NEW] })).toBe(
      "dependency",
    );
  });

  it("asks only for authority while no collection is public", () => {
    const loaded = [row(P, LIBRARY)];
    expect(ruleOf([define("1", P, null)], loaded, admin, {}, [])).toBe(
      "allowed",
    );
    expect(ruleOf([define("1", P, null)], loaded, admin)).toBe("allowed");
    expect(ruleOf([define("1", P, null)], [row(P, OWN)], admin)).toBe(
      "dependency",
    );
    const global = [row(X, null), row(P, LIBRARY)];
    expect(ruleOf([define(X, P, LIBRARY)], global, admin, {}, [])).toBe(
      "allowed",
    );
    expect(ruleOf([define(X, P, OWN)], global, user, {}, [])).toBe("authority");
  });

  it("says which rule refused an admin: destination, dependency or anything", async () => {
    const graph = [
      row(X, PUBLIC, { name: "widget" }),
      row(P, OWN, { name: "secret" }),
      row(NEW, OWN, { name: "draft" }),
    ];
    const answers = {
      destination: await answerOf([define(X, P, OWN)], graph, admin),
      dependency: await answerOf([define(X, P, PUBLIC)], graph, admin),
      publishes: await answerOf([define(NEW, X, PUBLIC)], graph, admin),
      anything: await answerOf([define(ANYTHING, X, PUBLIC)], graph, admin),
    };
    expect(answers).toEqual({
      destination: `Definition refused: "widget" is public, so a fact that defines it goes in a public collection.`,
      dependency: `Definition refused: "widget" is public, or would be, and can't rest on "secret", which isn't public.`,
      publishes: `Definition refused: "draft" would become public while another fact that defines it is in a private collection.`,
      anything: `Definition refused: nothing is above "anything", so no fact can define it.`,
    });
    for (const message of Object.values(answers)) {
      expect(isDefinitionRefusedMessage(message)).toBe(true);
      expect(isDenialMessage(message)).toBe(false);
    }
  });

  it("tells anyone but an admin only that the write is denied", async () => {
    const graph = [row(X, PUBLIC), row(P, OWN)];
    const answers = [
      await answerOf([define(X, P, OWN)], graph, user),
      await answerOf([define(X, P, OWN)], graph, publisher),
      await answerOf([define(X, P, PUBLIC)], graph, publisher),
      await answerOf([define(ANYTHING, X, OWN)], graph, user),
    ];
    expect(new Set(answers)).toEqual(new Set([CREATE_DENIED_MESSAGE]));
  });

  it("names an entity in a refusal only from a fact the caller sees", async () => {
    const graph = [
      row(X, HIDDEN, { role: "use", name: "hidden name" }),
      row(X, PUBLIC, { role: "use", name: "" }),
      row(P, PUBLIC),
    ];
    const sent = { ...define(X, P, OWN), lh_object_name: "sent name" };
    expect(await answerOf([sent], graph, admin, { introduced: [X] })).toContain(
      `"sent name" is public`,
    );
    const unnamed = define(X, P, OWN);
    expect(
      await answerOf([unnamed], graph, admin, { introduced: [X] }),
    ).toContain(`${X} is public`);

    const defined = [
      row(X, HIDDEN, { name: "hidden name" }),
      row(X, PUBLIC, { name: "public name" }),
      row(P, PUBLIC),
    ];
    expect(await answerOf([sent], defined, admin)).toContain(
      `"public name" is public`,
    );
    const nameless = [row(X, PUBLIC, { name: "" }), row(P, PUBLIC)];
    expect(await answerOf([sent], nameless, admin)).toContain(`${X} is public`);
  });

  it("says in a method that the library is read-only", async () => {
    const graph = [row(X, LIBRARY, { name: "widget" }), row(P, LIBRARY)];
    for (const scope of [user, admin]) {
      expect(
        await answerOf([define(X, P, OWN)], graph, {
          ...scope,
          libraryReadOnly: true,
        }),
      ).toMatch(
        /^The definition of "widget" is in the library collection "fx"/,
      );
    }
  });

  it("reads nothing for an internal caller or a write that defines nothing", async () => {
    const query = run([]);
    const denied = () => new CreateDeniedError();
    await assertDefinitionsAllowed(query, [define(X, P, OWN)], null, denied);
    await assertDefinitionsAllowed(
      query,
      [define(X, P, OWN, "1190"), define(null, P, OWN)],
      user,
      denied,
    );
    expect(query).not.toHaveBeenCalled();

    await assertDefinitionsAllowed(query, [define("1", P, OWN)], user, denied);
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      definitionsQuery,
      publicCollectionsQuery,
    ]);
  });
});
