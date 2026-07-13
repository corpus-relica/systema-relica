import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodRegistry } from '../../method-registry';
import { MethodRuntimeService } from '../../method-runtime.service';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
import { MethodAuthorService } from '../../method-author.service';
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
 * Graph-borne City methods — E2E (#929 + #938 + #943, city/media tranche)
 *
 * Eight instance methods (2069-wired) on kind 700008 (city). These methods OWN
 * the current/head resolution rules — cron (sightcone #447) and the view layer
 * (sightcone #446/#461) must never reconstruct them. Contracts: sightcone
 * CITY_MEDIA_DESIGN.md §5.
 *
 *   getLandmarks()             → { landmarks: entityUid[] }
 *   getCurrentWeather()        → { currentWeather: stateUid[] }   (excludes 4672-ended)
 *   getHistoricalWeather()     → { weatherStates: stateUid[] }    (1199 supplies ordering)
 *   recordWeather(...)         → { weatherState: stateUid }       (mint-or-transition + full snapshot)
 *   getPopulation()            → { population: aspectUid[] }      (open demographic state's aspect, 0/1)
 *   getPopulationHistory()     → { populations, possessions, anchors }  (see #938 below)
 *   recordPopulation(value, atMs) → { demographicState, population }
 *   getCoordinates()           → { latitude, longitude }          (5025 fact refs — see #943 below)
 *
 * #943 COORDINATES: latitude/longitude are quantified aspects on the city
 * (1727-possessed, 1225 ⊂ library 553060/553059, 5025-valued in signed decimal
 * degrees with uom degree (angle); City Hall reference points, written at FULL
 * precision by direct SQL — addQuantitativeAspect would .toFixed(2) them).
 * getCoordinates returns the 5025 quantification fact refs: lh is the aspect,
 * rh is the value entity whose NAME is the signed decimal string. A city
 * missing a coordinate returns an empty array for that key — consumers (the
 * sightcone weather registry) must skip that city loudly, never poll NaN.
 *
 * #938 STATE ARCHITECTURE: population history = demographic states of the city
 * (5448), each possessing its own resident-population aspect (1727) and
 * anchored by a 4872 period (closed for historical states, open for the
 * current one; period names carry the begin ms: `period·{ms}`). The current
 * population is the aspect of the state with no 4672 ender — NOT a 1393 chain
 * head (the pre-#938 model). Transitions ride changeInto directly (dispatched
 * ON the kind-filtered current state), never transitionTo: transitionTo's
 * terminal-state resolution (`!?1 > 1199 > ?` + first()) is unfiltered by
 * state kind and picks arbitrarily once a city occupies BOTH weather and
 * demographic states (#761 limitation — recordWeather was re-routed in #938
 * for the same reason).
 *
 * The definitions are authored via MethodAuthorService in beforeAll with an
 * update-if-different guard (#859 envelope pattern) and are intentionally LEFT
 * IN THE DB: running this suite IS the deploy/reconcile path. Every #928/#929/
 * #938 mint UID is resolved BY NAME here — after a destructive reseed,
 * re-running the suite re-resolves the fresh UIDs and updates the stale DSL
 * bodies.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */

const CITY_KIND_UID = 700008; // library-stable mount kind
const LAKE_KIND_UID = 700080;

// Library-stable relation/aspect UIDs (seed corpus, same class as 5020/5025)
const CLASSIFICATION_REL = 1225;
const STATE_REL = 5448; // being in state (occupant-first)
const STATE_CHANGE_REL = 1199; // prestate-first: old > 1199 > new
const CAUSE_BEGIN_REL = 4671;
const CAUSE_END_REL = 4672;
const PERIOD_REL = 4872; // occurrence during period (state → period)
const PERIOD_BEGIN_REL = 1384; // period → begin point (point name = epoch ms)
const PERIOD_END_REL = 1281; // period → end point (absent = open period)
const POSSESSION_REL = 1727;
const QUALIFICATION_TARGET_REL = 5020;
const VALUE_REL = 5025;
const LATITUDE_UID = 553060; // library kind ⊂ 550029 angle (#943)
const LONGITUDE_UID = 553059; // library kind ⊂ 550029 angle (#943)
const TEMPERATURE_UID = 550038;
const RELATIVE_HUMIDITY_UID = 550686;
const ATMOSPHERIC_PRESSURE_UID = 552775;
const WIND_SPEED_UID = 553143;
const WIND_DIRECTION_UID = 553777;

/** #928/#929/#938 mint UIDs are dev-DB allocations — resolved by (name, parent). */
interface MintUids {
  havingAsLandmark: number; // ⊂ 4668
  weatherState: number; // ⊂ 790123
  skyCondition: number; // ⊂ 551008
  weatherPhenomenon: number; // ⊂ 551008
  residentPopulation: number; // ⊂ 551004
  weatherChange: number; // ⊂ 192550 (#929 mint)
  apparentTemperature: number; // ⊂ 550038 (#929 mint)
  precipitationAccumulation: number; // ⊂ 551004 (#929 mint)
  demographicState: number; // ⊂ 790123 (#938 mint)
  census: number; // ⊂ 193424 (#938 mint — via-occurrence kind for population transitions)
  uomDegF: number;
  uomPercent: number;
  uomMph: number;
  uomHpa: number;
  uomMm: number;
  uomDegAngle: number;
  uomPersons: number;
}

/**
 * The eight method definitions (single source of truth for #929/#938/#943). returnMap
 * keys and params[].name strings are wire API for sightcone SC1/SC2 — pinned
 * by the assertions below.
 */
const buildMethodSpecs = (
  u: MintUids,
): Array<{
  name: string;
  params: ParamDef[];
  returns: MethodReturnEntry[];
  description: string;
  dsl: string;
}> => [
  {
    name: 'getLandmarks',
    params: [],
    returns: [{ key: 'landmarks', description: 'Landmark entity UIDs of this city (having-as-landmark, city-first)' }],
    description: "Read this city's landmarks through the narrowed 4668 relation (having as landmark).",
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      `let $landmarks = query: $selfRef > ${u.havingAsLandmark} > *`,
      'return:',
      '  landmarks: $landmarks',
    ].join('\n'),
  },
  {
    name: 'getCurrentWeather',
    params: [],
    returns: [{ key: 'currentWeather', description: 'Current weather state UIDs (0/1/N) — weather states not ended by 4672' }],
    description: "Read this city's current weather state(s): weather-state individuals occupied via 5448 whose end has no 4672 cause. Owns the current-state rule — do not reconstruct downstream.",
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $currentWeather = query:',
      `  ?1 > ${CLASSIFICATION_REL} > ${u.weatherState}`,
      `  $selfRef > ${STATE_REL} > ?1`,
      `  !? > ${CAUSE_END_REL} > ?1`,
      'return:',
      '  currentWeather: $currentWeather',
    ].join('\n'),
  },
  {
    name: 'getHistoricalWeather',
    params: [],
    returns: [{ key: 'weatherStates', description: 'All weather state UIDs of this city; the 1199 chain supplies ordering' }],
    description: "Read this city's full weather-state history (all weather states occupied via 5448). Consumers order by walking the 1199 transition chain.",
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $weatherStates = query:',
      `  ?1 > ${CLASSIFICATION_REL} > ${u.weatherState}`,
      `  $selfRef > ${STATE_REL} > ?1`,
      'return:',
      '  weatherStates: $weatherStates',
    ].join('\n'),
  },
  {
    name: 'getPopulation',
    params: [],
    returns: [{ key: 'population', description: "Current resident-population aspect UID: the aspect possessed by the city's open demographic state (state with no 4672 ender); 0/1 array" }],
    description: "Read this city's current resident population: the resident-population aspect possessed (1727) by the city's current demographic state — the demographic state (5448) not ended by any 4672 cause. Owns the current-state rule — do not reconstruct downstream (#938 state architecture; replaces the pre-#938 1393-head model).",
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $population = query:',
      `  ?1 > ${CLASSIFICATION_REL} > ${u.demographicState}`,
      `  $selfRef > ${STATE_REL} > ?1`,
      `  !? > ${CAUSE_END_REL} > ?1`,
      `  ?1 > =${POSSESSION_REL} > ?2`,
      `  ?2 > ${CLASSIFICATION_REL} > ${u.residentPopulation}`,
      'return:',
      '  population: $population',
    ].join('\n'),
  },
  {
    name: 'getPopulationHistory',
    params: [],
    returns: [
      { key: 'populations', description: 'All resident-population aspect UIDs across the demographic-state series (unordered; pair via possessions/anchors)' },
      { key: 'possessions', description: '1727 fact refs (demographic state → population aspect) — join to anchors on the state side' },
      { key: 'anchors', description: '4872 fact refs (demographic state → period); period names carry the begin epoch-ms (`period·{ms}`), open period = current' },
    ],
    description: "Read this city's full population history (#938 state architecture): every demographic state's resident-population aspect, plus the pairing facts — possessions (state→aspect, 1727) and anchors (state→period, 4872). Consumers join the two fact sets on the state and read the x-axis from the period (begin point / name).",
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let [$possessionFacts, $populations] = query:',
      `  ?1 > ${CLASSIFICATION_REL} > ${u.demographicState}`,
      `  $selfRef > ${STATE_REL} > ?1`,
      // =1727 exact: the 1727 cone contains 4800/4872, so an expanded match
      // would sweep the states' period anchors into the aspect results (#896)
      `  ?1 > =${POSSESSION_REL} > ?2`,
      'let [$anchorFacts, $periods] = query:',
      `  ?1 > ${CLASSIFICATION_REL} > ${u.demographicState}`,
      `  $selfRef > ${STATE_REL} > ?1`,
      `  ?1 > ${PERIOD_REL} > ?3`,
      'return:',
      '  populations: $populations',
      '  possessions: $possessionFacts',
      '  anchors: $anchorFacts',
    ].join('\n'),
  },
  {
    name: 'recordPopulation',
    params: [
      { name: 'value', type: 'number', required: true, description: 'Resident population count (persons)' },
      { name: 'atMs', type: 'number', required: true, description: 'Observation timestamp (epoch ms; e.g. decennial census reference date) — begins the new demographic state / times the transition' },
    ],
    returns: [
      { key: 'demographicState', description: 'The newly created demographic state' },
      { key: 'population', description: 'The resident-population aspect attached to the new state' },
    ],
    description: 'Record a population observation (#938): resolves the current demographic state, mints the first state (enterStateAt) or transitions from the current one via changeInto dispatched ON the kind-filtered current state (census occurrence, 1199 + 4671/4672; prior open period closed at atMs), then attaches the quantified resident-population aspect. Owns transition/timing semantics — backfill scripts and cron must not reconstruct them. Uses changeInto (not transitionTo) because transitionTo terminal resolution is kind-unfiltered (#761).',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $currentStates = query:',
      `  ?1 > ${CLASSIFICATION_REL} > ${u.demographicState}`,
      `  $selfRef > ${STATE_REL} > ?1`,
      `  !? > ${CAUSE_END_REL} > ?1`,
      'let $currentState = first($currentStates)',
      'if: $currentState not_exists',
      `  let $newState = invoke: enterStateAt($selfRef, stateKindUid=${u.demographicState}, beginAtMs=$atMs)`,
      'if: $currentState exists',
      `  let { toState: $newState } = invoke: changeInto($currentState, toStateKindUid=${u.demographicState}, viaOccurrenceKindUid=${u.census}, atMs=$atMs)`,
      `let $pop = invoke: addQuantitativeAspect($newState, aspectKindUid=${u.residentPopulation}, valueStr=$value, unit=${u.uomPersons})`,
      'return:',
      '  demographicState: $newState',
      '  population: $pop',
    ].join('\n'),
  },
  {
    name: 'recordWeather',
    params: [
      { name: 'skyQualificationUid', type: 'uid', required: true, description: 'Sky-condition qualification entity (1726 vocabulary of sky condition: clear / partly cloudy / overcast)' },
      { name: 'phenomenaUids', type: 'uid[]', required: true, description: 'Weather-phenomenon qualification entities (1726 vocabulary: fog/drizzle/rain/showers/thunderstorm); may be empty' },
      { name: 'atMs', type: 'number', required: true, description: 'Observation timestamp (epoch ms) — begins the new state / times the transition' },
      { name: 'temperatureF', type: 'number', required: true, description: 'Air temperature, °F' },
      { name: 'apparentTemperatureF', type: 'number', required: true, description: 'Apparent ("feels like") temperature, °F' },
      { name: 'relativeHumidityPct', type: 'number', required: true, description: 'Relative humidity, %' },
      { name: 'windSpeedMph', type: 'number', required: true, description: 'Wind speed, mph' },
      { name: 'windDirectionDeg', type: 'number', required: true, description: 'Wind direction, degrees' },
      { name: 'surfacePressureHpa', type: 'number', required: true, description: 'Surface pressure, hPa' },
      { name: 'precipitationMm', type: 'number', required: true, description: 'Precipitation accumulation, mm' },
    ],
    returns: [{ key: 'weatherState', description: 'The newly created weather state carrying the complete aspect snapshot' }],
    description: 'Record a complete weather observation: resolves the current weather state, mints the first state (enterStateAt) or transitions from the current one via changeInto dispatched ON the kind-filtered current state (weather-change occurrence, 1199 + 4671/4672), then attaches the full aspect snapshot (sky condition, 0..N phenomena, 7 quantified values). One complete snapshot per invocation. Owns transition/timing semantics — cron must not reconstruct them. Uses changeInto (not transitionTo) so weather transitions stay kind-local when the city also occupies demographic states (#938).',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $currentStates = query:',
      `  ?1 > ${CLASSIFICATION_REL} > ${u.weatherState}`,
      `  $selfRef > ${STATE_REL} > ?1`,
      `  !? > ${CAUSE_END_REL} > ?1`,
      'let $currentState = first($currentStates)',
      'if: $currentState not_exists',
      `  let $newState = invoke: enterStateAt($selfRef, stateKindUid=${u.weatherState}, beginAtMs=$atMs)`,
      'if: $currentState exists',
      `  let { toState: $newState } = invoke: changeInto($currentState, toStateKindUid=${u.weatherState}, viaOccurrenceKindUid=${u.weatherChange}, atMs=$atMs)`,
      `let $sky = invoke: addQualifiedAspect($newState, aspectKindUid=${u.skyCondition}, qualificationUid=$skyQualificationUid)`,
      'for_each $p in $phenomenaUids:',
      `  let $ph = invoke: addQualifiedAspect($newState, aspectKindUid=${u.weatherPhenomenon}, qualificationUid=$p)`,
      `let $t = invoke: addQuantitativeAspect($newState, aspectKindUid=${TEMPERATURE_UID}, valueStr=$temperatureF, unit=${u.uomDegF})`,
      `let $at = invoke: addQuantitativeAspect($newState, aspectKindUid=${u.apparentTemperature}, valueStr=$apparentTemperatureF, unit=${u.uomDegF})`,
      `let $rh = invoke: addQuantitativeAspect($newState, aspectKindUid=${RELATIVE_HUMIDITY_UID}, valueStr=$relativeHumidityPct, unit=${u.uomPercent})`,
      `let $ws = invoke: addQuantitativeAspect($newState, aspectKindUid=${WIND_SPEED_UID}, valueStr=$windSpeedMph, unit=${u.uomMph})`,
      `let $wd = invoke: addQuantitativeAspect($newState, aspectKindUid=${WIND_DIRECTION_UID}, valueStr=$windDirectionDeg, unit=${u.uomDegAngle})`,
      `let $sp = invoke: addQuantitativeAspect($newState, aspectKindUid=${ATMOSPHERIC_PRESSURE_UID}, valueStr=$surfacePressureHpa, unit=${u.uomHpa})`,
      `let $pr = invoke: addQuantitativeAspect($newState, aspectKindUid=${u.precipitationAccumulation}, valueStr=$precipitationMm, unit=${u.uomMm})`,
      'return:',
      '  weatherState: $newState',
    ].join('\n'),
  },
  {
    name: 'getCoordinates',
    params: [],
    returns: [
      { key: 'latitude', description: 'Latitude 5025 quantification fact ref (0/1): lh = the latitude aspect, rh = the value entity whose name is the signed decimal degrees; uom degree (angle)' },
      { key: 'longitude', description: 'Longitude 5025 quantification fact ref (0/1): lh = the longitude aspect, rh = the value entity whose name is the signed decimal degrees; uom degree (angle)' },
    ],
    description: "Read this city's geographic coordinates (#943): the 5025 quantification facts of its latitude/longitude aspects (1727-possessed, 1225 ⊂ 553060/553059; City Hall reference points, signed decimal degrees at full precision, uom degree (angle)). Fact-ref currency: lh is the aspect, rh the value — Number(rh.name) is the coordinate. A city missing a coordinate returns an empty array for that key; consumers must skip it loudly, never poll NaN.",
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let [$latFacts, $latValues] = query:',
      // =1727 exact: the 1727 cone contains 4800/4872 (#938) — insurance here
      // (cities carry no direct temporal anchors today), load-bearing tomorrow
      `  $selfRef > =${POSSESSION_REL} > ?1`,
      `  ?1 > ${CLASSIFICATION_REL} > ${LATITUDE_UID}`,
      `  ?1 > =${VALUE_REL} > ?2`,
      'let [$lonFacts, $lonValues] = query:',
      `  $selfRef > =${POSSESSION_REL} > ?1`,
      `  ?1 > ${CLASSIFICATION_REL} > ${LONGITUDE_UID}`,
      `  ?1 > =${VALUE_REL} > ?2`,
      'return:',
      '  latitude: $latFacts',
      '  longitude: $lonFacts',
    ].join('\n'),
  },
];

describe('Graph-borne City methods — E2E (#929)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;
  let authorService: MethodAuthorService;
  let servicesReady = false;

  let collectionUid: number;
  let uids: MintUids;
  let methodSpecs: ReturnType<typeof buildMethodSpecs>;

  // Qualification vocabulary (resolved by name via 1726)
  let clearUid: number;
  let partlyCloudyUid: number;
  let fogUid: number;
  let drizzleUid: number;

  // Fixture individuals
  let cityUid: number;
  let landmarkUid: number;
  let weatherState1: number;
  let weatherState2: number;
  let popState1: number;
  let popState2: number;
  let popState3: number;
  let popAspect1: number;
  let popAspect2: number;
  let popAspect3: number;

  const T1 = Date.UTC(2026, 6, 1, 12, 0, 0);
  const T2 = Date.UTC(2026, 6, 1, 18, 30, 0);

  // Unique quantitative values so findOrNew interning creates fresh value
  // entities (cleanup safety — their 1726 facts arrive via createdFacts).
  const vSeed = Date.now() % 100000;

  // Population observations (#938): REAL historical dates prove negative-epoch
  // handling (pre-1970 census timestamps in the backfill). The per-run offset
  // keeps the interned time points DISJOINT from any live census points, so
  // afterAll cleanup can never delete a point shared with real city data.
  const P_OFFSET = (vSeed + 1) * 1000;
  const P1_MS = Date.UTC(1950, 3, 1) + P_OFFSET; // negative epoch
  const P2_MS = Date.UTC(1960, 3, 1) + P_OFFSET; // negative epoch
  const P3_MS = Date.UTC(1970, 3, 1) + P_OFFSET;
  const POP1 = Number(`${vSeed}31`);
  const POP2 = Number(`${vSeed}32`);
  const POP3 = Number(`${vSeed}33`);
  const OBS1 = {
    temperatureF: Number(`${vSeed}.11`),
    apparentTemperatureF: Number(`${vSeed}.12`),
    relativeHumidityPct: Number(`${vSeed}.13`),
    windSpeedMph: Number(`${vSeed}.14`),
    windDirectionDeg: Number(`${vSeed}.15`),
    surfacePressureHpa: Number(`${vSeed}.16`),
    precipitationMm: Number(`${vSeed}.17`),
  };
  const OBS2 = {
    temperatureF: Number(`${vSeed}.21`),
    apparentTemperatureF: Number(`${vSeed}.22`),
    relativeHumidityPct: Number(`${vSeed}.23`),
    windSpeedMph: Number(`${vSeed}.24`),
    windDirectionDeg: Number(`${vSeed}.25`),
    surfacePressureHpa: Number(`${vSeed}.26`),
    precipitationMm: Number(`${vSeed}.27`),
  };

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const suffix = `city929_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return res.rows;
  };

  const resolveKind = async (name: string, parentUid: number): Promise<number> => {
    const res = await pgPool.query(
      `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1146 AND lh_object_name = $1 AND rh_object_uid = $2 LIMIT 1`,
      [name, parentUid],
    );
    if (res.rows.length === 0) throw new Error(`kind not seeded: "${name}" ⊂ ${parentUid} (run #928/#929 mint scripts)`);
    return Number(res.rows[0].lh_object_uid);
  };

  const resolveQualification = async (name: string, aspectKindUid: number): Promise<number> => {
    const res = await pgPool.query(
      `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1726 AND lh_object_name = $1 AND rh_object_uid = $2 LIMIT 1`,
      [name, aspectKindUid],
    );
    if (res.rows.length === 0) throw new Error(`qualification not seeded: "${name}" (1726 → ${aspectKindUid})`);
    return Number(res.rows[0].lh_object_uid);
  };

  const createFact = async (
    lhUid: number, lhName: string, relUid: number, relName: string, rhUid: number, rhName: string,
  ): Promise<number> => {
    const factUid = (await uidService.reserveFactUID(1))[0];
    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [factUid, lhUid, lhName, relUid, relName, rhUid, rhName, collectionUid],
    );
    await redis.sadd(`rlc:entity:${lhUid}:facts`, String(factUid));
    createdFactUids.push(factUid);
    return factUid;
  };

  const createIndividual = async (kindUid: number, kindName: string, name: string): Promise<number> => {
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

  /** Author-or-update on 700008 (update-if-different, #859 envelope pattern). */
  const ensureMethod = async (spec: ReturnType<typeof buildMethodSpecs>[number]): Promise<void> => {
    const existing = await registry.lookup(CITY_KIND_UID, spec.name);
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
      CITY_KIND_UID,
      spec.params,
      spec.dsl,
      spec.returns,
      spec.description,
      false, // instance-dispatched (2069-wired)
    );
  };

  const invokeOn = async (
    entityUid: number,
    methodName: string,
    params: Record<string, unknown> = {},
  ): Promise<any> => {
    const result: ResolvedResult = await runtime.invoke(entityUid, methodName, params, [collectionUid]);
    const raw = unwrap(result);
    if (raw?.createdFacts?.length) createdFactUids.push(...raw.createdFacts.map(Number));
    return raw;
  };

  const aspectsOf = async (stateUid: number): Promise<Map<number, { aspectUid: number; kindUid: number }>> => {
    // aspect → (its 1225 kind) for every 1727 possession of the state
    const possessions = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [stateUid, POSSESSION_REL]);
    const out = new Map<number, { aspectUid: number; kindUid: number }>();
    for (const p of possessions) {
      const aspectUid = Number(p.rh_object_uid);
      const cls = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [aspectUid, CLASSIFICATION_REL]);
      out.set(aspectUid, { aspectUid, kindUid: cls.length ? Number(cls[0].rh_object_uid) : 0 });
    }
    return out;
  };

  const quantValue = async (
    stateAspects: Map<number, { aspectUid: number; kindUid: number }>,
    kindUid: number,
  ): Promise<{ value: string; uomUid: number } | null> => {
    const aspect = [...stateAspects.values()].find((a) => a.kindUid === kindUid);
    if (!aspect) return null;
    const valFacts = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [aspect.aspectUid, VALUE_REL]);
    if (valFacts.length !== 1) return null;
    return { value: String(valFacts[0].rh_object_name), uomUid: Number(valFacts[0].uom_uid) };
  };

  beforeAll(async () => {
    pgPool = new Pool({ host: 'localhost', port: 5432, user: 'postgres', password: 'password', database: 'postgres' });
    redis = new Redis({ host: 'localhost', port: 6379, password: 'redis', lazyConnect: true });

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

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      console.warn('Skipping E2E: no collection found.');
      return;
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    try {
      const configService = new ConfigService();
      graphService = new GraphServicePg(configService);
      await graphService.execQuery('SELECT 1');

      const linearizationService = new LinearizationService(graphService, null as any);
      cacheService = new CacheService(redis, linearizationService);
      const gellishBaseService = new GellishBaseService(graphService, cacheService);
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
        resolve: async (raw: any): Promise<ResolvedResult> => ({ type: 'passthrough', raw }),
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
      // Resolve every mint UID by name (#928 + #929 — reseed-tolerant).
      // ----------------------------------------------------------------
      uids = {
        havingAsLandmark: await resolveKind('having as landmark', 4668),
        weatherState: await resolveKind('weather state', 790123),
        skyCondition: await resolveKind('sky condition', 551008),
        weatherPhenomenon: await resolveKind('weather phenomenon', 551008),
        residentPopulation: await resolveKind('resident population', 551004),
        weatherChange: await resolveKind('weather change', 192550),
        apparentTemperature: await resolveKind('apparent temperature', TEMPERATURE_UID),
        precipitationAccumulation: await resolveKind('precipitation accumulation', 551004),
        demographicState: await resolveKind('demographic state', 790123),
        census: await resolveKind('census', 193424),
        uomDegF: await resolveKind('degree Fahrenheit', 5467),
        uomPercent: await resolveKind('percent', 5467),
        uomMph: await resolveKind('mile per hour', 5467),
        uomHpa: await resolveKind('hectopascal', 5467),
        uomMm: await resolveKind('millimetre', 5467),
        uomDegAngle: await resolveKind('degree (angle)', 5467),
        uomPersons: await resolveKind('persons', 5467),
      };
      clearUid = await resolveQualification('clear', uids.skyCondition);
      partlyCloudyUid = await resolveQualification('partly cloudy', uids.skyCondition);
      fogUid = await resolveQualification('fog', uids.weatherPhenomenon);
      drizzleUid = await resolveQualification('drizzle', uids.weatherPhenomenon);

      // The state/aspect write primitives the record methods compose must exist
      const primitiveLookups = await Promise.all([
        registry.lookup(730044, 'enterStateAt'),
        registry.lookup(790123, 'changeInto'),
      ]);
      if (primitiveLookups.some((d) => !d)) {
        console.warn('Skipping E2E: state write primitives not found in graph.');
        return;
      }

      // ----------------------------------------------------------------
      // Author the six City methods on 700008 (idempotent, left in DB —
      // the definitions ARE the deliverable).
      // ----------------------------------------------------------------
      methodSpecs = buildMethodSpecs(uids);
      for (const spec of methodSpecs) {
        await ensureMethod(spec);
      }

      // ----------------------------------------------------------------
      // Fixture: a throwaway city with one landmark. Weather states AND
      // demographic states are created BY recordWeather/recordPopulation
      // in the tests (both write paths are themselves under test — #938).
      // ----------------------------------------------------------------
      cityUid = await createIndividual(CITY_KIND_UID, 'city', uniqueName('TestCity'));
      landmarkUid = await createIndividual(LAKE_KIND_UID, 'lake', uniqueName('TestLake'));
      await createFact(
        cityUid, uniqueName('TestCity'),
        uids.havingAsLandmark, 'having as landmark',
        landmarkUid, uniqueName('TestLake'),
      );

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: setup failed.', (err as Error).message);
    }
  }, 120000);

  afterAll(async () => {
    if (pgPool) {
      if (createdFactUids.length > 0) {
        try {
          await pgPool.query(`DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`, [createdFactUids]);
        } catch { /* ignore */ }
      }
      for (const uid of createdEntityUids) {
        try {
          await pgPool.query(`DELETE FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1`, [uid]);
        } catch { /* ignore */ }
        if (redis) {
          try {
            await redis.del(`rlc:entity:${uid}:subtypes`);
            await redis.del(`rlc:entity:${uid}:lineage`);
            await redis.del(`rlc:entity:${uid}:facts`);
          } catch { /* ignore */ }
        }
      }
      await pgPool.end();
    }
    if (redis) redis.disconnect();
  });

  const itIfReady = (name: string, fn: () => Promise<void>, timeout?: number) =>
    it(name, async () => {
      if (!servicesReady) {
        console.warn(`skipped (services not ready): ${name}`);
        return;
      }
      await fn();
    }, timeout ?? 30000);

  // ==================================================================
  // Authoring / registry
  // ==================================================================

  itIfReady('authors all eight methods on 700008, exactly once each', async () => {
    for (const spec of buildMethodSpecs(uids)) {
      const def = await registry.lookup(CITY_KIND_UID, spec.name);
      expect(def).toBeTruthy();
      expect(def!.definition).toBe(spec.dsl);
      // exactly one definition row per name (defineMethod has no dedupe)
      const rows = await queryFacts(
        `rel_type_uid = 1225 AND lh_object_name = $1 AND rh_object_name = 'Relica method definition'`,
        [spec.name],
      );
      expect(rows.length).toBe(1);
    }
  });

  itIfReady('ensureMethod is idempotent (re-run authors nothing new)', async () => {
    for (const spec of buildMethodSpecs(uids)) {
      await ensureMethod(spec);
      const rows = await queryFacts(
        `rel_type_uid = 1225 AND lh_object_name = $1 AND rh_object_name = 'Relica method definition'`,
        [spec.name],
      );
      expect(rows.length).toBe(1);
    }
  });

  // ==================================================================
  // Read methods (Task 3)
  // ==================================================================

  itIfReady('getLandmarks returns the city landmarks', async () => {
    const r = await invokeOn(cityUid, 'getLandmarks');
    expect(r.returnMap?.landmarks).toEqual([landmarkUid]);
  });

  // ==================================================================
  // getCoordinates — #943 graph-borne registry
  // ==================================================================

  itIfReady('getCoordinates returns full-precision City Hall coordinates for the seeded cities', async () => {
    // Values are the wire contract with sightcone's city-registry.ts (#458) —
    // byte-identical strings, NOT toBeCloseTo: full precision IS the point (#943).
    const SEEDED = [
      { name: 'Oakland', lat: '37.8044', lon: '-122.2712' },
      { name: 'San Francisco', lat: '37.7793', lon: '-122.4193' },
      { name: 'Berkeley', lat: '37.8697', lon: '-122.2728' },
    ];
    for (const city of SEEDED) {
      const rows = await queryFacts(
        'rel_type_uid = 1225 AND lh_object_name = $1 AND rh_object_uid = $2',
        [city.name, CITY_KIND_UID],
      );
      expect(rows.length).toBe(1); // seeded city individual (#928)
      const uid = Number(rows[0].lh_object_uid);

      // Scope to the CITY's collection (the harness collectionUid is an
      // arbitrary first row and may not see the #943 coordinate facts).
      const cityCollection = Number(rows[0].collection_uid);
      const result: ResolvedResult = await runtime.invoke(uid, 'getCoordinates', {}, [cityCollection]);
      const r = unwrap(result);
      const latFacts = (r.returnMap?.latitude ?? []).map(Number);
      const lonFacts = (r.returnMap?.longitude ?? []).map(Number);
      expect(latFacts.length).toBe(1);
      expect(lonFacts.length).toBe(1);

      const [latRow] = await queryFacts('fact_uid = $1', [latFacts[0]]);
      expect(Number(latRow.rel_type_uid)).toBe(VALUE_REL);
      expect(String(latRow.rh_object_name)).toBe(city.lat);
      expect(Number(latRow.uom_uid)).toBe(uids.uomDegAngle);
      const latCls = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [Number(latRow.lh_object_uid), CLASSIFICATION_REL]);
      expect(latCls.map((f) => Number(f.rh_object_uid))).toContain(LATITUDE_UID);

      const [lonRow] = await queryFacts('fact_uid = $1', [lonFacts[0]]);
      expect(Number(lonRow.rel_type_uid)).toBe(VALUE_REL);
      expect(String(lonRow.rh_object_name)).toBe(city.lon);
      expect(Number(lonRow.uom_uid)).toBe(uids.uomDegAngle);
      const lonCls = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [Number(lonRow.lh_object_uid), CLASSIFICATION_REL]);
      expect(lonCls.map((f) => Number(f.rh_object_uid))).toContain(LONGITUDE_UID);
    }
  }, 60000);

  itIfReady('getCoordinates is empty on a city without coordinates (skip-loudly contract)', async () => {
    const r = await invokeOn(cityUid, 'getCoordinates');
    expect(r.returnMap?.latitude ?? []).toEqual([]);
    expect(r.returnMap?.longitude ?? []).toEqual([]);
  });

  itIfReady('population readers are empty before any record', async () => {
    const head = await invokeOn(cityUid, 'getPopulation');
    expect(head.returnMap?.population ?? []).toEqual([]);
    const hist = await invokeOn(cityUid, 'getPopulationHistory');
    expect(hist.returnMap?.populations ?? []).toEqual([]);
    expect(hist.returnMap?.possessions ?? []).toEqual([]);
    expect(hist.returnMap?.anchors ?? []).toEqual([]);
  });

  // ==================================================================
  // recordPopulation — #938 state architecture
  // ==================================================================

  itIfReady('recordPopulation mints the first demographic state with an open period (negative epoch)', async () => {
    const r = await invokeOn(cityUid, 'recordPopulation', { value: POP1, atMs: P1_MS });
    popState1 = Number(r.returnMap?.demographicState);
    popAspect1 = Number(r.returnMap?.population);
    expect(popState1).toBeGreaterThan(0);
    expect(popAspect1).toBeGreaterThan(0);
    createdEntityUids.push(popState1, popAspect1);

    // occupancy + classification
    const occ = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3', [cityUid, STATE_REL, popState1]);
    expect(occ.length).toBe(1);
    const cls = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [popState1, CLASSIFICATION_REL]);
    expect(cls.map((f) => Number(f.rh_object_uid))).toContain(uids.demographicState);

    // the quantified aspect hangs on the STATE, not the city (#938)
    const aspects = await aspectsOf(popState1);
    expect(aspects.size).toBe(1);
    const q = await quantValue(aspects, uids.residentPopulation);
    expect(q).toBeTruthy();
    expect(Number(q!.value)).toBe(POP1);
    expect(q!.uomUid).toBe(uids.uomPersons);
    const direct = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3', [cityUid, POSSESSION_REL, popAspect1]);
    expect(direct.length).toBe(0);

    // open 4872 period anchored at P1_MS (name carries the begin ms; no 1281 end)
    const anchor = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [popState1, PERIOD_REL]);
    expect(anchor.length).toBe(1);
    const periodUid = Number(anchor[0].rh_object_uid);
    createdEntityUids.push(periodUid);
    expect(String(anchor[0].rh_object_name)).toBe(`period·${P1_MS}`);
    const begin = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [periodUid, PERIOD_BEGIN_REL]);
    expect(begin.length).toBe(1);
    const end = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [periodUid, PERIOD_END_REL]);
    expect(end.length).toBe(0);

    // reader: the new aspect is current
    const head = await invokeOn(cityUid, 'getPopulation');
    expect(head.returnMap?.population).toEqual([popAspect1]);
  }, 60000);

  itIfReady('recordPopulation transitions via a census occurrence, closes the prior period on an interned point', async () => {
    const r = await invokeOn(cityUid, 'recordPopulation', { value: POP2, atMs: P2_MS });
    popState2 = Number(r.returnMap?.demographicState);
    popAspect2 = Number(r.returnMap?.population);
    expect(popState2).toBeGreaterThan(0);
    expect(popState2).not.toBe(popState1);
    createdEntityUids.push(popState2, popAspect2);

    // transition wiring: old > 1199 > new; ONE census occurrence 4672-ends old, 4671-begins new
    const chain = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3', [popState1, STATE_CHANGE_REL, popState2]);
    expect(chain.length).toBe(1);
    const endCause = await queryFacts('rel_type_uid = $1 AND rh_object_uid = $2', [CAUSE_END_REL, popState1]);
    expect(endCause.length).toBe(1);
    const beginCause = await queryFacts('rel_type_uid = $1 AND rh_object_uid = $2', [CAUSE_BEGIN_REL, popState2]);
    expect(beginCause.length).toBe(1);
    expect(Number(endCause[0].lh_object_uid)).toBe(Number(beginCause[0].lh_object_uid));
    const occUid = Number(endCause[0].lh_object_uid);
    createdEntityUids.push(occUid);
    const occCls = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [occUid, CLASSIFICATION_REL]);
    expect(occCls.map((f) => Number(f.rh_object_uid))).toContain(uids.census);

    // prior period closed at P2_MS on the SAME interned point the new period begins on
    const anchor1 = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [popState1, PERIOD_REL]);
    const period1 = Number(anchor1[0].rh_object_uid);
    const end1 = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [period1, PERIOD_END_REL]);
    expect(end1.length).toBe(1);
    const anchor2 = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [popState2, PERIOD_REL]);
    expect(anchor2.length).toBe(1);
    const period2 = Number(anchor2[0].rh_object_uid);
    createdEntityUids.push(period2);
    expect(String(anchor2[0].rh_object_name)).toBe(`period·${P2_MS}`);
    const begin2 = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [period2, PERIOD_BEGIN_REL]);
    expect(begin2.length).toBe(1);
    expect(Number(end1[0].rh_object_uid)).toBe(Number(begin2[0].rh_object_uid)); // findOrCreatePoint interning
    const end2 = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [period2, PERIOD_END_REL]);
    expect(end2.length).toBe(0);

    // readers: head moves; history returns both aspects + pairing fact-refs
    const head = await invokeOn(cityUid, 'getPopulation');
    expect(head.returnMap?.population).toEqual([popAspect2]);
    const hist = await invokeOn(cityUid, 'getPopulationHistory');
    expect([...(hist.returnMap?.populations ?? [])].sort()).toEqual([popAspect1, popAspect2].sort());
    const possessions = (hist.returnMap?.possessions ?? []).map(Number);
    const anchors = (hist.returnMap?.anchors ?? []).map(Number);
    expect(possessions.length).toBe(2);
    expect(anchors.length).toBe(2);
    const possRows = await queryFacts('fact_uid = ANY($1::bigint[])', [possessions]);
    const possMap = new Map(possRows.map((f) => [Number(f.lh_object_uid), Number(f.rh_object_uid)]));
    expect(possMap.get(popState1)).toBe(popAspect1);
    expect(possMap.get(popState2)).toBe(popAspect2);
    const anchorRows = await queryFacts('fact_uid = ANY($1::bigint[])', [anchors]);
    const anchorMap = new Map(anchorRows.map((f) => [Number(f.lh_object_uid), Number(f.rh_object_uid)]));
    expect(anchorMap.get(popState1)).toBe(period1);
    expect(anchorMap.get(popState2)).toBe(period2);
  }, 60000);

  itIfReady('weather readers are empty before any record (and blind to demographic states)', async () => {
    const cur = await invokeOn(cityUid, 'getCurrentWeather');
    expect(cur.returnMap?.currentWeather ?? []).toEqual([]);
    const hist = await invokeOn(cityUid, 'getHistoricalWeather');
    expect(hist.returnMap?.weatherStates ?? []).toEqual([]);
  });

  // ==================================================================
  // recordWeather — mint branch (Task 5) + current semantics (Task 4)
  // ==================================================================

  itIfReady('recordWeather mints the first weather state with the complete snapshot (empty phenomena)', async () => {
    const r = await invokeOn(cityUid, 'recordWeather', {
      skyQualificationUid: clearUid,
      phenomenaUids: [],
      atMs: T1,
      ...OBS1,
    });
    weatherState1 = Number(r.returnMap?.weatherState);
    expect(weatherState1).toBeGreaterThan(0);
    createdEntityUids.push(weatherState1);

    // occupancy + classification
    const occ = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3', [cityUid, STATE_REL, weatherState1]);
    expect(occ.length).toBe(1);
    const cls = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [weatherState1, CLASSIFICATION_REL]);
    expect(cls.map((f) => Number(f.rh_object_uid))).toContain(uids.weatherState);

    // complete snapshot: 1 sky + 0 phenomena + 7 quantified = 8 aspects
    const aspects = await aspectsOf(weatherState1);
    expect(aspects.size).toBe(8);
    const kinds = [...aspects.values()].map((a) => a.kindUid);
    expect(kinds).toContain(uids.skyCondition);
    expect(kinds.filter((k) => k === uids.weatherPhenomenon).length).toBe(0);

    // sky qualification target
    const skyAspect = [...aspects.values()].find((a) => a.kindUid === uids.skyCondition)!;
    const skyQual = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [skyAspect.aspectUid, QUALIFICATION_TARGET_REL]);
    expect(Number(skyQual[0].rh_object_uid)).toBe(clearUid);

    // all 7 quantified values with correct UOMs
    const expectQuant = async (kindUid: number, value: number, uomUid: number) => {
      const q = await quantValue(aspects, kindUid);
      expect(q).toBeTruthy();
      expect(Number(q!.value)).toBeCloseTo(value, 2);
      expect(q!.uomUid).toBe(uomUid);
    };
    await expectQuant(TEMPERATURE_UID, OBS1.temperatureF, uids.uomDegF);
    await expectQuant(uids.apparentTemperature, OBS1.apparentTemperatureF, uids.uomDegF);
    await expectQuant(RELATIVE_HUMIDITY_UID, OBS1.relativeHumidityPct, uids.uomPercent);
    await expectQuant(WIND_SPEED_UID, OBS1.windSpeedMph, uids.uomMph);
    await expectQuant(WIND_DIRECTION_UID, OBS1.windDirectionDeg, uids.uomDegAngle);
    await expectQuant(ATMOSPHERIC_PRESSURE_UID, OBS1.surfacePressureHpa, uids.uomHpa);
    await expectQuant(uids.precipitationAccumulation, OBS1.precipitationMm, uids.uomMm);

    // now current
    const cur = await invokeOn(cityUid, 'getCurrentWeather');
    expect(cur.returnMap?.currentWeather).toEqual([weatherState1]);
  }, 60000);

  itIfReady('recordWeather transitions from the current state (1199 + 4671/4672) and re-snapshots (2 phenomena)', async () => {
    const r = await invokeOn(cityUid, 'recordWeather', {
      skyQualificationUid: partlyCloudyUid,
      phenomenaUids: [fogUid, drizzleUid],
      atMs: T2,
      ...OBS2,
    });
    weatherState2 = Number(r.returnMap?.weatherState);
    expect(weatherState2).toBeGreaterThan(0);
    expect(weatherState2).not.toBe(weatherState1);
    createdEntityUids.push(weatherState2);

    // transition wiring: old > 1199 > new
    const chain = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3', [weatherState1, STATE_CHANGE_REL, weatherState2]);
    expect(chain.length).toBe(1);

    // one weather-change occurrence causes end of old (4672) and begin of new (4671)
    const endCause = await queryFacts('rel_type_uid = $1 AND rh_object_uid = $2', [CAUSE_END_REL, weatherState1]);
    expect(endCause.length).toBe(1);
    const beginCause = await queryFacts('rel_type_uid = $1 AND rh_object_uid = $2', [CAUSE_BEGIN_REL, weatherState2]);
    expect(beginCause.length).toBe(1);
    expect(Number(endCause[0].lh_object_uid)).toBe(Number(beginCause[0].lh_object_uid));
    const occUid = Number(endCause[0].lh_object_uid);
    createdEntityUids.push(occUid);
    const occCls = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [occUid, CLASSIFICATION_REL]);
    expect(occCls.map((f) => Number(f.rh_object_uid))).toContain(uids.weatherChange);

    // full snapshot on the NEW state: 1 sky + 2 phenomena + 7 quantified = 10
    const aspects = await aspectsOf(weatherState2);
    expect(aspects.size).toBe(10);
    const phenomAspects = [...aspects.values()].filter((a) => a.kindUid === uids.weatherPhenomenon);
    expect(phenomAspects.length).toBe(2);
    const phenomTargets: number[] = [];
    for (const pa of phenomAspects) {
      const q = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [pa.aspectUid, QUALIFICATION_TARGET_REL]);
      phenomTargets.push(Number(q[0].rh_object_uid));
    }
    expect(phenomTargets.sort()).toEqual([fogUid, drizzleUid].sort());

    // fresh quantitative values on the new state (per-invocation completeness)
    const t = await quantValue(aspects, TEMPERATURE_UID);
    expect(Number(t!.value)).toBeCloseTo(OBS2.temperatureF, 2);
  }, 60000);

  itIfReady('current/head semantics: ended state excluded, history keeps both, 1199 supplies ordering', async () => {
    const cur = await invokeOn(cityUid, 'getCurrentWeather');
    expect(cur.returnMap?.currentWeather).toEqual([weatherState2]);

    const hist = await invokeOn(cityUid, 'getHistoricalWeather');
    expect([...(hist.returnMap?.weatherStates ?? [])].sort()).toEqual([weatherState1, weatherState2].sort());

    // ordering is recoverable from the 1199 chain
    const chain = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [weatherState1, STATE_CHANGE_REL]);
    expect(chain.map((f) => Number(f.rh_object_uid))).toEqual([weatherState2]);
  });

  // ==================================================================
  // Series coexistence (#938 — the reason both record methods ride
  // changeInto instead of transitionTo)
  // ==================================================================

  itIfReady('series coexist: population transition stays kind-local with live weather states present', async () => {
    // The city now occupies BOTH series: weatherState2 (current) + popState2 (current).
    const r = await invokeOn(cityUid, 'recordPopulation', { value: POP3, atMs: P3_MS });
    popState3 = Number(r.returnMap?.demographicState);
    popAspect3 = Number(r.returnMap?.population);
    expect(popState3).toBeGreaterThan(0);
    createdEntityUids.push(popState3, popAspect3);
    const anchor3 = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [popState3, PERIOD_REL]);
    if (anchor3.length) createdEntityUids.push(Number(anchor3[0].rh_object_uid));

    // the population chain extended from popState2 — NOT from a weather state
    const chain = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3', [popState2, STATE_CHANGE_REL, popState3]);
    expect(chain.length).toBe(1);
    const intoPop3 = await queryFacts('rel_type_uid = $1 AND rh_object_uid = $2', [STATE_CHANGE_REL, popState3]);
    expect(intoPop3.length).toBe(1);

    // a census occurrence ended popState2; the current weather state is untouched
    const endCause = await queryFacts('rel_type_uid = $1 AND rh_object_uid = $2', [CAUSE_END_REL, popState2]);
    expect(endCause.length).toBe(1);
    createdEntityUids.push(Number(endCause[0].lh_object_uid));
    const wEnd = await queryFacts('rel_type_uid = $1 AND rh_object_uid = $2', [CAUSE_END_REL, weatherState2]);
    expect(wEnd.length).toBe(0);

    // readers stay series-local in both directions
    const curW = await invokeOn(cityUid, 'getCurrentWeather');
    expect(curW.returnMap?.currentWeather).toEqual([weatherState2]);
    const head = await invokeOn(cityUid, 'getPopulation');
    expect(head.returnMap?.population).toEqual([popAspect3]);
    const hist = await invokeOn(cityUid, 'getPopulationHistory');
    expect([...(hist.returnMap?.populations ?? [])].sort()).toEqual(
      [popAspect1, popAspect2, popAspect3].sort(),
    );
  }, 60000);
});
