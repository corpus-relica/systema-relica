import { Pool } from "pg";
import Redis from "ioredis";
import {
  e2ePool,
  e2eRedis,
  mintIndividual,
  mintKind,
} from "../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../test/e2e/method-services";

/**
 * Graph methods for document import — content check (#1269)
 *
 * The methods a document import (#956 stage D) writes with, following
 * MDR-002 50–56. The caller passes what the document says; the methods own
 * the conventions:
 *   - setPlace(placeUid)                 occurrence > 5083 > place
 *   - findOrCreateDate(year, month, day) the date whose UID is the date,
 *                                        named MM/DD/YYYY, classified 550571
 *   - setDate(year, month, day)          occurrence > 5198 > date
 *   - relateTo(relationUid, targetUid)   one fact, checked as Submit checks it
 *   - addAlias(phrase, relationUid, languageUid?)  Add Name's seven relations
 *   - say(speakerUid, text, listenerUid?) a spoken line (MDR-002 51)
 *   - show(text)                         text shown on a screen (MDR-002 55, #1274),
 *                                        mounted on visual display unit (#1298)
 * and addSynonym gives a synonym through addAlias; createOccurrence keeps a
 * description (MDR-002 50, #1274).
 *
 * Content check (#1056): checks these methods as stored on dev, on a
 * throwaway clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing. A
 * failure is a finding about dev content.
 */
describe("graph methods for document import — content check (#1269, #1274, #1298)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  const ANYTHING = 730000;
  const OCCURRENCE = 193671;
  const COMMUNICATION = 193469;
  const DATE = 550571;
  const PERSON = 990010;
  const CONVERSATION = 193696;
  const EXPRESSION = 193357;
  const SPEECH = 493670;
  const STATEMENT = 491285;
  const PHYSICAL_OBJECT = 730044;
  const ARTEFACT = 730063;
  // Gellish's screen kind (file 22, migration 018); a library UID, the same everywhere
  const VISUAL_DISPLAY_UNIT = 70449;
  const DISPLAY = 194490;
  const TEXT = 610425;
  const MESSAGE = 910107;

  const REQUIRED_METHODS = [
    { kindUid: OCCURRENCE, name: "setPlace" },
    { kindUid: DATE, name: "findOrCreateDate" },
    { kindUid: OCCURRENCE, name: "setDate" },
    { kindUid: ANYTHING, name: "relateTo" },
    { kindUid: ANYTHING, name: "addAlias" },
    { kindUid: ANYTHING, name: "addSynonym" },
    { kindUid: COMMUNICATION, name: "say" },
    { kindUid: OCCURRENCE, name: "createOccurrence" },
    { kindUid: VISUAL_DISPLAY_UNIT, name: "show" },
  ];

  const suffix = `di_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const named = (prefix: string) => `${prefix} ${suffix}`;

  let trinity: number;
  let cypher: number;
  let program: number; // a kind (addSynonym is the kind's, #1304)
  let call: number;
  let place: number;
  let french: number;
  let screen: number;
  let sign: number;

  const invoke = (
    target: number,
    method: string,
    params: Record<string, unknown>,
  ): Promise<any> =>
    s.runtime
      .invoke(
        target,
        method,
        params,
        [collectionUid],
        collectionUid,
        collectionUid,
      )
      .then((r: any) => r.raw ?? r);

  const factCount = async (): Promise<number> =>
    Number((await pgPool.query(`SELECT count(*) FROM facts`)).rows[0].count);

  /** The call is refused with `message` and writes nothing. */
  const refused = async (
    target: number,
    method: string,
    params: Record<string, unknown>,
    message: string | RegExp,
  ) => {
    const before = await factCount();
    await expect(invoke(target, method, params)).rejects.toThrow(message);
    expect(await factCount()).toBe(before);
  };

  /** Writes nothing (a repeat of a guarded call). */
  const noOp = async (
    target: number,
    method: string,
    params: Record<string, unknown>,
  ) => {
    const before = await factCount();
    await invoke(target, method, params);
    expect(await factCount()).toBe(before);
  };

  const facts = async (where: string, params: unknown[]) =>
    (
      await pgPool.query(
        `SELECT * FROM facts WHERE ${where} ORDER BY fact_uid`,
        params,
      )
    ).rows;

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);

    const vdu = await pgPool.query(
      `SELECT 1 FROM facts
        WHERE lh_object_uid = $1 AND lh_object_name = 'visual display unit'
          AND rel_type_uid = 1146 AND rh_object_uid = 70107`,
      [VISUAL_DISPLAY_UNIT],
    );
    if (vdu.rows.length === 0) {
      throw new Error(
        "Content check: no 'visual display unit' under display in the dev snapshot (migration 018)",
      );
    }

    for (const { kindUid, name } of REQUIRED_METHODS) {
      if (!(await s.registry.lookup(kindUid, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${kindUid} in the dev snapshot`,
        );
      }
    }

    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000 LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );
    const lang = await pgPool.query(
      `SELECT lh_object_uid FROM facts
        WHERE rel_type_uid = 1726 AND rh_object_uid = 910035 AND lh_object_name = 'French'
        ORDER BY fact_uid LIMIT 1`,
    );
    if (lang.rows.length === 0) {
      throw new Error(
        "Content check: no language 'French' in the dev snapshot",
      );
    }
    french = Number(lang.rows[0].lh_object_uid);

    const individual = async (prefix: string, kindUid: number) =>
      (
        await mintIndividual(s.factService, {
          name: named(prefix),
          kindUid,
          collectionUid,
        })
      ).uid;
    trinity = await individual("Trinity", PERSON);
    cypher = await individual("Cypher", PERSON);
    program = (
      await mintKind(s.factService, {
        name: named("program"),
        parentUid: PERSON,
        collectionUid,
      })
    ).uid;
    place = await individual("Heart O' the City Hotel", 730044);
    call = await individual("Cypher–Trinity call", CONVERSATION);
    screen = await individual("computer screen", VISUAL_DISPLAY_UNIT);
    sign = await individual("neon sign", ARTEFACT);
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("say", () => {
    it("writes a spoken line: the act, its words and what they mean", async () => {
      const text =
        "Yeah. Is everything in place? You weren't supposed to relieve me.";
      const result = await invoke(call, "say", {
        speakerUid: cypher,
        text,
        listenerUid: trinity,
      });
      const { line, words, content } = result.returnMap;
      const opening = "Yeah. Is everything in place? You…";

      const [lineFact] = await facts(
        `lh_object_uid = $1 AND rel_type_uid = 1225`,
        [line],
      );
      expect(lineFact).toMatchObject({
        lh_object_name: `${named("Cypher")} says: ${opening}`,
        rh_object_uid: String(EXPRESSION),
      });
      const [wordsFact] = await facts(
        `lh_object_uid = $1 AND rel_type_uid = 1225`,
        [words],
      );
      expect(wordsFact).toMatchObject({
        lh_object_name: `${named("Cypher")}'s words: ${opening}`,
        rh_object_uid: String(SPEECH),
      });
      const [contentFact] = await facts(
        `lh_object_uid = $1 AND rel_type_uid = 1726`,
        [content],
      );
      expect(contentFact).toMatchObject({
        lh_object_name: `${named("Cypher")}'s line: ${opening}`,
        rh_object_uid: String(STATEMENT),
        partial_definition: text,
        full_definition: `is a statement ${text}`,
      });

      const lineFacts = await facts(
        `lh_object_uid = $1 AND rel_type_uid <> 1225`,
        [line],
      );
      expect(
        lineFacts.map((f) => [Number(f.rel_type_uid), Number(f.rh_object_uid)]),
      ).toEqual([
        [1254, call],
        [4761, cypher],
        [5644, trinity],
        [4786, Number(words)],
      ]);
      const presents = await facts(
        `lh_object_uid = $1 AND rel_type_uid = 4996`,
        [words],
      );
      expect(presents.map((f) => Number(f.rh_object_uid))).toEqual([
        Number(content),
      ]);
    }, 30000);

    it("leaves the listener out when none is given, and makes a new content each time", async () => {
      const first = await invoke(call, "say", {
        speakerUid: trinity,
        text: "Yes.",
      });
      const second = await invoke(call, "say", {
        speakerUid: trinity,
        text: "Yes.",
      });
      expect(second.returnMap.content).not.toEqual(first.returnMap.content);
      const participants = await facts(
        `lh_object_uid = $1 AND rel_type_uid = 5644`,
        [first.returnMap.line],
      );
      expect(participants).toHaveLength(0);
    }, 30000);

    it("is said in a communication only", async () => {
      await refused(
        trinity,
        "say",
        { speakerUid: cypher, text: "hi" },
        /No method "say" found/,
      );
    }, 20000);
  });

  describe("show", () => {
    it("writes a showing: the event, the shown text and what it says", async () => {
      const text = "Call trans opt:  received.  2-19-96  13:24:18  REC:Log>";
      const result = await invoke(screen, "show", { text });
      const { showing, shown, content } = result.returnMap;
      const opening = "Call trans opt: received. 2-19-96 13:24:18…";

      const [showingFact] = await facts(
        `lh_object_uid = $1 AND rel_type_uid = 1225`,
        [showing],
      );
      expect(showingFact).toMatchObject({
        lh_object_name: `${named("computer screen")} shows: ${opening}`,
        rh_object_uid: String(DISPLAY),
      });
      const [shownFact] = await facts(
        `lh_object_uid = $1 AND rel_type_uid = 1225`,
        [shown],
      );
      expect(shownFact).toMatchObject({
        lh_object_name: `${named("computer screen")}'s text: ${opening}`,
        rh_object_uid: String(TEXT),
      });
      const [contentFact] = await facts(
        `lh_object_uid = $1 AND rel_type_uid = 1726`,
        [content],
      );
      expect(contentFact).toMatchObject({
        lh_object_name: `${named("computer screen")}'s message: ${opening}`,
        rh_object_uid: String(MESSAGE),
        partial_definition: text,
        full_definition: `is a message ${text}`,
      });

      const showingFacts = await facts(
        `lh_object_uid = $1 AND rel_type_uid <> 1225`,
        [showing],
      );
      expect(
        showingFacts.map((f) => [
          Number(f.rel_type_uid),
          Number(f.rh_object_uid),
        ]),
      ).toEqual([
        [5644, screen],
        [4786, Number(shown)],
      ]);
      const presents = await facts(
        `lh_object_uid = $1 AND rel_type_uid = 4996`,
        [shown],
      );
      expect(presents.map((f) => Number(f.rh_object_uid))).toEqual([
        Number(content),
      ]);
    }, 30000);

    it("makes a new content each time", async () => {
      const first = await invoke(screen, "show", {
        text: "Trace program: running",
      });
      const second = await invoke(screen, "show", {
        text: "Trace program: running",
      });
      expect(second.returnMap.content).not.toEqual(first.returnMap.content);
    }, 30000);

    it("is offered on a screen only, not on any physical object", async () => {
      for (const target of [sign, place]) {
        await refused(
          target,
          "show",
          { text: "Trace program: running" },
          /No method "show" found/,
        );
      }
    }, 20000);
  });

  describe("createOccurrence", () => {
    it("keeps a description in both definition columns, or none", async () => {
      const described = await invoke(CONVERSATION, "createOccurrence", {
        name: named("phone call"),
        kindUid: CONVERSATION,
        description: "a phone call",
      });
      const [withWord] = await facts(
        `lh_object_uid = $1 AND rel_type_uid = 1225`,
        [described.returnMap.newEntity],
      );
      expect(withWord).toMatchObject({
        partial_definition: "a phone call",
        full_definition: "a phone call",
      });

      const bare = await invoke(CONVERSATION, "createOccurrence", {
        name: named("another call"),
        kindUid: CONVERSATION,
      });
      const [without] = await facts(
        `lh_object_uid = $1 AND rel_type_uid = 1225`,
        [bare.returnMap.newEntity],
      );
      expect(without.partial_definition || null).toBeNull();
    }, 20000);
  });

  describe("setPlace", () => {
    it("writes the place once", async () => {
      await invoke(call, "setPlace", { placeUid: place });
      const rows = await facts(`lh_object_uid = $1 AND rel_type_uid = 5083`, [
        call,
      ]);
      expect(rows.map((f) => Number(f.rh_object_uid))).toEqual([place]);
      await noOp(call, "setPlace", { placeUid: place });
    }, 20000);
  });

  describe("findOrCreateDate and setDate", () => {
    it("makes the date once, whose UID is the date", async () => {
      await invoke(DATE, "findOrCreateDate", { year: 1999, month: 3, day: 31 });
      await noOp(DATE, "findOrCreateDate", { year: 1999, month: 3, day: 31 });
      const rows = await facts(
        `lh_object_uid = 19990331 AND rel_type_uid = 1225 AND collection_uid = $1`,
        [collectionUid],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        lh_object_name: "03/31/1999",
        rh_object_uid: String(DATE),
      });
    }, 20000);

    it("dates the occurrence once", async () => {
      await invoke(call, "setDate", { year: 1999, month: 3, day: 31 });
      const rows = await facts(`lh_object_uid = $1 AND rel_type_uid = 5198`, [
        call,
      ]);
      expect(
        rows.map((f) => [Number(f.rh_object_uid), f.rh_object_name]),
      ).toEqual([[19990331, "03/31/1999"]]);
      await noOp(call, "setDate", { year: 1999, month: 3, day: 31 });
    }, 20000);

    it("refuses a date that doesn't exist", async () => {
      await refused(
        call,
        "setDate",
        { year: 1999, month: 2, day: 29 },
        "February 29, 1999 isn't a date",
      );
    }, 20000);
  });

  describe("relateTo", () => {
    it("writes one fact, and refuses it again either way round", async () => {
      await invoke(call, "relateTo", { relationUid: 5644, targetUid: cypher });
      const rows = await facts(
        `lh_object_uid = $1 AND rel_type_uid = 5644 AND rh_object_uid = $2`,
        [call, cypher],
      );
      expect(rows).toHaveLength(1);
      await refused(
        call,
        "relateTo",
        { relationUid: 5644, targetUid: cypher },
        /already exists \(fact \d+\)/,
      );
    }, 20000);

    it("refuses what Submit refuses, and the relations with their own method", async () => {
      await refused(
        trinity,
        "relateTo",
        { relationUid: 1254, targetUid: call },
        /can't play role1 \(partial occurrence\)/,
      );
      await refused(
        trinity,
        "relateTo",
        { relationUid: 1225, targetUid: PERSON },
        "use create",
      );
    }, 20000);
  });

  describe("addAlias and addSynonym", () => {
    it("gives an abbreviation once, and a synonym in French", async () => {
      await invoke(trinity, "addAlias", { phrase: "Trin", relationUid: 1982 });
      await noOp(trinity, "addAlias", { phrase: "Trin", relationUid: 1982 });
      await invoke(trinity, "addAlias", {
        phrase: "Trinité",
        relationUid: 1981,
        languageUid: french,
      });
      const rows = await facts(
        `lh_object_uid = $1 AND rh_object_uid = $1 AND rel_type_uid IN (1981, 1982)`,
        [trinity],
      );
      expect(
        rows.map((f) => [Number(f.rel_type_uid), f.lh_object_name, f.language]),
      ).toEqual([
        [1982, "Trin", "English"],
        [1981, "Trinité", "French"],
      ]);
    }, 20000);

    it("refuses an inverse on a person", async () => {
      await refused(
        trinity,
        "addAlias",
        { phrase: "x", relationUid: 1986 },
        /An inverse is a name for a kind of relation/,
      );
    }, 20000);

    it("addSynonym still gives a kind a synonym once", async () => {
      await invoke(program, "addSynonym", { phrase: "sentient program" });
      await noOp(program, "addSynonym", { phrase: "sentient program" });
      const rows = await facts(
        `lh_object_uid = $1 AND rh_object_uid = $1 AND rel_type_uid = 1981`,
        [program],
      );
      expect(rows.map((f) => f.lh_object_name)).toEqual(["sentient program"]);
    }, 20000);
  });
});
