import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodRegistry } from '../../method-registry';
import { MethodRuntimeService } from '../../method-runtime.service';
import { MethodAuthorService } from '../../method-author.service';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
import { QueryService } from '../../../query/query.service';
import { GellishToSQLConverter } from '../../../query/GellishToSQLConverter';
import { QueryResultProcessor } from '../../../query/query-result-processor.service';
import { GraphServicePg } from '../../../graph/graph.service.pg';
import { FactService } from '../../../fact/fact.service';
import { CacheService } from '../../../cache/cache.service';
import { GellishBaseService } from '../../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../../linearization/linearization.service';
import { UIDService } from '../../../uid/uid.service';
import { ConceptService } from '../../../concept/concept.service';
import { TypeDetectorService } from '../../resolution/type-detector';
import { ResolvedResult } from '../../resolution/resolution.types';
import type { ParamDef, MethodReturnEntry } from '@relica/websocket-contracts';

/**
 * Tort / evidentiary methods — inclusion, evidence, assertion composites (#979)
 *
 * The motor-vehicle tort model (ADRs 0001–0005 in the vault) leans on:
 *   - 5444 inclusion of information (record → its findings; claim → its
 *     element instances) — plain inclusion, deliberately WITHOUT the 1393
 *     succession machinery of the #863 version methods (versions are
 *     5444 *plus* 1393; consumers must not conflate the two).
 *   - the #979-minted evidentiary family: "is evidence bearing on" ⊂ 5516
 *     with `supports` / `contradicts` subtypes (evidence-first orientation:
 *     evidence > rel > proposition, role-1 evidence / role-2 evidenced).
 *   - the assertion shape (ADR-0003): act --4786 involvement as output-->
 *     information, performer via 4761.
 *
 * Methods defined here (definitions ARE the deliverable, left in the DB):
 *
 * On 970002 information, instance-dispatched (2069):
 *   include(includedUid)            — self 5444-includes an information individual (dup-guarded)
 *   getIncluded()                   — what self 5444-includes
 *   getIncluders()                  — what 5444-includes self
 *   supportProposition(propositionUid)    — self `supports` the proposition (dup-guarded)
 *   contradictProposition(propositionUid) — self `contradicts` the proposition (dup-guarded)
 *   getEvidenceBearingOn()          — evidence bearing on self (family cone: both directions)
 *   getSupportingEvidence()         — supporting evidence only
 *   getContradictingEvidence()      — contradicting evidence only
 *   assertFinding(findingKindUid, findingName, aboutUid?)   — composite: mint finding,
 *     include it under self (the record), optional 1273 aboutness
 *   instantiateElement(elementKindUid, elementName)         — composite: mint element
 *     instance classified under the element kind, include it under self (the claim)
 *
 * On 970002 information, static-dispatched (1727) — invoked on a claim KIND:
 *   getDeclaredElements()           — the kind's 1912-declared element kinds (exact-match:
 *     1912's cone contains 5630, and declaration reads must not sweep subtypes)
 *
 * On 730044 physical object, instance-dispatched (2069) — invoked on the asserter:
 *   assertClaim(actKindUid, claimKindUid, claimName, aboutUid?) — composite: mint the
 *     assertion act (performer = self via 4761), the claim information individual,
 *     act > 4786 > claim production, optional 1273 aboutness
 *
 * The evidentiary relation UIDs are seed/mint-allocated (#979 taxonomy run) and
 * resolved from the graph by name+parent at setup; the DSL is (re)built from the
 * resolved UIDs, and ensureMethod updates-in-place when stored DSL differs
 * (#859 pattern) — so a reseed with shifted UIDs self-heals on the next run.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */

const INFORMATION_UID = 970002; // mount for the information-side methods
const PHYSICAL_OBJECT_UID = 730044; // mount for assertClaim + the drivership quartet
const RELATION_BETWEEN_INDIVIDUALS_UID = 5516; // evidentiary family parent
const USAGE_REL_UID = 5542; // usage of a physical object by a party — drivership's parent
const ARTEFACT_UID = 730063;
const DRIVING_KIND_UID = 194168; // library: driving ⊂ 193831 control
const PARTICIPANT_REL = 5644; // involvement as participant
const INCLUDES_REL = 5444;
const CONCEPTUAL_INCLUSION_REL = 1912;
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

interface TortMethodSpec {
  name: string;
  mount: number;
  isStatic: boolean;
  params: ParamDef[];
  returns: MethodReturnEntry[];
  description: string;
  dsl: string;
}

const makeSpecs = (u: EvidentiaryUids): TortMethodSpec[] => [
  {
    name: 'include',
    mount: INFORMATION_UID,
    isStatic: false,
    params: [
      {
        name: 'includedUid',
        type: 'number',
        required: true,
        description: 'The information individual to 5444-include under this one',
      },
    ],
    returns: [
      {
        key: 'inclusion',
        description: 'The 5444 inclusion fact — absent if it already existed',
      },
    ],
    description:
      'Include an information individual in this one (5444). Dup-guarded: a repeat call for the same ' +
      'pair writes nothing. Plain inclusion only — no 1393 succession (use newVersion for version chains).',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $incRef = $includedUid.$includedName',
      `let $existing = query: $selfRef > =${INCLUDES_REL} > $incRef`,
      'if: $existing not_exists',
      `  let $inclusion = $selfRef > ${INCLUDES_REL} > $incRef`,
      'return:',
      '  inclusion: $inclusion',
    ].join('\n'),
  },
  {
    name: 'getIncluded',
    mount: INFORMATION_UID,
    isStatic: false,
    params: [],
    returns: [
      { key: 'included', description: 'Information individuals this one 5444-includes' },
    ],
    description:
      'Read the information individuals this one includes (5444 targets; cone read).',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      `let $included = query: $selfRef > ${INCLUDES_REL} > *`,
      'return $included',
    ].join('\n'),
  },
  {
    name: 'getIncluders',
    mount: INFORMATION_UID,
    isStatic: false,
    params: [],
    returns: [
      { key: 'includers', description: 'Information individuals that 5444-include this one' },
    ],
    description:
      'Read the information individuals that include this one (reverse 5444; cone read).',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      `let $includers = query: * > ${INCLUDES_REL} > $selfRef`,
      'return $includers',
    ].join('\n'),
  },
  {
    name: 'supportProposition',
    mount: INFORMATION_UID,
    isStatic: false,
    params: [
      {
        name: 'propositionUid',
        type: 'number',
        required: true,
        description: 'The proposition (information individual) this evidence supports',
      },
    ],
    returns: [
      { key: 'support', description: 'The `supports` fact — absent if it already existed' },
    ],
    description:
      'Record that this information individual is evidence supporting a proposition ' +
      '(evidence-first: self > supports > proposition). Dup-guarded.',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $propRef = $propositionUid.$propositionName',
      `let $existing = query: $selfRef > =${u.supports} > $propRef`,
      'if: $existing not_exists',
      `  let $support = $selfRef > ${u.supports} > $propRef`,
      'return:',
      '  support: $support',
    ].join('\n'),
  },
  {
    name: 'contradictProposition',
    mount: INFORMATION_UID,
    isStatic: false,
    params: [
      {
        name: 'propositionUid',
        type: 'number',
        required: true,
        description: 'The proposition (information individual) this evidence contradicts',
      },
    ],
    returns: [
      { key: 'contradiction', description: 'The `contradicts` fact — absent if it already existed' },
    ],
    description:
      'Record that this information individual is evidence contradicting a proposition ' +
      '(evidence-first: self > contradicts > proposition). Dup-guarded.',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $propRef = $propositionUid.$propositionName',
      `let $existing = query: $selfRef > =${u.contradicts} > $propRef`,
      'if: $existing not_exists',
      `  let $contradiction = $selfRef > ${u.contradicts} > $propRef`,
      'return:',
      '  contradiction: $contradiction',
    ].join('\n'),
  },
  {
    name: 'getEvidenceBearingOn',
    mount: INFORMATION_UID,
    isStatic: false,
    params: [],
    returns: [
      {
        key: 'evidence',
        description: 'Evidence bearing on this proposition, supporting AND contradicting (family cone)',
      },
    ],
    description:
      'Read all evidence bearing on this proposition — the evidentiary family cone, so both ' +
      'supporting and contradicting items (ADR-0005: the cone reads "everything bearing", the leaves separate direction).',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      `let $evidence = query: * > ${u.bearsOn} > $selfRef`,
      'return $evidence',
    ].join('\n'),
  },
  {
    name: 'getSupportingEvidence',
    mount: INFORMATION_UID,
    isStatic: false,
    params: [],
    returns: [
      { key: 'supporting', description: 'Evidence supporting this proposition' },
    ],
    description: 'Read the evidence supporting this proposition (`supports` cone).',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      `let $supporting = query: * > ${u.supports} > $selfRef`,
      'return $supporting',
    ].join('\n'),
  },
  {
    name: 'getContradictingEvidence',
    mount: INFORMATION_UID,
    isStatic: false,
    params: [],
    returns: [
      { key: 'contradicting', description: 'Evidence contradicting this proposition' },
    ],
    description: 'Read the evidence contradicting this proposition (`contradicts` cone).',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      `let $contradicting = query: * > ${u.contradicts} > $selfRef`,
      'return $contradicting',
    ].join('\n'),
  },
  {
    name: 'assertFinding',
    mount: INFORMATION_UID,
    isStatic: false,
    params: [
      {
        name: 'findingKindUid',
        type: 'number',
        required: true,
        description: "Kind to classify the finding as — typically the 'finding' kind",
      },
      {
        name: 'findingName',
        type: 'string',
        required: true,
        description: 'Name for the new finding',
      },
      {
        name: 'aboutUid',
        type: 'number',
        required: false,
        description: 'What the finding is about (1273) — optional',
      },
    ],
    returns: [
      { key: 'finding', description: 'The created finding individual' },
      { key: 'inclusion', description: 'The 5444 inclusion fact (record > includes > finding)' },
      {
        key: 'aboutness',
        description:
          'The 1273 aboutness fact (subject-first: about > 1273 > finding) — absent when aboutUid omitted',
      },
    ],
    description:
      'Composite: mint a finding (information individual), 5444-include it under this record, ' +
      'and optionally record what it is about. 1273 is SUBJECT-first (described thing on LH, ' +
      'information on RH — same orientation as the describes method and the 5046 precedents).',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $kindRef = $findingKindUid.$findingKindName',
      'let $aboutRef = $aboutUid.$aboutName?',
      'let $finding = invoke: create($kindRef, name=$findingName, kindUid=$findingKindUid)',
      `let $inclusion = $selfRef > ${INCLUDES_REL} > $finding`,
      'if: $aboutRef exists',
      `  let $aboutness = $aboutRef > ${ABOUTNESS_REL} > $finding`,
      'return:',
      '  finding: $finding',
      '  inclusion: $inclusion',
      '  aboutness: $aboutness',
    ].join('\n'),
  },
  {
    name: 'instantiateElement',
    mount: INFORMATION_UID,
    isStatic: false,
    params: [
      {
        name: 'elementKindUid',
        type: 'number',
        required: true,
        description: 'The legal-element kind to instantiate (e.g. breach of duty)',
      },
      {
        name: 'elementName',
        type: 'string',
        required: true,
        description: 'Name for the element instance',
      },
    ],
    returns: [
      { key: 'element', description: 'The created element instance (classified under the element kind)' },
      { key: 'inclusion', description: 'The 5444 inclusion fact (claim > includes > element)' },
    ],
    description:
      'Composite: mint an element instance classified under the given legal-element kind and ' +
      '5444-include it under this claim (ADR-0004: claim_a --5444--> breach_assertion_a --1225--> breach of duty).',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $kindRef = $elementKindUid.$elementKindName',
      'let $element = invoke: create($kindRef, name=$elementName, kindUid=$elementKindUid)',
      `let $inclusion = $selfRef > ${INCLUDES_REL} > $element`,
      'return:',
      '  element: $element',
      '  inclusion: $inclusion',
    ].join('\n'),
  },
  {
    name: 'getDeclaredElements',
    mount: INFORMATION_UID,
    isStatic: true,
    params: [],
    returns: [
      { key: 'declared', description: "The claim kind's 1912-declared element kinds" },
    ],
    description:
      "Read the element kinds this claim KIND declares via 1912 conceptual inclusion (possibility " +
      "semantics: a claim of this kind CAN include these elements). Static — invoke on the kind. " +
      "Exact-match =1912: declaration reads must not sweep the 1912 cone (5630 is a subtype).",
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      `let $declared = query: $selfRef > =${CONCEPTUAL_INCLUSION_REL} > *`,
      'return $declared',
    ].join('\n'),
  },
  {
    name: 'assertClaim',
    mount: PHYSICAL_OBJECT_UID,
    isStatic: false,
    params: [
      {
        name: 'actKindUid',
        type: 'number',
        required: true,
        description: 'Kind of the assertion act (typically 194179 assertion)',
      },
      {
        name: 'claimKindUid',
        type: 'number',
        required: true,
        description: 'Kind of the claim information (e.g. negligence claim)',
      },
      {
        name: 'claimName',
        type: 'string',
        required: true,
        description: 'Name for the claim',
      },
      {
        name: 'aboutUid',
        type: 'number',
        required: false,
        description: 'What the claim is about (1273) — optional',
      },
    ],
    returns: [
      { key: 'claim', description: 'The created claim information individual' },
      { key: 'act', description: 'The assertion act (self performs it via 4761)' },
      { key: 'production', description: 'The act > 4786 > claim production fact' },
    ],
    description:
      'Composite (ADR-0003 assertion shape): mint the public assertion act performed by self, ' +
      'mint the claim information individual, and record the act producing the claim ' +
      '(act > 4786 involvement-as-output > claim). Optionally record what the claim is about ' +
      '(1273, SUBJECT-first: about > 1273 > claim).',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $actKindRef = $actKindUid.$actKindName',
      'let $claimKindRef = $claimKindUid.$claimKindName',
      'let $aboutRef = $aboutUid.$aboutName?',
      'let $actName = str($claimName - assertion)',
      'let $act = invoke: create($actKindRef, name=$actName, kindUid=$actKindUid)',
      `let $performance = $act > ${PERFORMER_REL} > $selfRef`,
      'let $claim = invoke: create($claimKindRef, name=$claimName, kindUid=$claimKindUid)',
      `let $production = $act > ${OUTPUT_REL} > $claim`,
      'if: $aboutRef exists',
      `  let $aboutness = $aboutRef > ${ABOUTNESS_REL} > $claim`,
      'return:',
      '  claim: $claim',
      '  act: $act',
      '  production: $production',
    ].join('\n'),
  },
  // ---- drivership quartet (mirrors the ownership owns/removeOwnership/getOwned/getOwner
  //      shape; drivership ⊂ 5542 usage, party-first: driver > drivership > vehicle) ----
  {
    name: 'drives',
    mount: PHYSICAL_OBJECT_UID,
    isStatic: false,
    params: [
      {
        name: 'vehicleUid',
        type: 'number',
        required: true,
        description: 'The vehicle this party drives/operates',
      },
    ],
    returns: [
      { key: 'drivership', description: 'The drivership fact — absent if it already existed' },
    ],
    description:
      'Record that this party drives/operates a vehicle (drivership ⊂ 5542 usage, party-first: ' +
      'self > drivership > vehicle). Independent of 4907 ownership — a borrowed car has a driver ' +
      'who is not the owner. Dup-guarded.',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $vehicleRef = $vehicleUid.$vehicleName',
      `let $existing = query: $selfRef > =${u.drivership} > $vehicleRef`,
      'if: $existing not_exists',
      `  let $f = $selfRef > ${u.drivership} > $vehicleRef`,
      'return:',
      '  drivership: $f',
    ].join('\n'),
  },
  {
    name: 'removeDrivership',
    mount: PHYSICAL_OBJECT_UID,
    isStatic: false,
    params: [
      {
        name: 'vehicleUid',
        type: 'number',
        required: true,
        description: 'The vehicle this party no longer drives',
      },
    ],
    returns: [],
    description:
      'Remove the drivership between this party and a vehicle (deprecates the exact-match ' +
      'drivership fact; no-op if none exists).',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $vehicleRef = $vehicleUid.$vehicleName',
      `let [$facts, $entities] = query: $selfRef > =${u.drivership} > $vehicleRef`,
      'for_each $f, $e in $facts, $entities:',
      '  deprecate: $f',
    ].join('\n'),
  },
  {
    name: 'getDrivenVehicles',
    mount: PHYSICAL_OBJECT_UID,
    isStatic: false,
    params: [],
    returns: [
      { key: 'vehicles', description: 'Vehicles this party drives (drivership targets)' },
    ],
    description: 'Read the vehicles this party drives/operates (drivership cone).',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      `let $vehicles = query: $selfRef > ${u.drivership} > *`,
      'return $vehicles',
    ].join('\n'),
  },
  {
    name: 'getDriver',
    mount: PHYSICAL_OBJECT_UID,
    isStatic: false,
    params: [],
    returns: [
      { key: 'driver', description: 'The party/parties who drive this vehicle' },
    ],
    description: 'Read who drives/operates this vehicle (reverse drivership; cone read).',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      `let $driver = query: * > ${u.drivership} > $selfRef`,
      'return $driver',
    ].join('\n'),
  },
  {
    name: 'drove',
    mount: PHYSICAL_OBJECT_UID,
    isStatic: false,
    params: [
      {
        name: 'vehicleUid',
        type: 'number',
        required: true,
        description: 'The vehicle driven in this episode',
      },
      {
        name: 'beginMs',
        type: 'number',
        required: false,
        description: 'Episode start (epoch ms) — opens a 4872 period on the occurrence',
      },
      {
        name: 'endMs',
        type: 'number',
        required: false,
        description: 'Episode end (epoch ms) — closes the period; silently skipped if no beginMs opened one',
      },
    ],
    returns: [
      { key: 'occurrence', description: 'The driving occurrence (194168)' },
      { key: 'performance', description: 'The 4761 performer fact (self)' },
      { key: 'usage', description: 'The 5644 participant fact (vehicle)' },
      { key: 'period', description: 'The 4872 period — absent when beginMs omitted' },
    ],
    description:
      'Composite: record an EPISODE of driving as a 194168 occurrence — performer self, ' +
      'participant vehicle — optionally time-bounded via setOccurrenceBegin/End. Time lives ' +
      'on the occurrence (4872), never on the drivership association fact; use drives for the ' +
      'standing operatorship relation.',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $vehicleRef = $vehicleUid.$vehicleName',
      `let $drivingKind = ${DRIVING_KIND_UID}`,
      'let $occName = str($entityName driving $vehicleName)',
      `let $occ = invoke: create($drivingKind, name=$occName, kindUid=${DRIVING_KIND_UID})`,
      `let $performance = $occ > ${PERFORMER_REL} > $selfRef`,
      `let $usage = $occ > ${PARTICIPANT_REL} > $vehicleRef`,
      'if: $beginMs exists',
      '  let $period = invoke: setOccurrenceBegin($occ, atMs=$beginMs)',
      'if: $endMs exists',
      '  let $closedPeriod = invoke: setOccurrenceEnd($occ, atMs=$endMs)',
      'return:',
      '  occurrence: $occ',
      '  performance: $performance',
      '  usage: $usage',
      '  period: $period',
    ].join('\n'),
  },
];

describe('Tort evidentiary methods — E2E (#979)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let gellishBaseService: GellishBaseService;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;
  let authorService: MethodAuthorService;
  let servicesReady = false;

  let collectionUid: number;
  let uids: EvidentiaryUids;
  let specs: TortMethodSpec[];

  // Fixture individuals (shared across ordered tests)
  let reportUid: number; // a police report individual
  let collisionUid: number; // a motor vehicle collision individual
  let personUid: number; // the asserter (and test driver)
  let vehicleUid: number; // a car individual (drivership tests)
  let finding1Uid: number; // via assertFinding (with about)
  let finding2Uid: number; // via assertFinding (without about)
  let finding3Uid: number; // created directly, included via include()
  let claimUid: number; // via assertClaim
  let elementUid: number; // via instantiateElement

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const suffix = `tort979_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return res.rows;
  };

  const resolveKind = async (name: string, parentUid: number): Promise<number | null> => {
    const rows = await queryFacts(
      'rel_type_uid = 1146 AND lh_object_name = $1 AND rh_object_uid = $2',
      [name, parentUid],
    );
    return rows.length ? Number(rows[0].lh_object_uid) : null;
  };

  const createIndividual = async (
    kindUid: number,
    kindName: string,
    name: string,
  ): Promise<number> => {
    const entityUid = (await uidService.reserveEntityUID(1))[0];
    const factUid = (await uidService.reserveFactUID(1))[0];
    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, 1225, 'is classified as a', $4, $5, $6)`,
      [factUid, entityUid, name, kindUid, kindName, collectionUid],
    );
    await redis.sadd(`rlc:entity:${entityUid}:facts`, String(factUid));
    createdFactUids.push(factUid);
    createdEntityUids.push(entityUid);
    return entityUid;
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
    const raw = unwrap(result);
    if (Array.isArray(raw?.createdFacts)) {
      createdFactUids.push(...raw.createdFacts.map(Number));
    }
    return raw;
  };

  /**
   * Define a method on its mount iff absent, or update in place when the
   * stored DSL differs from the spec (#859 pattern) — the spec (with its
   * live-resolved relation UIDs) is the single source of truth, so a reseed
   * that shifts the minted UIDs self-heals on the next run.
   */
  const ensureMethod = async (spec: TortMethodSpec): Promise<void> => {
    const existing = await registry.lookup(spec.mount, spec.name);
    if (existing) {
      if (existing.definition !== spec.dsl && existing.entityUid) {
        await authorService.updateDefinition(existing.entityUid, {
          dsl: spec.dsl,
          params: spec.params,
          returns: spec.returns,
          description: spec.description,
        });
      }
      return;
    }
    await authorService.defineMethod(
      spec.name,
      spec.mount,
      spec.params,
      spec.dsl,
      spec.returns,
      spec.description,
      spec.isStatic,
    );
  };

  /** Warm the lineage cache for a kind whose lineage may be cold (#784). */
  const warmLineage = async (kindUid: number): Promise<boolean> => {
    const lineage = await cacheService.lineageOf(kindUid);
    return lineage.length > 0;
  };

  beforeAll(async () => {
    pgPool = new Pool({
      host: 'localhost',
      port: 5432,
      user: 'postgres',
      password: 'password',
      database: 'postgres',
    });

    redis = new Redis({
      host: 'localhost',
      port: 6379,
      password: 'redis',
      lazyConnect: true,
    });

    try {
      await pgPool.query('SELECT 1');
    } catch (err) {
      console.warn('Skipping E2E: PostgreSQL unavailable.', (err as Error).message);
      return;
    }

    try {
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn('Skipping E2E: Redis unavailable.', (err as Error).message);
      return;
    }

    // The #979 taxonomy (and its evidentiary family) lives in this collection —
    // GEL reads inside the methods are scoped to it (#943: pass the data's OWN
    // collection, not an arbitrary pick).
    const collRows = await pgPool.query(
      `SELECT 1 FROM facts WHERE collection_uid = $1 LIMIT 1`,
      [TORT_COLLECTION_UID],
    );
    if (collRows.rows.length === 0) {
      console.warn('Skipping E2E: tort collection not found.');
      return;
    }
    collectionUid = TORT_COLLECTION_UID;

    try {
      const configService = new ConfigService();
      graphService = new GraphServicePg(configService);
      await graphService.execQuery('SELECT 1');

      const linearizationService = new LinearizationService(graphService, null as any);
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
        { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
        { executeQuery: jest.fn() } as any,
      );

      const conceptService = new ConceptService(graphService, cacheService, gellishBaseService);
      const typeDetector = new TypeDetectorService(graphService, cacheService);
      const converter = new GellishToSQLConverter({} as any);
      const processor = new QueryResultProcessor();
      const queryService = new QueryService(graphService, gellishBaseService, converter, processor);
      const interpreter = new MethodInterpreterService(queryService);
      registry = new MethodRegistry(graphService);

      const defKindUid = await registry.resolveMethodDefKindUid();
      if (!defKindUid) {
        console.warn('Skipping E2E: Relica method definition kind not found');
        return;
      }

      const passthroughResolution = {
        resolve: async (raw: any): Promise<ResolvedResult> => ({
          type: 'passthrough',
          raw,
        }),
      };

      runtime = new MethodRuntimeService(
        registry,
        interpreter,
        factService,
        gellishBaseService,
        cacheService,
        conceptService as any,
        graphService,
        passthroughResolution as any,
        typeDetector,
      );

      authorService = new MethodAuthorService(registry, factService, uidService, graphService);

      // ----------------------------------------------------------------
      // Resolve the #979-minted vocabulary from the graph (name + parent).
      // ----------------------------------------------------------------
      const bearsOn = await resolveKind('is evidence bearing on', RELATION_BETWEEN_INDIVIDUALS_UID);
      if (!bearsOn) {
        console.warn('Skipping E2E: evidentiary family not minted (run mint-979-taxonomy first).');
        return;
      }
      const supports = await resolveKind('supports', bearsOn);
      const contradicts = await resolveKind('contradicts', bearsOn);
      const proposition = 970028;
      const findingKind = await resolveKind('finding', proposition);
      const legalClaim = await resolveKind('legal claim', proposition);
      const negligenceClaimKind = legalClaim
        ? await resolveKind('negligence claim', legalClaim)
        : null;
      const legalElement = await resolveKind('legal element', proposition);
      const breachKind = legalElement
        ? await resolveKind('breach of duty', legalElement)
        : null;
      const policeReportKind = await resolveKind('police report', 490220);
      const collisionKind = await resolveKind('motor vehicle collision', 190225);
      const drivership = await resolveKind('drivership', USAGE_REL_UID);
      const motorVehicleKind = await resolveKind('motor vehicle', ARTEFACT_UID);
      const carKind = motorVehicleKind ? await resolveKind('car', motorVehicleKind) : null;
      if (
        !supports || !contradicts || !findingKind || !negligenceClaimKind ||
        !breachKind || !policeReportKind || !collisionKind || !drivership || !carKind
      ) {
        console.warn('Skipping E2E: #979 taxonomy incomplete.');
        return;
      }
      uids = { bearsOn, supports, contradicts, findingKind, negligenceClaimKind, breachKind, drivership };

      // ----------------------------------------------------------------
      // Define / reconcile the twelve methods (idempotent; the deliverable).
      // ----------------------------------------------------------------
      specs = makeSpecs(uids);
      for (const spec of specs) {
        await ensureMethod(spec);
      }

      // ----------------------------------------------------------------
      // Warm lineage caches — dispatch walks the supertype chain (#784).
      // ----------------------------------------------------------------
      for (const kindUid of [
        INFORMATION_UID, PHYSICAL_OBJECT_UID, PERSON_UID, ASSERTION_ACT_UID,
        findingKind, negligenceClaimKind, breachKind, policeReportKind, collisionKind,
        carKind, DRIVING_KIND_UID,
      ]) {
        if (!(await warmLineage(kindUid))) {
          console.warn(`Skipping E2E: lineage cache empty for kind ${kindUid}.`);
          return;
        }
      }

      // ----------------------------------------------------------------
      // Fixture individuals.
      // ----------------------------------------------------------------
      reportUid = await createIndividual(policeReportKind, 'police report', uniqueName('TestReport'));
      collisionUid = await createIndividual(collisionKind, 'motor vehicle collision', uniqueName('TestCollision'));
      personUid = await createIndividual(PERSON_UID, 'person', uniqueName('TestAsserter'));
      vehicleUid = await createIndividual(carKind, 'car', uniqueName('TestCar'));

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: setup failed.', (err as Error).message);
    }
  }, 60000);

  afterAll(async () => {
    // NOTE: the twelve method definitions (+ wiring on 970002/730044) are
    // intentionally LEFT in the graph — they are the deliverable of #979.
    if (pgPool && servicesReady) {
      if (createdFactUids.length > 0) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
            [createdFactUids],
          );
        } catch { /* ignore */ }
      }
      for (const uid of createdEntityUids) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1`,
            [uid],
          );
        } catch { /* ignore */ }
        if (redis) {
          try {
            await redis.del(`rlc:entity:${uid}:subtypes`);
            await redis.del(`rlc:entity:${uid}:lineage`);
            await redis.del(`rlc:entity:${uid}:facts`);
          } catch { /* ignore */ }
        }
      }
    }
    if (graphService) {
      try { await (graphService as any)?.pool?.end?.(); } catch { /* ignore */ }
    }
    if (redis) {
      try { redis.disconnect(); } catch { /* ignore */ }
    }
    if (pgPool) {
      try { await pgPool.end(); } catch { /* ignore */ }
    }
  }, 30000);

  // =====================================================================
  // assertFinding — composite: mint + include + optional aboutness
  // =====================================================================

  it('assertFinding mints a finding, includes it under the report, and records aboutness', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(reportUid, 'assertFinding', {
      findingKindUid: uids.findingKind,
      findingName: uniqueName('finding_yield'),
      aboutUid: collisionUid,
    });

    finding1Uid = Number(raw.returnMap?.finding);
    expect(finding1Uid).toBeGreaterThan(0);
    createdEntityUids.push(finding1Uid);

    // finding is the first return key (non-destructured capture contract)
    expect(Object.keys(raw.returnMap)[0]).toBe('finding');

    // classified as finding
    const classRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [finding1Uid, CLASSIFICATION_REL],
    );
    expect(classRows.length).toBe(1);
    expect(Number(classRows[0].rh_object_uid)).toBe(uids.findingKind);

    // report > 5444 > finding, fact UID returned
    const inclusionRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [reportUid, INCLUDES_REL, finding1Uid],
    );
    expect(inclusionRows.length).toBe(1);
    expect(Number(raw.returnMap.inclusion)).toBe(Number(inclusionRows[0].fact_uid));

    // collision > 1273 > finding (subject-first)
    const aboutRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [collisionUid, ABOUTNESS_REL, finding1Uid],
    );
    expect(aboutRows.length).toBe(1);
  }, 30000);

  it('assertFinding without aboutUid writes no 1273 fact', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(reportUid, 'assertFinding', {
      findingKindUid: uids.findingKind,
      findingName: uniqueName('finding_speed'),
    });

    finding2Uid = Number(raw.returnMap?.finding);
    expect(finding2Uid).toBeGreaterThan(0);
    createdEntityUids.push(finding2Uid);
    expect(raw.returnMap.aboutness).toBeUndefined();

    const aboutRows = await queryFacts(
      'rel_type_uid = $2 AND (lh_object_uid = $1 OR rh_object_uid = $1)',
      [finding2Uid, ABOUTNESS_REL],
    );
    expect(aboutRows.length).toBe(0);
  }, 30000);

  // =====================================================================
  // include — dup-guarded atomic
  // =====================================================================

  it('include writes the 5444 fact once and dup-guards the repeat call', async () => {
    if (!servicesReady) return;

    finding3Uid = await createIndividual(uids.findingKind, 'finding', uniqueName('finding_manual'));

    const first = await invokeOn(reportUid, 'include', { includedUid: finding3Uid });
    expect(Number(first.returnMap?.inclusion)).toBeGreaterThan(0);

    const repeat = await invokeOn(reportUid, 'include', { includedUid: finding3Uid });
    expect(repeat.returnMap?.inclusion).toBeUndefined();

    const inclusionRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [reportUid, INCLUDES_REL, finding3Uid],
    );
    expect(inclusionRows.length).toBe(1);
  }, 30000);

  // =====================================================================
  // Inclusion readers
  // =====================================================================

  it('getIncluded returns all three findings; getIncluders inverts', async () => {
    if (!servicesReady) return;

    const inc = await invokeOn(reportUid, 'getIncluded');
    const included = inc.returnMap?.included;
    expect(Array.isArray(included)).toBe(true);
    expect(included.map(Number)).toEqual(
      expect.arrayContaining([finding1Uid, finding2Uid, finding3Uid]),
    );
    expect(included.length).toBe(3);

    const rev = await invokeOn(finding1Uid, 'getIncluders');
    const includers = rev.returnMap?.includers;
    expect(Array.isArray(includers)).toBe(true);
    expect(includers.map(Number)).toEqual([reportUid]);
  }, 30000);

  // =====================================================================
  // assertClaim — composite on the asserter (ADR-0003 assertion shape)
  // =====================================================================

  it('assertClaim mints act + claim, wires performer and production, records aboutness', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(personUid, 'assertClaim', {
      actKindUid: ASSERTION_ACT_UID,
      claimKindUid: uids.negligenceClaimKind,
      claimName: uniqueName('ClaimA'),
      aboutUid: collisionUid,
    });

    claimUid = Number(raw.returnMap?.claim);
    const actUid = Number(raw.returnMap?.act);
    expect(claimUid).toBeGreaterThan(0);
    expect(actUid).toBeGreaterThan(0);
    createdEntityUids.push(claimUid, actUid);

    // claim is the first return key (non-destructured capture contract)
    expect(Object.keys(raw.returnMap)[0]).toBe('claim');

    // act classified as assertion, claim classified as negligence claim
    const actClass = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [actUid, CLASSIFICATION_REL],
    );
    expect(actClass.length).toBe(1);
    expect(Number(actClass[0].rh_object_uid)).toBe(ASSERTION_ACT_UID);

    const claimClass = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [claimUid, CLASSIFICATION_REL],
    );
    expect(claimClass.length).toBe(1);
    expect(Number(claimClass[0].rh_object_uid)).toBe(uids.negligenceClaimKind);

    // act > 4761 > person (performer), act > 4786 > claim (production)
    const performerRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [actUid, PERFORMER_REL, personUid],
    );
    expect(performerRows.length).toBe(1);

    const productionRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [actUid, OUTPUT_REL, claimUid],
    );
    expect(productionRows.length).toBe(1);
    expect(Number(raw.returnMap.production)).toBe(Number(productionRows[0].fact_uid));

    // collision > 1273 > claim (subject-first)
    const aboutRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [collisionUid, ABOUTNESS_REL, claimUid],
    );
    expect(aboutRows.length).toBe(1);
  }, 30000);

  // =====================================================================
  // instantiateElement — composite on the claim
  // =====================================================================

  it('instantiateElement mints a breach instance and includes it under the claim', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(claimUid, 'instantiateElement', {
      elementKindUid: uids.breachKind,
      elementName: uniqueName('ClaimA_breach'),
    });

    elementUid = Number(raw.returnMap?.element);
    expect(elementUid).toBeGreaterThan(0);
    createdEntityUids.push(elementUid);

    const classRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [elementUid, CLASSIFICATION_REL],
    );
    expect(classRows.length).toBe(1);
    expect(Number(classRows[0].rh_object_uid)).toBe(uids.breachKind);

    const inclusionRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [claimUid, INCLUDES_REL, elementUid],
    );
    expect(inclusionRows.length).toBe(1);
  }, 30000);

  // =====================================================================
  // Evidentiary writers + readers
  // =====================================================================

  it('supportProposition writes evidence-first and dup-guards; contradictProposition mirrors', async () => {
    if (!servicesReady) return;

    const sup = await invokeOn(finding1Uid, 'supportProposition', { propositionUid: elementUid });
    expect(Number(sup.returnMap?.support)).toBeGreaterThan(0);

    const supRepeat = await invokeOn(finding1Uid, 'supportProposition', { propositionUid: elementUid });
    expect(supRepeat.returnMap?.support).toBeUndefined();

    const supRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [finding1Uid, uids.supports, elementUid],
    );
    expect(supRows.length).toBe(1);

    const con = await invokeOn(finding2Uid, 'contradictProposition', { propositionUid: elementUid });
    expect(Number(con.returnMap?.contradiction)).toBeGreaterThan(0);

    const conRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [finding2Uid, uids.contradicts, elementUid],
    );
    expect(conRows.length).toBe(1);
  }, 30000);

  it('getEvidenceBearingOn cones both directions; direction readers separate them', async () => {
    if (!servicesReady) return;

    const all = await invokeOn(elementUid, 'getEvidenceBearingOn');
    const evidence = all.returnMap?.evidence;
    expect(Array.isArray(evidence)).toBe(true);
    expect(evidence.map(Number)).toEqual(
      expect.arrayContaining([finding1Uid, finding2Uid]),
    );
    expect(evidence.length).toBe(2);

    const sup = await invokeOn(elementUid, 'getSupportingEvidence');
    expect(sup.returnMap?.supporting.map(Number)).toEqual([finding1Uid]);

    const con = await invokeOn(elementUid, 'getContradictingEvidence');
    expect(con.returnMap?.contradicting.map(Number)).toEqual([finding2Uid]);
  }, 30000);

  // =====================================================================
  // getDeclaredElements — static, on the claim KIND, against live taxonomy
  // =====================================================================

  // =====================================================================
  // Drivership quartet — party-first operatorship (⊂ 5542 usage)
  // =====================================================================

  it('drives writes party-first, dup-guards, and both readers round-trip', async () => {
    if (!servicesReady) return;

    const first = await invokeOn(personUid, 'drives', { vehicleUid });
    expect(Number(first.returnMap?.drivership)).toBeGreaterThan(0);

    const repeat = await invokeOn(personUid, 'drives', { vehicleUid });
    expect(repeat.returnMap?.drivership).toBeUndefined();

    const rows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [personUid, uids.drivership, vehicleUid],
    );
    expect(rows.length).toBe(1);

    const driven = await invokeOn(personUid, 'getDrivenVehicles');
    expect(driven.returnMap?.vehicles.map(Number)).toEqual([vehicleUid]);

    const driver = await invokeOn(vehicleUid, 'getDriver');
    expect(driver.returnMap?.driver.map(Number)).toEqual([personUid]);
  }, 30000);

  it('drove records a time-bounded driving episode: occurrence + performer + vehicle + closed period', async () => {
    if (!servicesReady) return;

    const beginMs = Date.UTC(2031, 0, 15, 8, 0);
    const endMs = Date.UTC(2031, 0, 15, 10, 30);
    const raw = await invokeOn(personUid, 'drove', { vehicleUid, beginMs, endMs });

    const occUid = Number(raw.returnMap?.occurrence);
    expect(occUid).toBeGreaterThan(0);
    createdEntityUids.push(occUid);
    const periodUid = Number(raw.returnMap?.period);
    expect(periodUid).toBeGreaterThan(0);
    createdEntityUids.push(periodUid);

    // classified as driving, performer self, participant vehicle
    const classRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2',
      [occUid, DRIVING_KIND_UID],
    );
    expect(classRows.length).toBe(1);
    const performerRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [occUid, 4761, personUid],
    );
    expect(performerRows.length).toBe(1);
    const usageRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [occUid, PARTICIPANT_REL, vehicleUid],
    );
    expect(usageRows.length).toBe(1);

    // 4872 period on the occurrence, CLOSED: both 1384 begin and 1281 end points
    const periodRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 4872 AND rh_object_uid = $2',
      [occUid, periodUid],
    );
    expect(periodRows.length).toBe(1);
    const bounds = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid IN (1384, 1281)',
      [periodUid],
    );
    expect(bounds.map((r) => Number(r.rel_type_uid)).sort()).toEqual([1281, 1384]);
  }, 30000);

  it('drove without times records the episode with no period', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(personUid, 'drove', { vehicleUid });
    const occUid = Number(raw.returnMap?.occurrence);
    expect(occUid).toBeGreaterThan(0);
    createdEntityUids.push(occUid);
    expect(raw.returnMap?.period).toBeUndefined();

    const periodRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 4872',
      [occUid],
    );
    expect(periodRows.length).toBe(0);
  }, 30000);

  it('removeDrivership deprecates the fact; a repeat call is a no-op', async () => {
    if (!servicesReady) return;

    await invokeOn(personUid, 'removeDrivership', { vehicleUid });
    const rows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [personUid, uids.drivership, vehicleUid],
    );
    expect(rows.length).toBe(0);

    // no-op on empty (guard-free for_each over zero rows)
    await invokeOn(personUid, 'removeDrivership', { vehicleUid });

    const driven = await invokeOn(personUid, 'getDrivenVehicles');
    expect(driven.returnMap?.vehicles ?? []).toEqual([]);
  }, 30000);

  it('getDeclaredElements on the negligence-claim kind returns the four 1912-declared elements', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(uids.negligenceClaimKind, 'getDeclaredElements');
    const declared = raw.returnMap?.declared;
    expect(Array.isArray(declared)).toBe(true);
    expect(declared.length).toBe(4);

    const names = await queryFacts(
      'rel_type_uid = 1146 AND lh_object_uid = ANY($1::bigint[])',
      [declared.map(Number)],
    );
    const elementNames = names.map((r) => r.lh_object_name).sort();
    expect(elementNames).toEqual(['breach of duty', 'causation', 'damages', 'duty of care']);
  }, 30000);
});
