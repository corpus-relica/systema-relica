/**
 * The method runtime, wired over the spec file's clone (#1056), for platform
 * tests that run fixture methods (see `defineFixtureMethod` in harness.ts).
 * Built the way the E2E specs have built it by hand: real Postgres + Redis,
 * a real ValidationService, and either a passthrough resolution (invoke
 * returns the interpreter's raw result) plus the real resolver to feed it to.
 */
import type Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { GraphServicePg } from "../../src/graph/graph.service.pg";
import { LinearizationService } from "../../src/linearization/linearization.service";
import { CacheService } from "../../src/cache/cache.service";
import { GellishBaseService } from "../../src/gellish-base/gellish-base.service";
import { UIDService } from "../../src/uid/uid.service";
import { FactService } from "../../src/fact/fact.service";
import { EntityRetrievalService } from "../../src/entity-retrieval/entity-retrieval.service";
import { ValidationService } from "../../src/validation/validation.service";
import { ConceptService } from "../../src/concept/concept.service";
import { TypeDetectorService } from "../../src/method-runtime/resolution/type-detector";
import { GellishToSQLConverter } from "../../src/query/GellishToSQLConverter";
import { QueryResultProcessor } from "../../src/query/query-result-processor.service";
import { QueryService } from "../../src/query/query.service";
import { MethodInterpreterService } from "../../src/method-runtime/dsl/method-interpreter.service";
import { MethodRegistry } from "../../src/method-runtime/method-registry";
import { MethodRuntimeService } from "../../src/method-runtime/method-runtime.service";
import { MethodAuthorService } from "../../src/method-runtime/method-author.service";
import { MethodResolutionService } from "../../src/method-runtime/resolution/method-resolution.service";
import { DeletionEventBus } from "../../src/events/deletion-event-bus.service";
import { ThingChangeBus } from "../../src/events/thing-change-bus.service";

export interface MethodServices {
  graphService: GraphServicePg;
  cacheService: CacheService;
  gellishBaseService: GellishBaseService;
  factService: FactService;
  conceptService: ConceptService;
  registry: MethodRegistry;
  author: MethodAuthorService;
  /** invoke() returns `{ type: 'passthrough', raw }`: the interpreter's result. */
  runtime: MethodRuntimeService;
  /** The resolver production wires in (its entity branch has no PullService). */
  resolution: MethodResolutionService;
  /** The one the runtime renames through (#1262). */
  entityRetrieval: EntityRetrievalService;
}

/** Event buses to wire in, for a spec that listens to what the writes announce. */
export interface MethodServiceBuses {
  deletionEvents?: DeletionEventBus;
  thingChanges?: ThingChangeBus;
}

export async function buildMethodServices(
  redis: Redis,
  { deletionEvents, thingChanges }: MethodServiceBuses = {},
): Promise<MethodServices> {
  const graphService = new GraphServicePg(new ConfigService());
  const linearization = new LinearizationService(graphService, null as any);
  const cacheService = new CacheService(redis, linearization);
  const gellishBaseService = new GellishBaseService(
    graphService,
    cacheService,
    thingChanges,
  );
  (linearization as any).gellishBaseService = gellishBaseService;

  const uidService = new UIDService(graphService);
  await uidService.onModuleInit();

  const conceptService = new ConceptService(
    graphService,
    cacheService,
    gellishBaseService,
    deletionEvents,
  );
  const factService = new FactService(
    graphService,
    gellishBaseService,
    cacheService,
    conceptService,
    uidService,
    null as any,
    { executeQuery: async () => undefined } as any,
    deletionEvents,
    thingChanges,
  );
  withRealValidation(factService);

  const typeDetector = new TypeDetectorService(graphService, cacheService);
  const queryService = new QueryService(
    graphService,
    gellishBaseService,
    new GellishToSQLConverter({} as any),
    new QueryResultProcessor(),
  );
  const registry = new MethodRegistry(graphService);
  const entityRetrieval = new EntityRetrievalService(
    cacheService,
    graphService,
    factService,
    deletionEvents,
    thingChanges,
  );
  const runtime = new MethodRuntimeService(
    registry,
    new MethodInterpreterService(queryService),
    factService,
    gellishBaseService,
    cacheService,
    conceptService,
    graphService,
    { resolve: async (raw: any) => ({ type: "passthrough", raw }) } as any,
    typeDetector,
    entityRetrieval,
  );
  const resolution = new MethodResolutionService(
    { pull: async () => undefined } as any,
    typeDetector,
    cacheService,
    graphService,
  );
  const author = new MethodAuthorService(
    registry,
    factService,
    uidService,
    graphService,
  );

  return {
    graphService,
    cacheService,
    gellishBaseService,
    factService,
    conceptService,
    registry,
    author,
    runtime,
    resolution,
    entityRetrieval,
  };
}

/**
 * Gives `factService` the real ValidationService, built from its own graph,
 * cache and gellish-base services. FactService ↔ ValidationService ↔
 * EntityRetrievalService form a cycle, so a spec builds FactService with
 * `null` for the validator and calls this. Every spec that invokes methods
 * needs it: a real invoke must pass Submit's check (#1266), and a stub
 * that answers only `canPlayRoleP` makes every fact fail it.
 */
export function withRealValidation(
  factService: FactService,
): ValidationService {
  const { graphService, cacheService, gellishBaseService } = factService as any;
  const entityRetrieval = new EntityRetrievalService(
    cacheService,
    graphService,
    factService,
  );
  const validation = new ValidationService(entityRetrieval, gellishBaseService);
  (factService as any).validationService = validation;
  return validation;
}
