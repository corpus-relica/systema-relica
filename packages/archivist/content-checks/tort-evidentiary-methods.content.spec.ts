import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { MethodRegistry } from "../src/method-runtime/method-registry";
import { MethodRuntimeService } from "../src/method-runtime/method-runtime.service";
import { MethodInterpreterService } from "../src/method-runtime/dsl/method-interpreter.service";
import { QueryService } from "../src/query/query.service";
import { GellishToSQLConverter } from "../src/query/GellishToSQLConverter";
import { QueryResultProcessor } from "../src/query/query-result-processor.service";
import { GraphServicePg } from "../src/graph/graph.service.pg";
import { FactService } from "../src/fact/fact.service";
import { CacheService } from "../src/cache/cache.service";
import { GellishBaseService } from "../src/gellish-base/gellish-base.service";
import { LinearizationService } from "../src/linearization/linearization.service";
import { UIDService } from "../src/uid/uid.service";
import { EntityService } from "../src/entity/entity.service";
import { TypeDetectorService } from "../src/method-runtime/resolution/type-detector";
import { ResolvedResult } from "../src/method-runtime/resolution/resolution.types";
import { e2ePool, e2eRedis, mintIndividual } from "../test/e2e/harness";
import { withRealValidation } from "../test/e2e/method-services";

/**
 * Tort / evidentiary methods — inclusion, evidence, assertion composites (#979)
 *
 * Since #1186 every piece of information here (report, finding, claim,
 * element) is a value of its information kind (`x > 1726 > finding`, #1121),
 * and the methods run on it as on an individual of that kind.
 *
 * The motor-vehicle tort model (ADRs 0001–0005 in the vault) leans on:
 *   - 5630 "includes as information", whole first (record → its findings;
 *     claim → its elements): a part, never a version (versions are 1393,
 *     #1156, #1186).
 *   - the #979-minted evidentiary family: "is evidence bearing on" ⊂ 5516
 *     with `supports` / `contradicts` subtypes (evidence-first orientation:
 *     evidence > rel > proposition, role-1 evidence / role-2 evidenced).
 *   - the assertion shape, as `say` records a line (#1186, Formal English
 *     §2.4): act --4786 output--> the words (an assertion expression, 970025)
 *     --4996 presents--> the claim; performer via 4761.
 *
 * Methods checked here:
 *
 * On 970002 information, instance-dispatched (2069):
 *   include(includedUid)            — self 5630-includes a piece of information (dup-guarded)
 *   getIncluded()                   — what self 5630-includes
 *   getIncluders()                  — what 5630-includes self
 *   supportProposition(propositionUid)    — self `supports` the proposition (dup-guarded)
 *   contradictProposition(propositionUid) — self `contradicts` the proposition (dup-guarded)
 *   getEvidenceBearingOn()          — evidence bearing on self (family cone: both directions)
 *   getSupportingEvidence()         — supporting evidence only
 *   getContradictingEvidence()      — contradicting evidence only
 *   assertFinding(findingKindUid, findingName, aboutUid?, text?) — composite: a new
 *     finding (a value), included in self (the record), optional 1273 aboutness
 *   instantiateElement(elementKindUid, elementName, text?)       — composite: a new
 *     element (a value of the element kind), included in self (the claim)
 *
 * On 970002 information, static-dispatched (1727) — invoked on a claim KIND:
 *   getDeclaredElements()           — the kind's 1912-declared element kinds (exact-match:
 *     1912's cone contains 5630, and declaration reads must not sweep subtypes)
 *
 * On 990157 social entity (a person or an organization), instance-dispatched
 * (2069) — invoked on the asserter or the driver (#1271; physical object before):
 *   assertClaim(actKindUid, claimKindUid, claimName, aboutUid?, text?) — composite: the
 *     assertion act (performer = self via 4761), its words ("<claim> - words",
 *     970025: act > 4786 > words), the claim (a value) the words present
 *     (words > 4996 > claim), optional 1273 aboutness
 *   drives / removeDrivership / getDrivenVehicles — the standing drivership
 *     association (party-first, ⊂ 5542 usage), dup-guarded write + exact-match removal
 *   drove(vehicleUid, beginMs?, endMs?) — composite: a 194168 driving episode with
 *     performer self, participant vehicle, optional 4872 period
 *
 * On 670122 vehicle, instance-dispatched (2069) — invoked on the vehicle (#1271):
 *   getDriver — who drives it (reverse drivership). Relica's car ⊂ motor vehicle ⊂
 *     vehicle (migration 017; motor vehicle was under artefact).
 *
 * The evidentiary relation UIDs are seed/mint-allocated (#979 taxonomy run) and
 * resolved from the graph by name+parent at setup; the check fails if any is
 * missing.
 *
 * Content check (#1056): checks these methods as stored on dev, on a
 * throwaway clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing. A
 * failure is a finding about dev content.
 */

const INFORMATION_UID = 970002; // mount for the information-side methods
const PHYSICAL_OBJECT_UID = 730044; // where these methods were mounted before #1271
const SOCIAL_ENTITY_UID = 990157; // mount for assertClaim, drives, drove, … (#1271)
const VEHICLE_UID = 670122; // mount for getDriver (#1271); motor vehicle's supertype
const ORGANIZATION_UID = 990008;
const RELATION_BETWEEN_INDIVIDUALS_UID = 5516; // evidentiary family parent
const USAGE_REL_UID = 5542; // usage of a physical object by a party — drivership's parent
const DRIVING_KIND_UID = 194168; // library: driving ⊂ 193831 control
const PARTICIPANT_REL = 5644; // involvement as participant
const INCLUDES_REL = 5630; // includes as information, whole first (#1186)
const QUALIFICATION_OF_REL = 1726; // a piece of information is a value of its kind
const PRESENTATION_REL = 4996; // words > 4996 > claim
const WORDS_KIND_UID = 970025; // assertion (expression): what an assertion act outputs
const ABOUTNESS_REL = 1273;
const PERFORMER_REL = 4761; // involvement as performer
const OUTPUT_REL = 4786; // involvement as output (act > 4786 > produced information)
const CLASSIFICATION_REL = 1225;
const ASSERTION_ACT_UID = 194179; // assertion (declaration, an occurrence)
const PERSON_UID = 990010;

// The #979 model facts (and the minted evidentiary family) live in this collection.
const TORT_COLLECTION_UID = 1000000000;

interface EvidentiaryUids {
  bearsOn: number;
  supports: number;
  contradicts: number;
  findingKind: number;
  negligenceClaimKind: number;
  breachKind: number;
  drivership: number;
}

/** Methods that must exist on dev, on the mount each is wired to. */
const REQUIRED_METHODS: Array<{ kindUid: number; name: string }> = [
  { kindUid: INFORMATION_UID, name: "recordInformation" }, // static (1727)
  { kindUid: INFORMATION_UID, name: "include" },
  { kindUid: INFORMATION_UID, name: "getIncluded" },
  { kindUid: INFORMATION_UID, name: "getIncluders" },
  { kindUid: INFORMATION_UID, name: "supportProposition" },
  { kindUid: INFORMATION_UID, name: "contradictProposition" },
  { kindUid: INFORMATION_UID, name: "getEvidenceBearingOn" },
  { kindUid: INFORMATION_UID, name: "getSupportingEvidence" },
  { kindUid: INFORMATION_UID, name: "getContradictingEvidence" },
  { kindUid: INFORMATION_UID, name: "assertFinding" },
  { kindUid: INFORMATION_UID, name: "instantiateElement" },
  { kindUid: INFORMATION_UID, name: "getDeclaredElements" }, // static (1727)
  { kindUid: SOCIAL_ENTITY_UID, name: "assertClaim" },
  { kindUid: SOCIAL_ENTITY_UID, name: "drives" },
  { kindUid: SOCIAL_ENTITY_UID, name: "removeDrivership" },
  { kindUid: SOCIAL_ENTITY_UID, name: "getDrivenVehicles" },
  { kindUid: VEHICLE_UID, name: "getDriver" },
  { kindUid: SOCIAL_ENTITY_UID, name: "drove" },
];

describe("Tort evidentiary methods — content check (#979)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let gellishBaseService: GellishBaseService;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;

  let collectionUid: number;
  let uids: EvidentiaryUids;

  // Fixture individuals (shared across ordered tests)
  let reportUid: number; // a police report (a value, via recordInformation)
  let collisionUid: number; // a motor vehicle collision individual
  let personUid: number; // the asserter (and test driver)
  let vehicleUid: number; // a car individual (drivership tests)
  let finding1Uid: number; // via assertFinding (with about)
  let finding2Uid: number; // via assertFinding (without about)
  let finding3Uid: number; // created directly, included via include()
  let claimUid: number; // via assertClaim
  let elementUid: number; // via instantiateElement

  const suffix = `tort979_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return res.rows;
  };

  const resolveKind = async (
    name: string,
    parentUid: number,
  ): Promise<number | null> => {
    const rows = await queryFacts(
      "rel_type_uid = '1146' AND lh_object_name = $1 AND rh_object_uid = $2",
      [name, parentUid],
    );
    return rows.length ? Number(rows[0].lh_object_uid) : null;
  };

  const createIndividual = async (
    kindUid: number,
    kindName: string,
    name: string,
  ): Promise<number> => {
    const { uid } = await mintIndividual(factService, {
      name,
      kindUid,
      kindName,
      collectionUid,
    });
    return uid;
  };

  const invokeOn = async (
    entityUid: number,
    methodName: string,
    params: Record<string, unknown> = {},
  ): Promise<any> => {
    const result: ResolvedResult = await runtime.invoke(
      entityUid,
      methodName,
      params,
      [collectionUid],
      collectionUid,
    );
    return unwrap(result);
  };

  /** Warm the lineage cache for a kind whose lineage may be cold (#784). */
  const warmLineage = async (kindUid: number): Promise<boolean> => {
    const lineage = await cacheService.lineageOf(kindUid);
    return lineage.length > 0;
  };

  beforeAll(async () => {
    pgPool = e2ePool();

    redis = e2eRedis({ lazyConnect: true });

    await pgPool.query("SELECT 1");

    await redis.connect();
    await redis.ping();

    // The #979 taxonomy (and its evidentiary family) lives in this collection —
    // GEL reads inside the methods are scoped to it (#943: pass the data's OWN
    // collection, not an arbitrary pick).
    const collRows = await pgPool.query(
      `SELECT 1 FROM facts WHERE collection_uid = $1 LIMIT 1`,
      [TORT_COLLECTION_UID],
    );
    if (collRows.rows.length === 0) {
      throw new Error(
        `Content check: tort collection ${TORT_COLLECTION_UID} not found in the dev snapshot`,
      );
    }
    collectionUid = TORT_COLLECTION_UID;

    const configService = new ConfigService();
    graphService = new GraphServicePg(configService);
    await graphService.execQuery("SELECT 1");

    const linearizationService = new LinearizationService(
      graphService,
      null as any,
    );
    cacheService = new CacheService(redis, linearizationService);
    gellishBaseService = new GellishBaseService(graphService, cacheService);
    (linearizationService as any).gellishBaseService = gellishBaseService;

    uidService = new UIDService(graphService);
    await uidService.onModuleInit();

    factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      { deleteEntity: jest.fn() } as any,
      uidService,
      null as any, // validationService: the real one, below
      { executeQuery: jest.fn() } as any,
    );
    withRealValidation(factService);

    const entityService = new EntityService(
      graphService,
      cacheService,
      gellishBaseService,
    );
    const typeDetector = new TypeDetectorService(graphService, cacheService);
    const converter = new GellishToSQLConverter({} as any);
    const processor = new QueryResultProcessor();
    const queryService = new QueryService(
      graphService,
      gellishBaseService,
      converter,
      processor,
    );
    const interpreter = new MethodInterpreterService(queryService);
    registry = new MethodRegistry(graphService);

    const defKindUid = await registry.resolveMethodDefKindUid();
    if (!defKindUid) {
      throw new Error(
        "Content check: Relica method definition kind not found in the dev snapshot",
      );
    }

    const passthroughResolution = {
      resolve: async (raw: any): Promise<ResolvedResult> => ({
        type: "passthrough",
        raw,
      }),
    };

    runtime = new MethodRuntimeService(
      registry,
      interpreter,
      factService,
      gellishBaseService,
      cacheService,
      entityService as any,
      graphService,
      passthroughResolution as any,
      typeDetector,
    );

    for (const { kindUid, name } of REQUIRED_METHODS) {
      if (!(await registry.lookup(kindUid, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${kindUid} in the dev snapshot`,
        );
      }
    }

    // ----------------------------------------------------------------
    // Resolve the #979-minted vocabulary from the graph (name + parent).
    // ----------------------------------------------------------------
    const bearsOn = await resolveKind(
      "is evidence bearing on",
      RELATION_BETWEEN_INDIVIDUALS_UID,
    );
    if (!bearsOn) {
      throw new Error(
        "Content check: evidentiary family (is evidence bearing on ⊂ 5516) not found in the dev snapshot",
      );
    }
    const supports = await resolveKind("supports", bearsOn);
    const contradicts = await resolveKind("contradicts", bearsOn);
    const proposition = 970028;
    const findingKind = await resolveKind("finding", proposition);
    const legalClaim = await resolveKind("legal claim", proposition);
    const negligenceClaimKind = legalClaim
      ? await resolveKind("negligence claim", legalClaim)
      : null;
    const legalElement = await resolveKind("legal element", proposition);
    const breachKind = legalElement
      ? await resolveKind("breach of duty", legalElement)
      : null;
    const policeReportKind = await resolveKind("police report", 490220);
    const collisionKind = await resolveKind("motor vehicle collision", 190225);
    const drivership = await resolveKind("drivership", USAGE_REL_UID);
    const motorVehicleKind = await resolveKind("motor vehicle", VEHICLE_UID);
    const carKind = motorVehicleKind
      ? await resolveKind("car", motorVehicleKind)
      : null;
    if (
      !supports ||
      !contradicts ||
      !findingKind ||
      !negligenceClaimKind ||
      !breachKind ||
      !policeReportKind ||
      !collisionKind ||
      !drivership ||
      !carKind
    ) {
      throw new Error(
        "Content check: #979 taxonomy incomplete in the dev snapshot",
      );
    }
    uids = {
      bearsOn,
      supports,
      contradicts,
      findingKind,
      negligenceClaimKind,
      breachKind,
      drivership,
    };

    // ----------------------------------------------------------------
    // Warm lineage caches — dispatch walks the supertype chain (#784).
    // ----------------------------------------------------------------
    for (const kindUid of [
      INFORMATION_UID,
      PHYSICAL_OBJECT_UID,
      SOCIAL_ENTITY_UID,
      VEHICLE_UID,
      PERSON_UID,
      ORGANIZATION_UID,
      ASSERTION_ACT_UID,
      findingKind,
      negligenceClaimKind,
      breachKind,
      policeReportKind,
      collisionKind,
      carKind,
      DRIVING_KIND_UID,
    ]) {
      if (!(await warmLineage(kindUid))) {
        throw new Error(
          `Content check: lineage cache empty for kind ${kindUid}`,
        );
      }
    }

    // ----------------------------------------------------------------
    // Fixture individuals.
    // ----------------------------------------------------------------
    reportUid = Number(
      (
        await invokeOn(policeReportKind, "recordInformation", {
          name: uniqueName("TestReport"),
        })
      ).returnMap?.information,
    );
    if (!(reportUid > 0)) {
      throw new Error("Content check: recordInformation made no police report");
    }
    collisionUid = await createIndividual(
      collisionKind,
      "motor vehicle collision",
      uniqueName("TestCollision"),
    );
    personUid = await createIndividual(
      PERSON_UID,
      "person",
      uniqueName("TestAsserter"),
    );
    vehicleUid = await createIndividual(carKind, "car", uniqueName("TestCar"));
  }, 60000);

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    if (graphService) {
      try {
        await (graphService as any)?.pgPool?.end?.();
      } catch {
        /* ignore */
      }
    }
    if (redis) {
      try {
        redis.disconnect();
      } catch {
        /* ignore */
      }
    }
    if (pgPool) {
      try {
        await pgPool.end();
      } catch {
        /* ignore */
      }
    }
  }, 30000);

  // =====================================================================
  // assertFinding — composite: mint + include + optional aboutness
  // =====================================================================

  it("assertFinding mints a finding, includes it under the report, and records aboutness", async () => {
    const raw = await invokeOn(reportUid, "assertFinding", {
      findingKindUid: uids.findingKind,
      findingName: uniqueName("finding_yield"),
      aboutUid: collisionUid,
    });

    finding1Uid = Number(raw.returnMap?.finding);
    expect(finding1Uid).toBeGreaterThan(0);

    // finding is the first return key (non-destructured capture contract)
    expect(Object.keys(raw.returnMap)[0]).toBe("finding");

    // a value of finding, not an individual
    const classRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid IN ($2, $3)",
      [finding1Uid, CLASSIFICATION_REL, QUALIFICATION_OF_REL],
    );
    expect(classRows.length).toBe(1);
    expect(Number(classRows[0].rel_type_uid)).toBe(QUALIFICATION_OF_REL);
    expect(Number(classRows[0].rh_object_uid)).toBe(uids.findingKind);

    // report > 5630 > finding, fact UID returned
    const inclusionRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [reportUid, INCLUDES_REL, finding1Uid],
    );
    expect(inclusionRows.length).toBe(1);
    expect(Number(raw.returnMap.inclusion)).toBe(
      Number(inclusionRows[0].fact_uid),
    );

    // collision > 1273 > finding (subject-first)
    const aboutRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [collisionUid, ABOUTNESS_REL, finding1Uid],
    );
    expect(aboutRows.length).toBe(1);
  }, 30000);

  it("assertFinding without aboutUid writes no 1273 fact", async () => {
    const raw = await invokeOn(reportUid, "assertFinding", {
      findingKindUid: uids.findingKind,
      findingName: uniqueName("finding_speed"),
    });

    finding2Uid = Number(raw.returnMap?.finding);
    expect(finding2Uid).toBeGreaterThan(0);
    expect(raw.returnMap.aboutness).toBeUndefined();

    const aboutRows = await queryFacts(
      "rel_type_uid = $2 AND (lh_object_uid = $1 OR rh_object_uid = $1)",
      [finding2Uid, ABOUTNESS_REL],
    );
    expect(aboutRows.length).toBe(0);
  }, 30000);

  // =====================================================================
  // include — dup-guarded atomic
  // =====================================================================

  it("include writes the 5630 fact once and dup-guards the repeat call", async () => {
    finding3Uid = Number(
      (
        await invokeOn(uids.findingKind, "recordInformation", {
          name: uniqueName("finding_manual"),
        })
      ).returnMap?.information,
    );

    const first = await invokeOn(reportUid, "include", {
      includedUid: finding3Uid,
    });
    expect(Number(first.returnMap?.inclusion)).toBeGreaterThan(0);

    const repeat = await invokeOn(reportUid, "include", {
      includedUid: finding3Uid,
    });
    expect(repeat.returnMap?.inclusion).toBeUndefined();

    const inclusionRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [reportUid, INCLUDES_REL, finding3Uid],
    );
    expect(inclusionRows.length).toBe(1);
  }, 30000);

  // =====================================================================
  // Inclusion readers
  // =====================================================================

  it("getIncluded returns all three findings; getIncluders inverts", async () => {
    const inc = await invokeOn(reportUid, "getIncluded");
    const included = inc.returnMap?.included;
    expect(Array.isArray(included)).toBe(true);
    expect(included.map(Number)).toEqual(
      expect.arrayContaining([finding1Uid, finding2Uid, finding3Uid]),
    );
    expect(included.length).toBe(3);

    const rev = await invokeOn(finding1Uid, "getIncluders");
    const includers = rev.returnMap?.includers;
    expect(Array.isArray(includers)).toBe(true);
    expect(includers.map(Number)).toEqual([reportUid]);
  }, 30000);

  // =====================================================================
  // assertClaim — composite on the asserter (ADR-0003 assertion shape)
  // =====================================================================

  it("assertClaim records the act, the words it outputs, and the claim they present (#1186)", async () => {
    const raw = await invokeOn(personUid, "assertClaim", {
      actKindUid: ASSERTION_ACT_UID,
      claimKindUid: uids.negligenceClaimKind,
      claimName: uniqueName("ClaimA"),
      aboutUid: collisionUid,
    });

    claimUid = Number(raw.returnMap?.claim);
    const actUid = Number(raw.returnMap?.act);
    expect(claimUid).toBeGreaterThan(0);
    expect(actUid).toBeGreaterThan(0);

    // claim is the first return key (non-destructured capture contract)
    expect(Object.keys(raw.returnMap)[0]).toBe("claim");

    const wordsUid = Number(raw.returnMap?.words);
    expect(wordsUid).toBeGreaterThan(0);

    // act classified as assertion; the words as an assertion expression,
    // named after the claim; the claim a value of negligence claim
    const actClass = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [actUid, CLASSIFICATION_REL],
    );
    expect(actClass.length).toBe(1);
    expect(Number(actClass[0].rh_object_uid)).toBe(ASSERTION_ACT_UID);

    const wordsClass = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [wordsUid, CLASSIFICATION_REL],
    );
    expect(wordsClass.length).toBe(1);
    expect(Number(wordsClass[0].rh_object_uid)).toBe(WORDS_KIND_UID);
    expect(wordsClass[0].lh_object_name).toBe(
      `${uniqueName("ClaimA")} - words`,
    );

    const claimClass = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid IN ($2, $3)",
      [claimUid, CLASSIFICATION_REL, QUALIFICATION_OF_REL],
    );
    expect(claimClass.length).toBe(1);
    expect(Number(claimClass[0].rel_type_uid)).toBe(QUALIFICATION_OF_REL);
    expect(Number(claimClass[0].rh_object_uid)).toBe(uids.negligenceClaimKind);

    // act > 4761 > person (performer), act > 4786 > words (production),
    // words > 4996 > claim (presentation); the act outputs no claim itself
    const performerRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [actUid, PERFORMER_REL, personUid],
    );
    expect(performerRows.length).toBe(1);

    const productionRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [actUid, OUTPUT_REL],
    );
    expect(productionRows.map((r) => Number(r.rh_object_uid))).toEqual([
      wordsUid,
    ]);
    expect(Number(raw.returnMap.production)).toBe(
      Number(productionRows[0].fact_uid),
    );

    const presentationRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [wordsUid, PRESENTATION_REL, claimUid],
    );
    expect(presentationRows.length).toBe(1);
    expect(Number(raw.returnMap.presentation)).toBe(
      Number(presentationRows[0].fact_uid),
    );

    // collision > 1273 > claim (subject-first)
    const aboutRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [collisionUid, ABOUTNESS_REL, claimUid],
    );
    expect(aboutRows.length).toBe(1);
  }, 30000);

  // =====================================================================
  // instantiateElement — composite on the claim
  // =====================================================================

  it("instantiateElement makes a breach element and includes it in the claim", async () => {
    const raw = await invokeOn(claimUid, "instantiateElement", {
      elementKindUid: uids.breachKind,
      elementName: uniqueName("ClaimA_breach"),
    });

    elementUid = Number(raw.returnMap?.element);
    expect(elementUid).toBeGreaterThan(0);

    const classRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid IN ($2, $3)",
      [elementUid, CLASSIFICATION_REL, QUALIFICATION_OF_REL],
    );
    expect(classRows.length).toBe(1);
    expect(Number(classRows[0].rel_type_uid)).toBe(QUALIFICATION_OF_REL);
    expect(Number(classRows[0].rh_object_uid)).toBe(uids.breachKind);

    const inclusionRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [claimUid, INCLUDES_REL, elementUid],
    );
    expect(inclusionRows.length).toBe(1);
  }, 30000);

  // =====================================================================
  // Evidentiary writers + readers
  // =====================================================================

  it("supportProposition writes evidence-first and dup-guards; contradictProposition mirrors", async () => {
    const sup = await invokeOn(finding1Uid, "supportProposition", {
      propositionUid: elementUid,
    });
    expect(Number(sup.returnMap?.support)).toBeGreaterThan(0);

    const supRepeat = await invokeOn(finding1Uid, "supportProposition", {
      propositionUid: elementUid,
    });
    expect(supRepeat.returnMap?.support).toBeUndefined();

    const supRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [finding1Uid, uids.supports, elementUid],
    );
    expect(supRows.length).toBe(1);

    const con = await invokeOn(finding2Uid, "contradictProposition", {
      propositionUid: elementUid,
    });
    expect(Number(con.returnMap?.contradiction)).toBeGreaterThan(0);

    const conRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [finding2Uid, uids.contradicts, elementUid],
    );
    expect(conRows.length).toBe(1);
  }, 30000);

  it("getEvidenceBearingOn cones both directions; direction readers separate them", async () => {
    const all = await invokeOn(elementUid, "getEvidenceBearingOn");
    const evidence = all.returnMap?.evidence;
    expect(Array.isArray(evidence)).toBe(true);
    expect(evidence.map(Number)).toEqual(
      expect.arrayContaining([finding1Uid, finding2Uid]),
    );
    expect(evidence.length).toBe(2);

    const sup = await invokeOn(elementUid, "getSupportingEvidence");
    expect(sup.returnMap?.supporting.map(Number)).toEqual([finding1Uid]);

    const con = await invokeOn(elementUid, "getContradictingEvidence");
    expect(con.returnMap?.contradicting.map(Number)).toEqual([finding2Uid]);
  }, 30000);

  // =====================================================================
  // getDeclaredElements — static, on the claim KIND, against live taxonomy
  // =====================================================================

  // =====================================================================
  // Drivership quartet — party-first operatorship (⊂ 5542 usage)
  // =====================================================================

  it("drives writes party-first, dup-guards, and both readers round-trip", async () => {
    const first = await invokeOn(personUid, "drives", { vehicleUid });
    expect(Number(first.returnMap?.drivership)).toBeGreaterThan(0);

    const repeat = await invokeOn(personUid, "drives", { vehicleUid });
    expect(repeat.returnMap?.drivership).toBeUndefined();

    const rows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [personUid, uids.drivership, vehicleUid],
    );
    expect(rows.length).toBe(1);

    const driven = await invokeOn(personUid, "getDrivenVehicles");
    expect(driven.returnMap?.vehicles.map(Number)).toEqual([vehicleUid]);

    const driver = await invokeOn(vehicleUid, "getDriver");
    expect(driver.returnMap?.driver.map(Number)).toEqual([personUid]);
  }, 30000);

  it("drove records a time-bounded driving episode: occurrence + performer + vehicle + closed period", async () => {
    const beginMs = Date.UTC(2031, 0, 15, 8, 0);
    const endMs = Date.UTC(2031, 0, 15, 10, 30);
    const raw = await invokeOn(personUid, "drove", {
      vehicleUid,
      beginMs,
      endMs,
    });

    const occUid = Number(raw.returnMap?.occurrence);
    expect(occUid).toBeGreaterThan(0);
    const periodUid = Number(raw.returnMap?.period);
    expect(periodUid).toBeGreaterThan(0);

    // classified as driving, performer self, participant vehicle
    const classRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '1225' AND rh_object_uid = $2",
      [occUid, DRIVING_KIND_UID],
    );
    expect(classRows.length).toBe(1);
    const performerRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [occUid, 4761, personUid],
    );
    expect(performerRows.length).toBe(1);
    const usageRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [occUid, PARTICIPANT_REL, vehicleUid],
    );
    expect(usageRows.length).toBe(1);

    // 4872 period on the occurrence, CLOSED: both 1384 begin and 1281 end points
    const periodRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '4872' AND rh_object_uid = $2",
      [occUid, periodUid],
    );
    expect(periodRows.length).toBe(1);
    const bounds = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid IN ('1384', '1281')",
      [periodUid],
    );
    expect(bounds.map((r) => Number(r.rel_type_uid)).sort()).toEqual([
      1281, 1384,
    ]);
  }, 30000);

  it("drove without times records the episode with no period", async () => {
    const raw = await invokeOn(personUid, "drove", { vehicleUid });
    const occUid = Number(raw.returnMap?.occurrence);
    expect(occUid).toBeGreaterThan(0);
    expect(raw.returnMap?.period).toBeUndefined();

    const periodRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '4872'",
      [occUid],
    );
    expect(periodRows.length).toBe(0);
  }, 30000);

  it("removeDrivership deprecates the fact; a repeat call is a no-op", async () => {
    await invokeOn(personUid, "removeDrivership", { vehicleUid });
    const rows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [personUid, uids.drivership, vehicleUid],
    );
    expect(rows.length).toBe(0);

    // no-op on empty (guard-free for_each over zero rows)
    await invokeOn(personUid, "removeDrivership", { vehicleUid });

    const driven = await invokeOn(personUid, "getDrivenVehicles");
    expect(driven.returnMap?.vehicles ?? []).toEqual([]);
  }, 30000);

  it("offers the driver's methods to people and organizations, getDriver to vehicles, neither to any physical object (#1271)", async () => {
    const DRIVER_SIDE = [
      "assertClaim",
      "drives",
      "drove",
      "getDrivenVehicles",
      "removeDrivership",
    ];
    const offered = async (uid: number): Promise<Map<string, number>> =>
      new Map(
        (await runtime.listMethods(uid, [collectionUid])).map((m) => [
          m.name,
          Number(m.definedOn),
        ]),
      );
    const company = await createIndividual(
      ORGANIZATION_UID,
      "organization",
      uniqueName("TestFleet"),
    );
    const thing = await createIndividual(
      PHYSICAL_OBJECT_UID,
      "physical object",
      uniqueName("TestThing"),
    );

    for (const party of [personUid, company]) {
      const menu = await offered(party);
      for (const name of DRIVER_SIDE) {
        expect([name, menu.get(name)]).toEqual([name, SOCIAL_ENTITY_UID]);
      }
      expect(menu.has("getDriver")).toBe(false);
    }

    const car = await offered(vehicleUid);
    expect(car.get("getDriver")).toBe(VEHICLE_UID);
    for (const name of DRIVER_SIDE)
      expect([name, car.has(name)]).toEqual([name, false]);

    const plain = await offered(thing);
    for (const name of [
      ...DRIVER_SIDE,
      "getDriver",
      "testSystemFlag",
      // on visual display unit since #1298
      "show",
    ]) {
      expect([name, plain.has(name)]).toEqual([name, false]);
    }
    // Stays on physical object on purpose: only a physical object can be in a state (#1271).
    expect(plain.get("getCurrentStates")).toBe(PHYSICAL_OBJECT_UID);
  }, 30000);

  it("getDeclaredElements on the negligence-claim kind returns the four 1912-declared elements", async () => {
    const raw = await invokeOn(uids.negligenceClaimKind, "getDeclaredElements");
    const declared = raw.returnMap?.declared;
    expect(Array.isArray(declared)).toBe(true);
    expect(declared.length).toBe(4);

    const names = await queryFacts(
      "rel_type_uid = '1146' AND lh_object_uid = ANY($1::text[])",
      [declared.map(Number)],
    );
    const elementNames = names.map((r) => r.lh_object_name).sort();
    expect(elementNames).toEqual([
      "breach of duty",
      "causation",
      "damages",
      "duty of care",
    ]);
  }, 30000);
});
