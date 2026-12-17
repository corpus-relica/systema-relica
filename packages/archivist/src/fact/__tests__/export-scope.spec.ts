import { Test, TestingModule } from "@nestjs/testing";
import { FactService } from "../fact.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { CacheService } from "../../cache/cache.service";
import { UIDService } from "../../uid/uid.service";
import { QueryService } from "../../query/query.service";
import { EntityService } from "../../entity/entity.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { ValidationService } from "../../validation/validation.service";
import { FactHandlers } from "../../websocket/handlers/fact.handlers";

/**
 * The export page's option lists and preview count read only the caller's
 * collections (#1381). An empty scope answers nothing, never every fact.
 */
describe("Export lists and preview — caller's collections only (#1381)", () => {
  let factService: FactService;
  let execQuery: jest.Mock;
  let queryExecute: jest.Mock;

  // Answers the schema checks with those of `columns` they ask about, and
  // `rows` for anything else.
  const answer = (columns: string[], rows: any[]) =>
    execQuery.mockImplementation(async (sql: string, params: any[]) =>
      sql.includes("information_schema")
        ? columns
            .filter((column) => params.includes(column))
            .map((column_name) => ({ column_name }))
        : rows,
    );

  beforeEach(async () => {
    execQuery = jest.fn();
    queryExecute = jest.fn();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FactService,
        { provide: GraphServicePg, useValue: { execQuery } },
        { provide: CacheService, useValue: {} },
        { provide: UIDService, useValue: {} },
        { provide: QueryService, useValue: { execute: queryExecute } },
        { provide: EntityService, useValue: {} },
        { provide: GellishBaseService, useValue: {} },
        { provide: ValidationService, useValue: {} },
      ],
    }).compile();

    factService = module.get(FactService);
  });

  const lastDataQuery = () =>
    execQuery.mock.calls.filter(
      ([sql]) => !String(sql).includes("information_schema"),
    );

  describe("getUniqueFactValues", () => {
    it("answers nothing for an empty scope, without a query", async () => {
      await expect(
        factService.getUniqueFactValues("author", []),
      ).resolves.toEqual([]);
      expect(execQuery).not.toHaveBeenCalled();
    });

    it("reads a single field from the caller's collections and global facts", async () => {
      answer(["author"], [{ value: "benson" }]);

      const values = await factService.getUniqueFactValues("author", [
        "11",
        "22",
      ]);

      expect(values).toEqual(["benson"]);
      const [[sql, params]] = lastDataQuery();
      expect(sql).toContain(
        "(collection_uid = ANY($1::text[]) OR collection_uid IS NULL)",
      );
      expect(params).toEqual([["11", "22"]]);
    });

    it("reads uid/name pairs from the caller's collections and global facts", async () => {
      answer(
        ["rel_type_uid", "rel_type_name"],
        [{ uid: "1146", name: "is a specialization of" }],
      );

      const values = await factService.getUniqueFactValues("rel_type", ["11"]);

      expect(values).toEqual([{ uid: "1146", name: "is a specialization of" }]);
      const [[sql, params]] = lastDataQuery();
      expect(sql).toContain(
        "(collection_uid = ANY($1::text[]) OR collection_uid IS NULL)",
      );
      expect(params).toEqual([["11"]]);
    });
  });

  describe("getFilteredFactsCount", () => {
    it.each([
      ["absent", {}],
      ["empty", { collections: [] }],
    ])(
      "counts nothing when the collections are %s, never every fact",
      async (_label, criteria) => {
        await expect(
          factService.getFilteredFactsCount(criteria as any),
        ).resolves.toBe(0);
        expect(execQuery).not.toHaveBeenCalled();
      },
    );

    it("counts nothing for an empty list even with a GEL query", async () => {
      await expect(
        factService.getFilteredFactsCount({
          collections: [],
          customGelQuery: "? > 1146 > 730044",
        } as any),
      ).resolves.toBe(0);
      expect(queryExecute).not.toHaveBeenCalled();
    });

    it("counts within the given collections", async () => {
      execQuery.mockResolvedValue([{ total: "7" }]);

      await expect(
        factService.getFilteredFactsCount({ collections: ["11", "22"] }),
      ).resolves.toBe(7);
      const [[sql, params]] = execQuery.mock.calls;
      // Global facts count too, as the export itself reads them.
      expect(sql).toContain(
        "(collection_uid = ANY($1::text[]) OR collection_uid IS NULL)",
      );
      expect(params[0]).toEqual(["11", "22"]);
    });
  });

  describe("fact:getMetadataUniqueValues handler", () => {
    it("refuses a request that doesn't say whose collections to read", async () => {
      const handlers = new FactHandlers(factService, {} as any);

      await expect(
        handlers.handleGetUniqueFactValues({ field: "author" }, {} as any),
      ).rejects.toThrow("visibleCollections is required");
      expect(execQuery).not.toHaveBeenCalled();
    });

    it("passes the caller's collections through", async () => {
      answer(["author"], [{ value: "benson" }]);
      const handlers = new FactHandlers(factService, {} as any);

      await expect(
        handlers.handleGetUniqueFactValues(
          { field: "author", visibleCollections: ["11", "22"] },
          {} as any,
        ),
      ).resolves.toEqual(["benson"]);
      const [[, params]] = lastDataQuery();
      expect(params).toEqual([["11", "22"]]);
    });
  });
});
