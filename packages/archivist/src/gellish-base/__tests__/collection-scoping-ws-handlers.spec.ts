import { Test, TestingModule } from "@nestjs/testing";
import { GellishBaseService } from "../gellish-base.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { CacheService } from "../../cache/cache.service";
import { KindsService } from "../../kinds/kinds.service";
import { LinearizationService } from "../../linearization/linearization.service";
import { Uid } from "@relica/types";

/**
 * Tests for collection-scoping on previously unguarded WS read handlers (issue #629).
 *
 * Verifies that:
 * 1. Empty visibleCollections returns early (default-deny)
 * 2. Populated visibleCollections passes the array to SQL queries
 * 3. null visibleCollections bypasses filtering (internal callers)
 */
describe("Collection scoping — unguarded WS handler methods (#629)", () => {
  let gellishBaseService: GellishBaseService;
  let kindsService: KindsService;
  let linearizationService: LinearizationService;
  let graphService: GraphServicePg;
  let cacheService: CacheService;

  const mockEntities = [
    { uid: "1001", name: "Entity A" },
    { uid: "1002", name: "Entity B" },
  ];

  const mockFacts = [
    {
      fact_uid: "1",
      lh_object_uid: "1001",
      rel_type_uid: "1146",
      rh_object_uid: "730044",
      collection_uid: "500001",
    },
  ];

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GellishBaseService,
        KindsService,
        {
          provide: LinearizationService,
          useFactory: (
            graphSvc: GraphServicePg,
            gellishBase: GellishBaseService,
          ) => {
            return new LinearizationService(graphSvc, gellishBase);
          },
          inject: [GraphServicePg, GellishBaseService],
        },
        {
          provide: GraphServicePg,
          useValue: {
            execQuery: jest.fn().mockResolvedValue(mockFacts),
            transformResults: jest.fn((results) => results),
          },
        },
        {
          provide: CacheService,
          useValue: {
            allDescendantsOf: jest.fn().mockResolvedValue([]),
          },
        },
      ],
    }).compile();

    gellishBaseService = module.get<GellishBaseService>(GellishBaseService);
    kindsService = module.get<KindsService>(KindsService);
    linearizationService =
      module.get<LinearizationService>(LinearizationService);
    graphService = module.get<GraphServicePg>(GraphServicePg);
    cacheService = module.get<CacheService>(CacheService);
  });

  describe("getEntities", () => {
    beforeEach(() => {
      (graphService.execQuery as jest.Mock).mockResolvedValue(mockEntities);
    });

    it("should return empty array when visibleCollections is empty (default-deny)", async () => {
      const result = await gellishBaseService.getEntities(["1001", "1002"], []);

      expect(result).toEqual([]);
      expect(graphService.execQuery).not.toHaveBeenCalled();
    });

    it("should pass visibleCollections to SQL query when populated", async () => {
      await gellishBaseService.getEntities(["1001"], ["500001", "500002"]);

      expect(graphService.execQuery).toHaveBeenCalledTimes(1);
      const callArgs = (graphService.execQuery as jest.Mock).mock.calls[0];
      expect(callArgs[0]).toContain("collection_uid");
      expect(callArgs[1]).toEqual([["1001"], ["500001", "500002"]]);
    });

    it("should bypass filtering when visibleCollections is null (internal)", async () => {
      await gellishBaseService.getEntities(["1001"], null);

      expect(graphService.execQuery).toHaveBeenCalledTimes(1);
      const callArgs = (graphService.execQuery as jest.Mock).mock.calls[0];
      expect(callArgs[1]).toEqual([["1001"], null]);
    });
  });

  describe("getSpecializationFacts", () => {
    it("should return empty array when visibleCollections is empty (default-deny)", async () => {
      const result = await gellishBaseService.getSpecializationFacts(
        ["1001"],
        [],
      );

      expect(result).toEqual([]);
      expect(graphService.execQuery).not.toHaveBeenCalled();
    });

    it("should pass visibleCollections to SQL query when populated", async () => {
      await gellishBaseService.getSpecializationFacts(["1001"], ["500001"]);

      expect(graphService.execQuery).toHaveBeenCalledTimes(1);
      const callArgs = (graphService.execQuery as jest.Mock).mock.calls[0];
      expect(callArgs[1]).toEqual(expect.arrayContaining([["500001"]]));
    });

    it("should bypass filtering when visibleCollections is null (internal)", async () => {
      await gellishBaseService.getSpecializationFacts(["1001"], null);

      expect(graphService.execQuery).toHaveBeenCalledTimes(1);
      const callArgs = (graphService.execQuery as jest.Mock).mock.calls[0];
      expect(callArgs[1]).toEqual(expect.arrayContaining([null]));
    });
  });

  describe("getCategory", () => {
    it('should return "anything" when visibleCollections is empty (default-deny)', async () => {
      const result = await gellishBaseService.getCategory("1001", []);

      expect(result).toBe("anything");
      expect(graphService.execQuery).not.toHaveBeenCalled();
    });

    it("should execute classification lookup when visibleCollections populated", async () => {
      (graphService.execQuery as jest.Mock).mockResolvedValue([]);
      const result = await gellishBaseService.getCategory("1001", ["500001"]);

      expect(graphService.execQuery).toHaveBeenCalled();
      // With no classification fact found, returns 'anything'
      expect(result).toBe("anything");
    });

    // Quintessential type resolution, including 'state' (#826) and 'information' (#866).
    // Real hierarchy: occurrence (193671) ⊂ state (790123) ⊂ relation (2850),
    // and role (160170) ⊂ aspect (790229), and information (970002) ⊂ aspect (790229).
    // allDescendantsOf returns descendants (excluding the root itself), so an
    // occurrence is also in the state and relation descendant sets; a state is also
    // in the relation set; a role AND an information entity are also in the aspect
    // set. The if/else ordering must peel most-specific first (role & information
    // before aspect, or they collapse to 'aspect').
    describe("quintessential category resolution (#826)", () => {
      const ROOTS = {
        physicalObject: "730044",
        role: "160170",
        information: "970002",
        aspect: "790229",
        occurrence: "193671",
        state: "790123",
        relation: "2850",
      };

      // For a test entity, model which roots it descends from. allDescendantsOf(root)
      // returns [uid] iff the entity is under that root.
      const mockDescendants = (uid: Uid, underRoots: Uid[]) => {
        (cacheService.allDescendantsOf as jest.Mock).mockImplementation(
          (rootUid: Uid) =>
            Promise.resolve(underRoots.includes(rootUid) ? [uid] : []),
        );
      };

      beforeEach(() => {
        // No classification fact → treat the queried UID as a kind (not reassigned).
        (graphService.execQuery as jest.Mock).mockResolvedValue([]);
      });

      it("returns 'occurrence' for an occurrence entity (also under state & relation)", async () => {
        mockDescendants("5000", [
          ROOTS.occurrence,
          ROOTS.state,
          ROOTS.relation,
        ]);
        expect(await gellishBaseService.getCategory("5000", ["500001"])).toBe(
          "occurrence",
        );
      });

      it("returns 'state' for a state entity (under state & relation, not occurrence)", async () => {
        mockDescendants("6000", [ROOTS.state, ROOTS.relation]);
        expect(await gellishBaseService.getCategory("6000", ["500001"])).toBe(
          "state",
        );
      });

      it("returns 'relation' for a plain relation entity (relation only)", async () => {
        mockDescendants("7000", [ROOTS.relation]);
        expect(await gellishBaseService.getCategory("7000", ["500001"])).toBe(
          "relation",
        );
      });

      it("returns 'physical object' for a physical-object entity", async () => {
        mockDescendants("8000", [ROOTS.physicalObject]);
        expect(await gellishBaseService.getCategory("8000", ["500001"])).toBe(
          "physical object",
        );
      });

      it("returns 'role' for a role entity (also under aspect)", async () => {
        mockDescendants("9000", [ROOTS.role, ROOTS.aspect]);
        expect(await gellishBaseService.getCategory("9000", ["500001"])).toBe(
          "role",
        );
      });

      it("returns 'information' for an information entity (also under aspect) (#866)", async () => {
        // e.g. a document (490211): chain passes through information (970002) ⊂ aspect.
        mockDescendants("9200", [ROOTS.information, ROOTS.aspect]);
        expect(await gellishBaseService.getCategory("9200", ["500001"])).toBe(
          "information",
        );
      });

      it("returns 'aspect' for a plain aspect entity (aspect only) — information branch must not over-capture (#866)", async () => {
        // A genuine non-information aspect (e.g. a priority / review-status instance)
        // is under aspect but NOT under information → still 'aspect'.
        mockDescendants("9500", [ROOTS.aspect]);
        expect(await gellishBaseService.getCategory("9500", ["500001"])).toBe(
          "aspect",
        );
      });

      it("returns 'anything' when the entity is under no quintessential root", async () => {
        mockDescendants("9999", []);
        expect(await gellishBaseService.getCategory("9999", ["500001"])).toBe(
          "anything",
        );
      });

      // #828: a root entity is absent from its OWN descendant cone (allDescendantsOf
      // excludes self), so before the self-match fix the nested roots leaked up
      // (occurrence→state, state→relation, role→aspect) and the disjoint top roots
      // fell through to 'anything'. mockDescendants(root, []) models this exactly:
      // the root UID is in no descendant set, not even its own. getCategory must
      // still return the root's own category via the explicit `uid === root` check.
      it("returns 'physical object' for the physical-object root itself (#828)", async () => {
        mockDescendants(ROOTS.physicalObject, []);
        expect(
          await gellishBaseService.getCategory(ROOTS.physicalObject, [
            "500001",
          ]),
        ).toBe("physical object");
      });

      it("returns 'role' for the role root itself (#828)", async () => {
        mockDescendants(ROOTS.role, []);
        expect(
          await gellishBaseService.getCategory(ROOTS.role, ["500001"]),
        ).toBe("role");
      });

      it("returns 'aspect' for the aspect root itself (#828)", async () => {
        mockDescendants(ROOTS.aspect, []);
        expect(
          await gellishBaseService.getCategory(ROOTS.aspect, ["500001"]),
        ).toBe("aspect");
      });

      it("returns 'information' for the information root itself (#866, self-inclusive arm)", async () => {
        // allDescendantsOf(970002) excludes 970002 itself; the explicit uid === root
        // arm must still resolve the information root to 'information', not 'aspect'.
        mockDescendants(ROOTS.information, []);
        expect(
          await gellishBaseService.getCategory(ROOTS.information, ["500001"]),
        ).toBe("information");
      });

      it("returns 'occurrence' for the occurrence root itself (#828)", async () => {
        mockDescendants(ROOTS.occurrence, []);
        expect(
          await gellishBaseService.getCategory(ROOTS.occurrence, ["500001"]),
        ).toBe("occurrence");
      });

      it("returns 'state' for the state root itself (#828)", async () => {
        mockDescendants(ROOTS.state, []);
        expect(
          await gellishBaseService.getCategory(ROOTS.state, ["500001"]),
        ).toBe("state");
      });

      it("returns 'relation' for the relation root itself (#828)", async () => {
        mockDescendants(ROOTS.relation, []);
        expect(
          await gellishBaseService.getCategory(ROOTS.relation, ["500001"]),
        ).toBe("relation");
      });
    });
  });

  describe("KindsService.getList", () => {
    it("should return empty when visibleCollections is empty (default-deny)", async () => {
      const result = await kindsService.getList(
        "lh_object_name",
        "ASC",
        0,
        10,
        [],
      );

      expect(result).toEqual({ data: [], total: 0 });
      expect(graphService.execQuery).not.toHaveBeenCalled();
    });

    it("should pass visibleCollections to SQL queries when populated", async () => {
      (graphService.execQuery as jest.Mock)
        .mockResolvedValueOnce(mockFacts) // main query
        .mockResolvedValueOnce([{ total: 1 }]); // count query

      await kindsService.getList("lh_object_name", "ASC", 0, 10, ["500001"]);

      expect(graphService.execQuery).toHaveBeenCalledTimes(2);
      // Main query params: [pageSize, skip, visibleCollections]
      const mainCallArgs = (graphService.execQuery as jest.Mock).mock.calls[0];
      expect(mainCallArgs[0]).toContain("collection_uid");
      expect(mainCallArgs[1]).toEqual([10, 0, ["500001"]]);
      // Count query params: [visibleCollections]
      const countCallArgs = (graphService.execQuery as jest.Mock).mock.calls[1];
      expect(countCallArgs[1]).toEqual([["500001"]]);
    });
  });

  describe("LinearizationService.calculateLineage", () => {
    it("should return empty array when visibleCollections is empty (default-deny)", async () => {
      const result = await linearizationService.calculateLineage("1001", []);

      expect(result).toEqual([]);
      expect(graphService.execQuery).not.toHaveBeenCalled();
    });

    it("should pass visibleCollections as $3 to SQL query when populated", async () => {
      (graphService.execQuery as jest.Mock).mockResolvedValue([]);
      await linearizationService.calculateLineage("1001", ["500001"]);

      expect(graphService.execQuery).toHaveBeenCalledTimes(1);
      const callArgs = (graphService.execQuery as jest.Mock).mock.calls[0];
      // Params: [uid, relTypes, visibleCollections]
      expect(callArgs[1]).toEqual(["1001", ["1146", "1726"], ["500001"]]);
    });

    it("should bypass filtering when visibleCollections is null (internal)", async () => {
      (graphService.execQuery as jest.Mock).mockResolvedValue([]);
      await linearizationService.calculateLineage("1001", null);

      expect(graphService.execQuery).toHaveBeenCalledTimes(1);
      const callArgs = (graphService.execQuery as jest.Mock).mock.calls[0];
      expect(callArgs[1]).toEqual(["1001", ["1146", "1726"], null]);
    });
  });
});
