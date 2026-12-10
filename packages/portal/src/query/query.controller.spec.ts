import { INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import * as request from "supertest";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { QueryController } from "./query.controller";
import { QueryService } from "./query.service";
import { CollectionScopeService } from "../shared/services/collection-scope.service";

/**
 * #32: GEL queries run in the session's scope, as text. The service used to
 * keep only the scope's finite numbers, which is none of a text scope: every
 * query would have answered nothing, with no error.
 */
describe("QueryController over HTTP: UIDs are text (#32)", () => {
  let app: INestApplication;
  const archivistClient = {
    executeQuery: jest.fn().mockResolvedValue({ facts: [] }),
    validateQuery: jest.fn().mockResolvedValue({ isValid: true }),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [QueryController],
      providers: [
        QueryService,
        { provide: ArchivistSocketClient, useValue: archivistClient },
        {
          provide: CollectionScopeService,
          useValue: {
            resolveForJwt: jest.fn().mockResolvedValue({
              visibleCollections: ["11", "#34E-1"],
              defaultCollectionId: "11",
            }),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    app.use((req, _res, next) => {
      req.user = { userId: "7", jwt: "a.b.c" };
      next();
    });
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(() => jest.clearAllMocks());

  it("executes in the session's scope, kept as text", async () => {
    await request(app.getHttpServer())
      .post("/query/execute")
      .send({ query: "?1 > 1146 > 730044" });

    const [, scope, options] = archivistClient.executeQuery.mock.calls[0];
    expect(scope).toEqual(["11", "#34E-1"]);
    expect(options.filterOptions.collections).toEqual(["11", "#34E-1"]);
  });

  it("validates in the session's scope, kept as text", async () => {
    await request(app.getHttpServer())
      .post("/query/validate")
      .send({ query: "?1 > 1146 > 730044" });

    expect(archivistClient.validateQuery).toHaveBeenCalledWith(
      "?1 > 1146 > 730044",
      ["11", "#34E-1"],
    );
  });

  it.each([
    ["collections", { collections: [500001] }],
    ["factTypes", { factTypes: [1146] }],
  ])(
    "answers 400 for numbers in filterOptions.%s",
    async (field, filterOptions) => {
      const res = await request(app.getHttpServer())
        .post("/query/execute")
        .send({ query: "?1 > 1146 > 730044", filterOptions });

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body.message)).toContain(field);
      expect(archivistClient.executeQuery).not.toHaveBeenCalled();
    },
  );
});
