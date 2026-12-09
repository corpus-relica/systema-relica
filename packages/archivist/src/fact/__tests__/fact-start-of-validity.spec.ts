import { Test, TestingModule } from "@nestjs/testing";
import { FactService } from "../fact.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { CacheService } from "../../cache/cache.service";
import { UIDService } from "../../uid/uid.service";
import { QueryService } from "../../query/query.service";
import { EntityService } from "../../entity/entity.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { ValidationService } from "../../validation/validation.service";
import { Uid } from "@relica/types";

/**
 * #1451: a new fact's start of validity (`effective_from`, Gellish column 9)
 * is the one its writer states; otherwise a new 1146 or 1726 starts now and
 * every other fact gets none (never the clock). `latest_update` keeps the
 * write time. Read from the INSERT params: effective_from is index 29,
 * latest_update 30, on every create path.
 */
const EFFECTIVE_FROM = 29;
const LATEST_UPDATE = 30;
const COLLECTION = "500";
const STATED = "1999-05-04T00:00:00.000Z";
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

describe("FactService creates — start of validity (#1451)", () => {
  let factService: FactService;
  let client: { query: jest.Mock; release: jest.Mock };
  let graphService: {
    getClient: jest.Mock;
    execQuery: jest.Mock;
    execWriteQuery: jest.Mock;
  };

  const draft = (rel_type_uid: Uid, extra: Record<string, any> = {}) => ({
    lh_object_uid: "1001",
    lh_object_name: "thing",
    rel_type_uid,
    rel_type_name: "relation",
    rh_object_uid: "1002",
    rh_object_name: "other thing",
    collection_uid: COLLECTION,
    ...extra,
  });

  /** The INSERT params of the batch create (one client.query per fact). */
  const batchParams = () =>
    client.query.mock.calls
      .filter(([sql]) => String(sql).includes("INSERT"))
      .map(([, params]) => params);

  /** The INSERT params of the single create and relateByTriple. */
  const writeParams = () =>
    graphService.execWriteQuery.mock.calls
      .filter(([, params]) => Array.isArray(params) && params.length > 20)
      .map(([, params]) => params);

  const createVia = {
    submitBinaryFact: async (fact: Record<string, any>) => {
      await factService.submitBinaryFact(fact as any, null);
      return writeParams().at(-1);
    },
    submitBinaryFacts: async (fact: Record<string, any>) => {
      await factService.submitBinaryFacts([fact as any], null);
      return batchParams().at(-1);
    },
    relateByTriple: async (fact: Record<string, any>) => {
      const { lh_object_uid, rel_type_uid, rh_object_uid, ...rest } = fact;
      await factService.relateByTriple(
        lh_object_uid,
        rel_type_uid,
        rh_object_uid,
        rest as any,
        null,
      );
      return writeParams().at(-1);
    },
  };

  beforeEach(async () => {
    client = {
      query: jest.fn(async (sql: string, params?: any[]) =>
        String(sql).includes("INSERT")
          ? {
              rows: [
                {
                  fact_uid: "2000000001",
                  lh_object_uid: params?.[1],
                  rel_type_uid: params?.[3],
                },
              ],
            }
          : {},
      ),
      release: jest.fn(),
    };
    graphService = {
      getClient: jest.fn().mockResolvedValue(client),
      execQuery: jest.fn().mockResolvedValue([]),
      execWriteQuery: jest.fn(async (_sql: string, params?: any[]) => [
        {
          fact_uid: "2000000001",
          lh_object_uid: params?.[1],
          rel_type_uid: params?.[3],
        },
      ]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FactService,
        { provide: GraphServicePg, useValue: graphService },
        {
          provide: CacheService,
          useValue: {
            reconcile: jest.fn(),
            allDescendantsOf: jest.fn(async () => []),
          },
        },
        {
          provide: UIDService,
          useValue: {
            reserveEntityUID: jest.fn(async (n: number) =>
              Array.from({ length: n }, (_, i) => String(1900000000 + i)),
            ),
            reserveFactUID: jest.fn(async (n: number) =>
              Array.from({ length: n }, (_, i) => String(2000000001 + i)),
            ),
          },
        },
        { provide: QueryService, useValue: {} },
        { provide: EntityService, useValue: {} },
        {
          provide: GellishBaseService,
          useValue: {
            getNames: jest.fn(async () => ["a name"]),
            _getDefinitiveFactsInternal: jest.fn(async (uid: Uid) => [
              { lh_object_uid: uid, lh_object_name: `thing ${uid}` },
            ]),
          },
        },
        { provide: ValidationService, useValue: {} },
      ],
    }).compile();

    factService = module.get(FactService);
  });

  const paths = Object.keys(createVia) as Array<keyof typeof createVia>;

  it.each(paths)(
    "%s writes no effective_from for a classification when none is stated",
    async (path) => {
      const params = await createVia[path](draft("1225"));
      expect(params[EFFECTIVE_FROM]).toBeNull();
    },
  );

  it.each(paths)(
    "%s stamps effective_from for 1146 and 1726 when none is stated",
    async (path) => {
      for (const rel of ["1146", "1726"]) {
        const params = await createVia[path](draft(rel));
        expect(params[EFFECTIVE_FROM]).toMatch(ISO);
      }
    },
  );

  it("keeps a start the caller states on every create path", async () => {
    for (const path of paths) {
      for (const rel of ["1225", "1146"]) {
        const params = await createVia[path](
          draft(rel, { effective_from: STATED }),
        );
        expect({ path, rel, start: params[EFFECTIVE_FROM] }).toEqual({
          path,
          rel,
          start: STATED,
        });
      }
    }
  });

  it("still stamps latest_update with the write time on every create path", async () => {
    for (const path of paths) {
      const params = await createVia[path](draft("1225"));
      expect({ path, latest: params[LATEST_UPDATE] }).toEqual({
        path,
        latest: expect.stringMatching(ISO),
      });
    }
  });
});
