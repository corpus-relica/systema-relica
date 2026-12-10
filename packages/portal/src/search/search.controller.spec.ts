import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import * as request from "supertest";
import { SearchController } from "./search.controller";
import { SearchService } from "./search.service";
import { CollectionScopeService } from "../shared/services/collection-scope.service";

/**
 * #32: the search routes read the session's scope and every UID as text.
 * Narrowing to a visible collection finds it by text ("44" in
 * ["11", "22", "44"]); a hidden one is refused as data (#1217), on the text
 * route too, which used to search every collection instead; a malformed UID
 * is a 400.
 */
describe("SearchController over HTTP: UIDs are text (#32)", () => {
  let app: INestApplication;
  const searchService = {
    searchText: jest.fn().mockResolvedValue({ facts: [] }),
    searchHybrid: jest.fn().mockResolvedValue({ hits: [] }),
    searchUid: jest.fn().mockResolvedValue({ uid: "#34E-1" }),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [SearchController],
      providers: [
        { provide: SearchService, useValue: searchService },
        {
          provide: CollectionScopeService,
          useValue: {
            resolveForJwt: jest.fn().mockResolvedValue({
              visibleCollections: ["11", "22", "44"],
              defaultCollectionId: "11",
            }),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use((req, _res, next) => {
      req.user = { userId: "7", jwt: "a.b.c" };
      next();
    });
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(() => jest.clearAllMocks());

  const get = (path: string) => request(app.getHttpServer()).get(path);

  describe("GET /generalSearch/text", () => {
    it("narrows to a visible collection by its UID as text", async () => {
      const res = await get(
        "/generalSearch/text?searchTerm=car&collectionUID=44",
      );

      expect(res.status).toBe(200);
      expect(searchService.searchText).toHaveBeenCalledWith(
        "car",
        ["11", "22", "44"],
        "44",
        10,
        1,
        undefined,
      );
    });

    it("refuses a hidden collection instead of searching them all", async () => {
      const res = await get(
        "/generalSearch/text?searchTerm=car&collectionUID=99",
      );

      expect(res.body).toEqual({
        success: false,
        error: "collectionUID 99 is not one of your collections",
      });
      expect(searchService.searchText).not.toHaveBeenCalled();
    });

    it.each([
      ["a malformed collection", "collectionUID=044"],
      [
        "a filter with a JSON number",
        'filter={"type":"constraint","uid":40018}',
      ],
    ])("answers 400 for %s", async (_label, query) => {
      const res = await get(
        `/generalSearch/text?searchTerm=car&${encodeURI(query)}`,
      );

      expect(res.status).toBe(400);
      expect(searchService.searchText).not.toHaveBeenCalled();
    });
  });

  describe("GET /generalSearch/hybrid", () => {
    it("narrows to a visible collection, and takes valuesOf, as text", async () => {
      const res = await get(
        "/generalSearch/hybrid?query=red&collectionUID=44&valuesOf=%2334E-1",
      );

      expect(res.status).toBe(200);
      expect(searchService.searchHybrid).toHaveBeenCalledWith(
        { query: "red", collectionUID: "44", valuesOf: "#34E-1" },
        ["11", "22", "44"],
      );
    });

    it("refuses a hidden collection as data (#1217)", async () => {
      const res = await get("/generalSearch/hybrid?query=red&collectionUID=99");

      expect(res.body).toEqual({
        success: false,
        error: "collectionUID 99 is not one of your collections",
      });
      expect(searchService.searchHybrid).not.toHaveBeenCalled();
    });

    it.each([
      ["a malformed collection", "collectionUID=0"],
      ["a malformed valuesOf", "valuesOf=colour"],
      [
        "a filter with a JSON number",
        'filter={"type":"constraint","uid":40018}',
      ],
    ])("answers 400 for %s", async (_label, query) => {
      const res = await get(
        `/generalSearch/hybrid?query=red&${encodeURI(query)}`,
      );

      expect(res.status).toBe(400);
      expect(searchService.searchHybrid).not.toHaveBeenCalled();
    });
  });

  describe("GET /generalSearch/uid", () => {
    it("looks a # number up as written", async () => {
      const res = await get("/generalSearch/uid?uid=%2334E-1");

      expect(res.body).toEqual({ success: true, entity: { uid: "#34E-1" } });
      expect(searchService.searchUid).toHaveBeenCalledWith("#34E-1", [
        "11",
        "22",
        "44",
      ]);
    });

    it("answers 400 for a uid that isn't a UID", async () => {
      expect((await get("/generalSearch/uid?uid=car")).status).toBe(400);
      expect(searchService.searchUid).not.toHaveBeenCalled();
    });
  });
});
