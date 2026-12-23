import { Test, TestingModule } from "@nestjs/testing";
import { ConfigModule } from "@nestjs/config";
import { PullService } from "../pull.service";
import { PushService, PushFactDraft } from "../push.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { UIDService } from "../../uid/uid.service";
import { CacheService } from "../../cache/cache.service";
import { FactService } from "../../fact/fact.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { LinearizationService } from "../../linearization/linearization.service";
import { PullEntity, PullResult, PullScalar, PullSpec } from "../pull.types";
import Redis from "ioredis";
import { e2eRedis, insertFacts } from "../../../test/e2e/harness";
import { compareUids, isStoredUid, isTempUid, isUid, Uid } from "@relica/types";

describe("Pull/Push roundtrip (integration)", () => {
  let testingModule: TestingModule;
  let pullService: PullService;
  let pushService: PushService;
  let graphService: GraphServicePg;
  let uidService: UIDService;
  let redis: Redis;
  let factService: FactService;

  let environmentReady = true;

  const testSuffix = Date.now() % 1000000;
  // Fixture UIDs: counted as numbers, used as UIDs (text)
  const uid = (n: number): Uid => String(n);
  const rootNumber = 950000000 + testSuffix;
  const rootUid = uid(rootNumber);
  const periodUid = uid(rootNumber + 1);
  const startPointUid = uid(rootNumber + 2);
  const startScalarUid = uid(rootNumber + 3);
  const endPointUid = uid(rootNumber + 4);
  const endScalarUid = uid(rootNumber + 5);
  const participantAlphaUid = uid(rootNumber + 10);
  const participantBetaUid = uid(rootNumber + 11);
  const informationUid = uid(rootNumber + 20);

  const rootName = `Integration Meeting ${testSuffix}`;
  const periodName = `Integration Period ${testSuffix}`;
  const startPointName = `Integration Start ${testSuffix}`;
  const endPointName = `Integration End ${testSuffix}`;

  const collectionUid = uid(870000000 + testSuffix);
  const collectionName = "Integration Roundtrip Collection";

  const pullSpec: PullSpec = {
    _type: ["1225", "1000000022"], // meeting
    name: { _field: "lh_object_name" },
    period: {
      _via: "4872",
      _type: ["1225", "2064"], // period
      name: { _field: "rh_object_name" },
      start_point: {
        _via: "1384",
        _type: ["1225", "550023"], // point in time
        name: { _field: "rh_object_name" },
        value: {
          _via: "5025",
          _field: "rh_object_name",
          _type: ["1225", "1000000023"],
        },
        precision: { _via: "5025", _field: "uom_name" },
      },
      end_point: {
        _via: "1281",
        _type: ["1225", "550023"],
        name: { _field: "rh_object_name" },
        value: {
          _via: "5025",
          _field: "rh_object_name",
          _type: ["1225", "1000000023"],
        },
        precision: { _via: "5025", _field: "uom_name" },
      },
    },
    participants: {
      _via: "5644",
      _type: ["1225", "990010"],
      _array: true,
      name: { _field: "rh_object_name" },
    },
    information: {
      _via: "5586",
      _array: true,
      content: { _field: "rh_object_name" },
    },
  };

  // Seed drafts, in order. The fact UIDs are assigned when they are stored.
  const seedDrafts: Array<Partial<PushFactDraft> & { rel_type_name: string }> =
    [
      {
        lh_object_uid: rootUid,
        lh_object_name: rootName,
        rel_type_uid: "1225",
        rel_type_name: "is classified as a",
        rh_object_uid: "520116",
        rh_object_name: "Meeting",
        partial_definition: "Integration test classification",
        full_definition: "Integration test classification",
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: "910066",
        language: "English",
      },
      {
        lh_object_uid: rootUid,
        lh_object_name: rootName,
        rel_type_uid: "4872",
        rel_type_name: "occurs during",
        rh_object_uid: periodUid,
        rh_object_name: periodName,
        partial_definition: "Meeting occurs during period",
        full_definition: "Meeting occurs during period",
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: "910066",
        language: "English",
      },
      {
        lh_object_uid: periodUid,
        lh_object_name: periodName,
        rel_type_uid: "1384",
        rel_type_name: "start point",
        rh_object_uid: startPointUid,
        rh_object_name: startPointName,
        partial_definition: "Period has start point",
        full_definition: "Period has start point",
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: "910066",
        language: "English",
      },
      {
        lh_object_uid: startPointUid,
        lh_object_name: startPointName,
        rel_type_uid: "5025",
        rel_type_name: "has value",
        rh_object_uid: startScalarUid,
        rh_object_name: "1704067200000",
        uom_uid: "1847",
        uom_name: "milliseconds",
        partial_definition: "Point has scalar value",
        full_definition: "Point has scalar value",
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: "910066",
        language: "English",
      },
      {
        lh_object_uid: periodUid,
        lh_object_name: periodName,
        rel_type_uid: "1281",
        rel_type_name: "end point",
        rh_object_uid: endPointUid,
        rh_object_name: endPointName,
        partial_definition: "Period has end point",
        full_definition: "Period has end point",
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: "910066",
        language: "English",
      },
      {
        lh_object_uid: endPointUid,
        lh_object_name: endPointName,
        rel_type_uid: "5025",
        rel_type_name: "has value",
        rh_object_uid: endScalarUid,
        rh_object_name: "1704153600000",
        uom_uid: "1847",
        uom_name: "milliseconds",
        partial_definition: "Point has scalar value",
        full_definition: "Point has scalar value",
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: "910066",
        language: "English",
      },
      {
        lh_object_uid: rootUid,
        lh_object_name: rootName,
        rel_type_uid: "5644",
        rel_type_name: "involves",
        rh_object_uid: participantAlphaUid,
        rh_object_name: `${rootName} Participant Alpha`,
        partial_definition: "Meeting involves participant",
        full_definition: "Meeting involves participant",
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: "910066",
        language: "English",
      },
      {
        lh_object_uid: rootUid,
        lh_object_name: rootName,
        rel_type_uid: "5644",
        rel_type_name: "involves",
        rh_object_uid: participantBetaUid,
        rh_object_name: `${rootName} Participant Beta`,
        partial_definition: "Meeting involves participant",
        full_definition: "Meeting involves participant",
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: "910066",
        language: "English",
      },
      {
        lh_object_uid: rootUid,
        lh_object_name: rootName,
        rel_type_uid: "5586",
        rel_type_name: "has information",
        rh_object_uid: informationUid,
        rh_object_name: `Agenda ${testSuffix}`,
        partial_definition: "Meeting has information",
        full_definition: "Meeting has information",
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: "910066",
        language: "English",
      },
    ];

  const sortByFactUid = (a: ComparableFact, b: ComparableFact) =>
    compareUids(a.fact_uid, b.fact_uid);

  // The stored seed rows, in draft order (seedFacts[i] stores seedDrafts[i]).
  let seedFacts: PushFactDraft[] = [];
  const seedFactUid = (index: number) => seedFacts[index].fact_uid;

  const getExpectedComparableFacts = () =>
    seedFacts.map(toComparableFact).sort(sortByFactUid);

  const relationNameFallback = new Map<Uid, string>([
    ["1225", "is classified as a"],
    ["4872", "occurs during"],
    ["1384", "start point"],
    ["1281", "end point"],
    ["5025", "has value"],
    ["5644", "involves"],
    ["5586", "has information"],
  ]);

  /**
   * Store drafts through FactService; returns the stored rows in order. The
   * service assigns the fact UIDs (a draft's own fact_uid is ignored).
   */
  const insertFactRows = (
    drafts: Array<Partial<PushFactDraft> & { rel_type_name?: string }>,
  ) =>
    insertFacts(
      factService,
      drafts.map((draft: any) => ({
        ...draft,
        rel_type_name:
          draft.rel_type_name ??
          (draft.rel_type_uid
            ? relationNameFallback.get(draft.rel_type_uid) ?? null
            : null),
      })),
    );

  beforeAll(async () => {
    testingModule = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true })],
      providers: [GraphServicePg, UIDService, PushService],
    }).compile();

    graphService = testingModule.get(GraphServicePg);
    uidService = testingModule.get(UIDService);
    pushService = testingModule.get(PushService);

    try {
      await graphService.execQuery("SELECT 1 AS health_check");
    } catch (error) {
      environmentReady = false;
      console.warn(
        "Skipping Pull/Push roundtrip integration test: PostgreSQL unavailable.",
        error.message,
      );
      return;
    }

    await uidService.onModuleInit();

    // PullService and FactService are built by hand (not in the testing
    // module) so PushService keeps its optional dependencies unresolved.
    redis = e2eRedis({ lazyConnect: true });
    await redis.connect();
    const linearizationService = new LinearizationService(
      graphService,
      null as any,
    );
    const cacheService = new CacheService(redis, linearizationService);
    const gellishBaseService = new GellishBaseService(
      graphService,
      cacheService,
    );
    (linearizationService as any).gellishBaseService = gellishBaseService;
    pullService = new PullService(
      graphService,
      cacheService,
      gellishBaseService,
    );
    factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      { deleteEntity: jest.fn() } as any,
      uidService,
      { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
      { executeQuery: jest.fn() } as any,
    );

    seedFacts = await insertFactRows(seedDrafts);
  });

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    if (redis) {
      try {
        redis.disconnect();
      } catch {
        /* ignore */
      }
    }

    if (testingModule) {
      await testingModule.close();
    }
  });

  it("roundtrips facts via pull and push scaffolding", async () => {
    if (!environmentReady) {
      return;
    }

    const pullResult = await pullService.pull(rootUid, pullSpec, [
      collectionUid,
    ]);

    expect(pullResult._uid).toBe(rootUid);
    expect((pullResult.name as PullScalar).value).toBe(rootName);

    const period = pullResult.period as PullEntity;
    expect(period._uid).toBe(periodUid);
    expect((period.name as PullScalar).value).toBe(periodName);

    const startPoint = period.start_point as PullEntity;
    expect(startPoint._uid).toBe(startPointUid);
    expect((startPoint.value as PullScalar).value).toBe("1704067200000");
    expect((startPoint.value as PullScalar)._factUid).toBe(seedFactUid(3));

    const endPoint = period.end_point as PullEntity;
    expect(endPoint._uid).toBe(endPointUid);
    expect((endPoint.value as PullScalar).value).toBe("1704153600000");
    expect((endPoint.value as PullScalar)._factUid).toBe(seedFactUid(5));

    const participants = pullResult.participants as PullEntity[];
    expect(Array.isArray(participants)).toBe(true);
    expect(participants).toHaveLength(2);

    const { object: roundTrippedObject, facts: roundTrippedFacts } =
      await pushService.scaffold(pullSpec, pullResult, [collectionUid]);

    expect(roundTrippedObject).toEqual(pullResult);

    const normalizedActual = roundTrippedFacts
      .map(toComparableFact)
      .sort(sortByFactUid);

    expect(normalizedActual).toEqual(getExpectedComparableFacts());
  });

  it("scaffolds placeholders for new participants while preserving existing facts", async () => {
    if (!environmentReady) {
      return;
    }

    const pullResult = await pullService.pull(rootUid, pullSpec, [
      collectionUid,
    ]);
    const originalParticipants = pullResult.participants as PullEntity[];

    const edited = JSON.parse(JSON.stringify(pullResult)) as PullResult;
    const editedParticipants = edited.participants as PullEntity[];

    const newParticipantFactUid = "7";
    const newParticipantUid = "5";
    const newParticipantName = `${rootName} Participant Gamma`;

    editedParticipants.push({
      _uid: newParticipantUid,
      _factUid: newParticipantFactUid,
      name: {
        _factUid: newParticipantFactUid,
        value: newParticipantName,
      },
    });

    const { object: scaffolded, facts } = await pushService.scaffold(
      pullSpec,
      edited,
      [collectionUid],
    );

    const scaffoldedParticipants = scaffolded.participants as PullEntity[];
    expect(scaffoldedParticipants).toHaveLength(
      originalParticipants.length + 1,
    );
    const addedParticipant = scaffoldedParticipants.find(
      (entry) => entry._uid === newParticipantUid,
    ) as PullEntity;
    expect(addedParticipant).toBeDefined();
    expect(addedParticipant._factUid).toBe(newParticipantFactUid);
    expect((addedParticipant.name as PullScalar).value).toBe(
      newParticipantName,
    );
    expect((addedParticipant.name as PullScalar)._factUid).toBe(
      newParticipantFactUid,
    );

    const existingFactsComparable = facts
      .filter((fact) => Number(fact.fact_uid) >= 100)
      .map(toComparableFact)
      .sort(sortByFactUid);
    expect(existingFactsComparable).toEqual(getExpectedComparableFacts());

    const newFacts = facts.filter((fact) => Number(fact.fact_uid) < 100);
    // Expect 2 facts: relationship + classification (participant is classified as person)
    expect(newFacts).toHaveLength(2);
    const relationFact = newFacts.find((f) => f.rel_type_uid === "5644");
    expect(relationFact).toBeDefined();
    expect(relationFact!.fact_uid).toBe(newParticipantFactUid);
    expect(relationFact!.rel_type_uid).toBe("5644");
    expect(relationFact!.lh_object_uid).toBe(rootUid);
    expect(relationFact!.rh_object_uid).toBe(newParticipantUid);
    expect(relationFact!.rh_object_name).toBe(newParticipantName);
  });

  it("persists a new meeting via push scaffolding and retrieves it via pull", async () => {
    if (!environmentReady) {
      return;
    }

    const newMeetingName = `PushFlow Meeting ${testSuffix}`;
    const newPeriodName = `PushFlow Period ${testSuffix}`;
    const newStartName = `PushFlow Start ${testSuffix}`;
    const newEndName = `PushFlow End ${testSuffix}`;
    const newParticipantName = `PushFlow Participant ${testSuffix}`;
    const newInfo = `PushFlow Info ${testSuffix}`;

    const newPayload: PullResult = {
      _uid: "1",
      _factUid: "1",
      name: { _factUid: "1", value: newMeetingName },
      period: {
        _uid: "2",
        _factUid: "2",
        name: { _factUid: "2", value: newPeriodName },
        start_point: {
          _uid: "3",
          _factUid: "3",
          name: { _factUid: "3", value: newStartName },
          value: { _factUid: "4", value: "1710000000000" },
          precision: { _factUid: "4", value: "milliseconds" },
        },
        end_point: {
          _uid: "4",
          _factUid: "5",
          name: { _factUid: "5", value: newEndName },
          value: { _factUid: "6", value: "1710003600000" },
          precision: { _factUid: "6", value: "milliseconds" },
        },
      },
      participants: [
        {
          _uid: "5",
          _factUid: "7",
          name: { _factUid: "7", value: newParticipantName },
        },
      ],
      information: [
        {
          _uid: "6",
          _factUid: "8",
          content: { _factUid: "8", value: newInfo },
        },
      ],
    };

    const scaffoldResult = await pushService.scaffold(pullSpec, newPayload, [
      collectionUid,
    ]);
    const originalDrafts = scaffoldResult.facts.map(deepCloneDraft);
    const draftsWithRealUids = await pushService.prepareDraftsForPersist(
      scaffoldResult.facts.map(deepCloneDraft),
    );

    const preparedDrafts = draftsWithRealUids.map(({ isNew, ...rest }) => rest);
    const placeholderMapping = derivePlaceholderMapping(
      originalDrafts,
      preparedDrafts,
    );

    const persistedRootUid = placeholderMapping.get(newPayload._uid!);
    expect(isStoredUid(persistedRootUid)).toBe(true);

    // FactService assigns its own fact UIDs; the entity UIDs are kept.
    await insertFactRows(preparedDrafts);

    const persisted = await pullService.pull(persistedRootUid!, pullSpec, [
      collectionUid,
    ]);

    expect((persisted.name as PullScalar).value).toBe(newMeetingName);

    const persistedPeriod = persisted.period as PullEntity;
    expect((persistedPeriod.name as PullScalar).value).toBe(newPeriodName);

    const persistedEnd = persistedPeriod.end_point as PullEntity;
    expect((persistedEnd.name as PullScalar).value).toBe(newEndName);
    expect((persistedEnd.value as PullScalar).value).toBe("1710003600000");

    const persistedParticipants = persisted.participants as PullEntity[];
    expect(persistedParticipants).toHaveLength(1);
    expect((persistedParticipants[0].name as PullScalar).value).toBe(
      newParticipantName,
    );

    const persistedInfo = persisted.information as PullEntity[];
    expect(persistedInfo).toHaveLength(1);
    expect((persistedInfo[0].content as PullScalar).value).toBe(newInfo);
  });

  it("automatically detects UPDATE vs CREATE without _factUid in payload", async () => {
    if (!environmentReady) {
      return;
    }

    // Step 1: Pull existing data (includes _factUid metadata)
    const pullResult = await pullService.pull(rootUid, pullSpec, [
      collectionUid,
    ]);

    // Step 2: Deep clone and STRIP all _factUid to simulate client not preserving them
    const payloadWithoutFactUids = JSON.parse(JSON.stringify(pullResult));

    function stripFactUids(obj: any): void {
      if (!obj || typeof obj !== "object") return;
      delete obj._factUid;
      if (Array.isArray(obj)) {
        obj.forEach(stripFactUids);
      } else {
        Object.values(obj).forEach(stripFactUids);
      }
    }

    stripFactUids(payloadWithoutFactUids);

    // Step 3: Scaffold should AUTO-DETECT existing facts by triplet (no _factUid needed)
    const { facts } = await pushService.scaffold(
      pullSpec,
      payloadWithoutFactUids,
      [collectionUid],
    );

    // Step 4: Verify scaffold found existing fact_uids (not placeholders)
    const periodRelationFact = facts.find(
      (f) =>
        f.lh_object_uid === rootUid &&
        f.rel_type_uid === "4872" &&
        f.rh_object_uid === periodUid,
    );
    expect(periodRelationFact).toBeDefined();
    expect(periodRelationFact!.fact_uid).toBe(seedFactUid(1)); // Should match existing fact

    const startPointRelationFact = facts.find(
      (f) =>
        f.lh_object_uid === periodUid &&
        f.rel_type_uid === "1384" &&
        f.rh_object_uid === startPointUid,
    );
    expect(startPointRelationFact).toBeDefined();
    expect(startPointRelationFact!.fact_uid).toBe(seedFactUid(2)); // Should match existing fact

    const startValueRelationFact = facts.find(
      (f) => f.lh_object_uid === startPointUid && f.rel_type_uid === "5025",
    );
    expect(startValueRelationFact).toBeDefined();
    expect(startValueRelationFact!.fact_uid).toBe(seedFactUid(3)); // Should match existing fact

    const participantAlphaFact = facts.find(
      (f) =>
        f.lh_object_uid === rootUid &&
        f.rel_type_uid === "5644" &&
        f.rh_object_uid === participantAlphaUid,
    );
    expect(participantAlphaFact).toBeDefined();
    expect(participantAlphaFact!.fact_uid).toBe(seedFactUid(6)); // Should match existing fact

    const participantBetaFact = facts.find(
      (f) =>
        f.lh_object_uid === rootUid &&
        f.rel_type_uid === "5644" &&
        f.rh_object_uid === participantBetaUid,
    );
    expect(participantBetaFact).toBeDefined();
    expect(participantBetaFact!.fact_uid).toBe(seedFactUid(7)); // Should match existing fact

    const informationFact = facts.find(
      (f) =>
        f.lh_object_uid === rootUid &&
        f.rel_type_uid === "5586" &&
        f.rh_object_uid === informationUid,
    );
    expect(informationFact).toBeDefined();
    expect(informationFact!.fact_uid).toBe(seedFactUid(8)); // Should match existing fact

    // Step 5: Verify NO placeholder fact_uids were created
    // With field-based lookup implemented for all fact types (including root classification),
    // scaffold should find all existing facts and create zero placeholders
    const placeholderFacts = facts.filter((f) => isTempUid(f.fact_uid));
    expect(placeholderFacts.length).toBe(0); // Zero placeholders - all facts found via lookup
  });
});

interface ComparableFact {
  fact_uid: Uid;
  lh_object_uid: Uid | null;
  lh_object_name: string | null;
  rel_type_uid: Uid | null;
  rh_object_uid: Uid | null;
  rh_object_name: string | null;
  uom_name: string | null;
  uom_uid: Uid | null;
  rel_type_name: string | null;
  rh_role_uid: Uid | null;
  rh_role_name: string | null;
  collection_uid: Uid | null;
  collection_name: string | null;
  language_uid: Uid | null;
  language: string | null;
  partial_definition: string | null;
  full_definition: string | null;
}

function toComparableFact(fact: PushFactDraft): ComparableFact {
  const uidOrNull = (value: Uid | null | undefined): Uid | null =>
    value ?? null;

  return {
    fact_uid: fact.fact_uid,
    lh_object_uid: uidOrNull(fact.lh_object_uid),
    lh_object_name: fact.lh_object_name ?? null,
    rel_type_uid: uidOrNull(fact.rel_type_uid),
    rh_object_uid: uidOrNull(fact.rh_object_uid),
    rh_object_name: fact.rh_object_name ?? null,
    uom_name: (fact as any).uom_name ?? null,
    uom_uid: uidOrNull((fact as any).uom_uid),
    rel_type_name: fact.rel_type_name ?? null,
    rh_role_uid: uidOrNull((fact as any).rh_role_uid),
    rh_role_name: (fact as any).rh_role_name ?? null,
    collection_uid: uidOrNull((fact as any).collection_uid),
    collection_name: (fact as any).collection_name ?? null,
    language_uid: uidOrNull((fact as any).language_uid),
    language: (fact as any).language ?? null,
    partial_definition: (fact as any).partial_definition ?? null,
    full_definition: (fact as any).full_definition ?? null,
  };
}

function deepCloneDraft(draft: PushFactDraft): PushFactDraft {
  return JSON.parse(JSON.stringify(draft));
}

function derivePlaceholderMapping(
  originals: PushFactDraft[],
  resolved: PushFactDraft[],
): Map<Uid, Uid> {
  const mapping = new Map<Uid, Uid>();
  const trackedKeys: Array<keyof PushFactDraft> = [
    "fact_uid",
    "lh_object_uid",
    "rh_object_uid",
  ];

  originals.forEach((original, index) => {
    const updated = resolved[index];

    trackedKeys.forEach((key) => {
      const originalValue = original[key] as Uid | undefined;
      const updatedValue = updated[key] as Uid | undefined;

      if (
        isTempUid(originalValue) &&
        isUid(updatedValue) &&
        updatedValue !== originalValue
      ) {
        mapping.set(originalValue, updatedValue);
      }
    });
  });

  return mapping;
}
