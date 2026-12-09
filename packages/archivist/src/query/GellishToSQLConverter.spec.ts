import { Test, TestingModule } from "@nestjs/testing";
import { GellishToSQLConverter } from "./GellishToSQLConverter";
import { CacheService } from "../cache/cache.service";
import { GELAtom, GELIRResult, EntityRef, VariableRef } from "./gel-ir";
import { Uid } from "@relica/types";

// ---------------------------------------------------------------------------
// Test helpers — build GELAtom inputs concisely
// ---------------------------------------------------------------------------

function entity(uid: Uid): EntityRef {
  return { kind: "entity", uid };
}

function variable(id: number, anonymous = false): VariableRef {
  return { kind: "variable", id, anonymous };
}

/** Build a GELAtom from shorthand. Numbers → EntityRef, negative/small → see callers. */
function atom(
  lh: EntityRef | VariableRef,
  rel: EntityRef | VariableRef,
  rh: EntityRef | VariableRef,
): GELAtom {
  const hasVar =
    lh.kind === "variable" || rel.kind === "variable" || rh.kind === "variable";
  return {
    lh,
    rel,
    rh,
    intention: hasVar ? "question" : "assertion",
  };
}

function factsIR(atoms: GELAtom[]): GELIRResult {
  return { type: "facts", content: atoms };
}

describe("GellishToSQLConverter", () => {
  let converter: GellishToSQLConverter;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GellishToSQLConverter,
        {
          provide: CacheService,
          useValue: {
            allDescendantsOf: jest.fn(),
            allAncestorsOf: jest.fn(),
          },
        },
      ],
    }).compile();

    converter = module.get<GellishToSQLConverter>(GellishToSQLConverter);
  });

  describe("Skeleton Tests", () => {
    it("should be defined", () => {
      expect(converter).toBeDefined();
    });

    it("should have processGellishQuery method", () => {
      expect(converter.processGellishQuery).toBeDefined();
      expect(typeof converter.processGellishQuery).toBe("function");
    });

    it("should have processParserResult method", () => {
      expect(converter.processParserResult).toBeDefined();
      expect(typeof converter.processParserResult).toBe("function");
    });

    it("should return placeholder query for now", async () => {
      const result = await converter.processGellishQuery([], 1, 10);

      expect(result).toBeDefined();
      expect(result.query).toBeDefined();
      expect(result.params).toBeDefined();
      expect(typeof result.query).toBe("string");
      expect(typeof result.params).toBe("object");
    });
  });

  describe("Parser Result Dispatch", () => {
    it("should process or_statements type", async () => {
      const parserResult: GELIRResult = {
        type: "or_statements",
        content: [],
      };

      const result = await converter.processParserResult(parserResult, 1, 10);
      expect(result).toBeDefined();
      expect(result.query).toBeDefined();
      expect(result.params).toBeDefined();
    });

    it("should process or_blocks type", async () => {
      const parserResult: GELIRResult = {
        type: "or_blocks",
        content: [],
      };

      const result = await converter.processParserResult(parserResult, 1, 10);
      expect(result).toBeDefined();
      expect(result.query).toBeDefined();
      expect(result.params).toBeDefined();
    });

    it("should process facts type without error", async () => {
      const parserResult: GELIRResult = {
        type: "facts",
        content: [],
      };

      const result = await converter.processParserResult(parserResult, 1, 10);
      expect(result).toBeDefined();
      expect(result.query).toBeDefined();
      expect(result.params).toBeDefined();
    });
  });

  describe("Basic Pattern Translation with Type Expansion (Task 1.3)", () => {
    describe("Concrete triple pattern: LH > REL > RH", () => {
      it("should generate SQL with CTEs and IN clauses", async () => {
        const statements: GELAtom[] = [
          atom(entity("101"), entity("1190"), entity("201")),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Check for CTEs
        expect(result.query).toContain("WITH RECURSIVE");
        expect(result.query).toContain("lh0_descendants");
        expect(result.query).toContain("rel0_descendants");
        expect(result.query).toContain("rh0_descendants");

        // Check for IN clauses using CTEs
        expect(result.query).toContain(
          "f.lh_object_uid IN (SELECT uid FROM lh0_descendants)",
        );
        expect(result.query).toContain(
          "f.rel_type_uid IN (SELECT uid FROM rel0_descendants)",
        );
        expect(result.query).toContain(
          "f.rh_object_uid IN (SELECT uid FROM rh0_descendants)",
        );

        // Check CTE includes base UID
        expect(result.query).toContain("SELECT '101' COLLATE \"C\" as uid");
        expect(result.query).toContain("SELECT '1190' COLLATE \"C\" as uid");
        expect(result.query).toContain("SELECT '201' COLLATE \"C\" as uid");
      });
    });

    describe("Unknown RH pattern: LH > REL > ?", () => {
      it("should NOT create CTE or constrain rh_object_uid", async () => {
        const statements: GELAtom[] = [
          atom(entity("101"), entity("1190"), variable(1)),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have CTEs for LH and REL only
        expect(result.query).toContain("lh0_descendants");
        expect(result.query).toContain("rel0_descendants");
        expect(result.query).not.toContain("rh0_descendants");
        // Should not have RH constraint in main WHERE clause
        expect(result.query).not.toMatch(
          /f\.rh_object_uid IN \(SELECT uid FROM rh0_descendants\)/,
        );
      });
    });

    describe("Unknown LH pattern: ? > REL > RH", () => {
      it("should NOT create CTE or constrain lh_object_uid", async () => {
        const statements: GELAtom[] = [
          atom(variable(1), entity("1190"), entity("201")),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have CTEs for REL and RH only
        expect(result.query).not.toContain("lh0_descendants");
        expect(result.query).toContain("rel0_descendants");
        expect(result.query).toContain("rh0_descendants");
        // Should not have LH constraint in main WHERE clause
        expect(result.query).not.toMatch(
          /f\.lh_object_uid IN \(SELECT uid FROM lh0_descendants\)/,
        );
      });
    });

    describe("Unknown REL pattern: LH > ? > RH", () => {
      it("should NOT create CTE or constrain rel_type_uid", async () => {
        const statements: GELAtom[] = [
          atom(entity("101"), variable(1), entity("201")),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have CTEs for LH and RH only
        expect(result.query).toContain("lh0_descendants");
        expect(result.query).not.toContain("rel0_descendants");
        expect(result.query).toContain("rh0_descendants");
        // Should not have REL constraint in main WHERE clause
        expect(result.query).not.toMatch(
          /f\.rel_type_uid IN \(SELECT uid FROM rel0_descendants\)/,
        );
      });
    });

    describe("Multiple statements (AND logic)", () => {
      it("should combine constraints with AND and multiple CTEs", async () => {
        const statements: GELAtom[] = [
          atom(entity("101"), entity("1190"), entity("201")),
          atom(entity("102"), entity("1191"), entity("202")),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have CTEs for both statements
        expect(result.query).toContain("lh0_descendants");
        expect(result.query).toContain("lh1_descendants");
        expect(result.query).toContain("AND");

        // Check both base UIDs are in CTEs
        expect(result.query).toContain("SELECT '101' COLLATE \"C\" as uid");
        expect(result.query).toContain("SELECT '102' COLLATE \"C\" as uid");
      });
    });

    describe("Empty statements", () => {
      it("should handle empty array gracefully", async () => {
        const result = await converter.processGellishQuery([], 1, 10);

        expect(result.query).toBeDefined();
        expect(result.params).toBeDefined();
        expect(result.params.pageSize).toBe(10);
        expect(result.params.offset).toBe(0);
      });
    });

    describe("Pagination", () => {
      it("should calculate correct offset for page 1", async () => {
        const result = await converter.processGellishQuery([], 1, 10);
        expect(result.params.offset).toBe(0);
        expect(result.params.pageSize).toBe(10);
      });

      it("should calculate correct offset for page 3", async () => {
        const result = await converter.processGellishQuery([], 3, 20);
        expect(result.params.offset).toBe(40);
        expect(result.params.pageSize).toBe(20);
      });
    });
  });

  describe("Numbered Placeholder Support (Task 2.1)", () => {
    describe("First occurrence creates placeholder CTE", () => {
      it("should create placeholder CTE when numbered placeholder in RH position", async () => {
        // Pattern: 101 > 1190 > ?2
        const statements: GELAtom[] = [
          atom(entity("101"), entity("1190"), variable(2)),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have placeholder CTE
        expect(result.query).toContain("placeholder_2 AS");
        expect(result.query).toContain(
          "SELECT DISTINCT f.rh_object_uid as uid",
        );
        // Placeholder CTE should use constraints from other positions
        expect(result.query).toContain("lh0_descendants");
        expect(result.query).toContain("rel0_descendants");
      });

      it("should create placeholder CTE when numbered placeholder in LH position", async () => {
        // Pattern: ?3 > 1190 > 201
        const statements: GELAtom[] = [
          atom(variable(3), entity("1190"), entity("201")),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have placeholder CTE capturing LH values
        expect(result.query).toContain("placeholder_3 AS");
        expect(result.query).toContain(
          "SELECT DISTINCT f.lh_object_uid as uid",
        );
        // Constraints from REL and RH should be in placeholder CTE
        expect(result.query).toContain("rel0_descendants");
        expect(result.query).toContain("rh0_descendants");
      });

      it("should create placeholder CTE when numbered placeholder in REL position", async () => {
        // Pattern: 101 > ?4 > 201
        const statements: GELAtom[] = [
          atom(entity("101"), variable(4), entity("201")),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have placeholder CTE capturing REL values
        expect(result.query).toContain("placeholder_4 AS");
        expect(result.query).toContain("SELECT DISTINCT f.rel_type_uid as uid");
      });
    });

    describe("Multi-statement placeholder reference uses CTE chain", () => {
      it("should use ph_N CTE when placeholder referenced in second statement LH", async () => {
        // Pattern: 101 > 1190 > ?2 AND ?2 > 5935 > 40043
        // ?2 defined at RH of stmt 0, referenced at LH of stmt 1
        const statements: GELAtom[] = [
          atom(entity("101"), entity("1190"), variable(2)),
          atom(variable(2), entity("5935"), entity("40043")),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // ph_2 CTE captures ?2 values from defining statement
        expect(result.query).toContain("ph_2 AS");
        expect(result.query).toContain(
          "SELECT DISTINCT f.rh_object_uid as uid",
        );
        // Result uses IN constraint for ?2
        expect(result.query).toContain(
          "f.lh_object_uid IN (SELECT uid FROM ph_2)",
        );
        // Statement 0 concrete constraints in ph_2 CTE
        expect(result.query).toContain("lh0_descendants");
        expect(result.query).toContain("rel0_descendants");
        // Statement 1 (result) concrete constraints
        expect(result.query).toContain("rel1_descendants");
        expect(result.query).toContain("rh1_descendants");
        // Should NOT have lh1_descendants (LH is placeholder)
        expect(result.query).not.toContain("lh1_descendants");
        // SELECT from facts f (no aliases needed)
        expect(result.query).toContain("SELECT f.*");
        // Variable column for ?2
        expect(result.query).toContain("f.lh_object_uid as var_2");
      });

      it("should use ph_N CTE when placeholder referenced in second statement RH", async () => {
        // Pattern: ?5 > 1190 > 101 AND 201 > 5935 > ?5
        // ?5 defined at LH of stmt 0, referenced at RH of stmt 1
        const statements: GELAtom[] = [
          atom(variable(5), entity("1190"), entity("101")),
          atom(entity("201"), entity("5935"), variable(5)),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // ph_5 CTE captures ?5 values from defining statement
        expect(result.query).toContain("ph_5 AS");
        // Result uses IN constraint for ?5
        expect(result.query).toContain(
          "f.rh_object_uid IN (SELECT uid FROM ph_5)",
        );
        // Statement 0 concrete constraints
        expect(result.query).toContain("rel0_descendants");
        expect(result.query).toContain("rh0_descendants");
        // Statement 1 concrete constraints
        expect(result.query).toContain("lh1_descendants");
        expect(result.query).toContain("rel1_descendants");
        // Should NOT have rh1_descendants (RH is placeholder reference)
        expect(result.query).not.toContain("rh1_descendants");
        // Variable column for ?5
        expect(result.query).toContain("f.rh_object_uid as var_5");
      });
    });

    describe("Multiple different placeholders", () => {
      it("should handle independent numbered placeholders with CTE chain", async () => {
        // Pattern: 101 > 1190 > ?2 AND ?3 > 5935 > 40043
        // ?2 defined at RH of stmt 0, ?3 defined at LH of stmt 1 (result)
        // No shared placeholders — no cross join needed
        const statements: GELAtom[] = [
          atom(entity("101"), entity("1190"), variable(2)),
          atom(variable(3), entity("5935"), entity("40043")),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // No cross joins — uses CTE chain instead
        expect(result.query).not.toContain("JOIN facts");
        // ph_2 CTE captures ?2 values from stmt 0
        expect(result.query).toContain("ph_2 AS");
        // Both statements have concrete constraints
        expect(result.query).toContain("lh0_descendants");
        expect(result.query).toContain("rel0_descendants");
        expect(result.query).toContain("rel1_descendants");
        expect(result.query).toContain("rh1_descendants");
        // ?3 defined in result statement → var column from f.*
        expect(result.query).toContain("f.lh_object_uid as var_3");
        // ?2 is not referenced by result statement, so no var_2 column
        // (independent placeholder — result doesn't constrain on it)
      });
    });

    describe("Placeholder UID behavior", () => {
      it("should create placeholder CTE for numbered placeholders, including triple-digit ids", async () => {
        const statements: GELAtom[] = [
          atom(entity("101"), entity("1190"), variable(101)),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        expect(result.query).toContain("placeholder_101 AS");
        expect(result.query).toContain("f.rh_object_uid as var_101");
        expect(result.query).toContain("lh0_descendants");
        expect(result.query).toContain("rel0_descendants");
      });

      it("should not emit result variables for anonymous wildcards", async () => {
        const statements: GELAtom[] = [
          atom(entity("101"), entity("1190"), variable(-1, true)),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        expect(result.query).not.toContain("placeholder_-1");
        expect(result.query).not.toContain("var_-1");
        expect(result.query).not.toContain(" as var_");
      });
    });
  });

  describe("Multi-statement CTE-chain architecture", () => {
    it("should use CTE chain for 3-statement query with shared placeholders (result is linking)", async () => {
      // Pattern:
      //   ?1 > 1146 > 730000    (stmt 0: defines ?1 at LH)
      //   ?2 > 1146 > 790229    (stmt 1: defines ?2 at LH)
      //   ?1 > 5652 > ?2        (stmt 2: result, references ?1 and ?2)
      const statements: GELAtom[] = [
        atom(variable(1), entity("1146"), entity("730000")),
        atom(variable(2), entity("1146"), entity("790229")),
        atom(variable(1), entity("5652"), variable(2)),
      ];

      const result = await converter.processGellishQuery(statements, 1, 10);

      // No cross joins — uses CTE chain
      expect(result.query).not.toContain("JOIN facts f1 ON TRUE");

      // Placeholder value CTEs
      expect(result.query).toContain("ph_1 AS");
      expect(result.query).toContain("ph_2 AS");

      // Result uses IN constraints for both placeholders
      expect(result.query).toContain(
        "f.lh_object_uid IN (SELECT uid FROM ph_1)",
      );
      expect(result.query).toContain(
        "f.rh_object_uid IN (SELECT uid FROM ph_2)",
      );

      // Descendant CTEs for concrete positions
      expect(result.query).toContain("rel0_descendants");
      expect(result.query).toContain("rh0_descendants");
      expect(result.query).toContain("rel1_descendants");
      expect(result.query).toContain("rh1_descendants");
      expect(result.query).toContain("rel2_descendants");

      // Variable columns for both referenced placeholders
      expect(result.query).toContain("f.lh_object_uid as var_1");
      expect(result.query).toContain("f.rh_object_uid as var_2");
    });

    it("should use CTE chain for 2-statement placeholder query", async () => {
      // Pattern: 101 > 1190 > ?2 AND ?2 > 5935 > 40043
      // ?2 defined at RH of stmt 0, referenced at LH of stmt 1
      const statements: GELAtom[] = [
        atom(entity("101"), entity("1190"), variable(2)),
        atom(variable(2), entity("5935"), entity("40043")),
      ];

      const result = await converter.processGellishQuery(statements, 1, 10);

      // ph_2 CTE captures ?2 values
      expect(result.query).toContain("ph_2 AS");
      // Result constrains ?2 via IN
      expect(result.query).toContain(
        "f.lh_object_uid IN (SELECT uid FROM ph_2)",
      );

      // No cross joins
      expect(result.query).not.toContain("JOIN facts");

      // Concrete constraints
      expect(result.query).toContain("lh0_descendants");
      expect(result.query).toContain("rel0_descendants");
      expect(result.query).toContain("rel1_descendants");
      expect(result.query).toContain("rh1_descendants");

      // Variable column for ?2 from result's field
      expect(result.query).toContain("f.lh_object_uid as var_2");
    });

    it("should handle 4-statement query with linking CTE and 3 placeholders", async () => {
      // Pattern:
      //   ?1 > 1146 > 730000    (stmt 0: defines ?1)
      //   ?2 > 1146 > 790229    (stmt 1: defines ?2)
      //   ?1 > 5652 > ?2        (stmt 2: links ?1 ↔ ?2 via linking CTE)
      //   ?3 > 1726 > ?2        (stmt 3: result, defines ?3, references ?2)
      const statements: GELAtom[] = [
        atom(variable(1), entity("1146"), entity("730000")),
        atom(variable(2), entity("1146"), entity("790229")),
        atom(variable(1), entity("5652"), variable(2)),
        atom(variable(3), entity("1726"), variable(2)),
      ];

      const result = await converter.processGellishQuery(statements, 1, 10);

      // Placeholder value CTEs
      expect(result.query).toContain("ph_1 AS");
      expect(result.query).toContain("ph_2 AS");

      // Linking CTE for stmt 2
      expect(result.query).toContain("linked_2 AS");
      expect(result.query).toContain("ph1_uid");
      expect(result.query).toContain("ph2_uid");

      // Result JOINs to linked CTE
      expect(result.query).toContain("JOIN linked_2 l ON");
      expect(result.query).toContain("f.rh_object_uid = l.ph2_uid");

      // Result concrete constraint
      expect(result.query).toContain("rel3_descendants");

      // All 3 variable columns
      expect(result.query).toContain("var_1");
      expect(result.query).toContain("f.rh_object_uid as var_2");
      expect(result.query).toContain("f.lh_object_uid as var_3");
    });
  });

  describe("Filter Options", () => {
    it("should add collection filter when provided", async () => {
      const filterOptions = {
        collections: ["500001", "500002"],
      };

      const result = await converter.processGellishQuery(
        [],
        1,
        10,
        filterOptions,
      );

      expect(result.query).toContain("f.collection_uid = ANY($collections)");
      expect(result.params.collections).toEqual(["500001", "500002"]);
    });

    it("should filter the date range on created_at, never effective_from", async () => {
      const filterOptions = {
        dateRange: {
          start: "2026-01-01T00:00:00Z",
          end: "2026-12-31T23:59:59Z",
        },
      };

      const result = await converter.processGellishQuery(
        [],
        1,
        10,
        filterOptions,
      );

      expect(result.query).toContain("$startDate");
      expect(result.query).toContain("$endDate");
      expect(result.query).toContain("f.created_at >= $startDate::date");
      expect(result.query).toContain("f.created_at < $endDate::date + 1");
      expect(result.query).not.toContain("effective_from");
      expect(result.params.startDate).toBe("2026-01-01");
      expect(result.params.endDate).toBe("2026-12-31");
    });

    describe("Text search filtering", () => {
      it("should generate ILIKE clause for contains mode (default)", async () => {
        const filterOptions = {
          search: {
            field: "lh_object_name" as const,
            term: "pump",
          },
        };

        const result = await converter.processGellishQuery(
          [],
          1,
          10,
          filterOptions,
        );

        expect(result.query).toContain("f.lh_object_name ILIKE $searchTerm");
        expect(result.params.searchTerm).toBe("%pump%");
      });

      it("should generate ILIKE clause for contains mode explicitly", async () => {
        const filterOptions = {
          search: {
            field: "rh_object_name" as const,
            term: "motor",
            mode: "contains" as const,
          },
        };

        const result = await converter.processGellishQuery(
          [],
          1,
          10,
          filterOptions,
        );

        expect(result.query).toContain("f.rh_object_name ILIKE $searchTerm");
        expect(result.params.searchTerm).toBe("%motor%");
      });

      it("should generate ILIKE clause for prefix mode", async () => {
        const filterOptions = {
          search: {
            field: "lh_object_name" as const,
            term: "centi",
            mode: "prefix" as const,
          },
        };

        const result = await converter.processGellishQuery(
          [],
          1,
          10,
          filterOptions,
        );

        expect(result.query).toContain("f.lh_object_name ILIKE $searchTerm");
        expect(result.params.searchTerm).toBe("centi%");
      });

      it("should generate ILIKE clause for fuzzy mode", async () => {
        const filterOptions = {
          search: {
            field: "rel_type_name" as const,
            term: "spec",
            mode: "fuzzy" as const,
          },
        };

        const result = await converter.processGellishQuery(
          [],
          1,
          10,
          filterOptions,
        );

        expect(result.query).toContain("f.rel_type_name ILIKE $searchTerm");
        // Fuzzy: %s%p%e%c%
        expect(result.params.searchTerm).toBe("%s%p%e%c%");
      });

      it("should escape special ILIKE characters in search term", async () => {
        const filterOptions = {
          search: {
            field: "lh_object_name" as const,
            term: "100%_test",
            mode: "contains" as const,
          },
        };

        const result = await converter.processGellishQuery(
          [],
          1,
          10,
          filterOptions,
        );

        // % and _ should be escaped with backslash
        expect(result.params.searchTerm).toBe("%100\\%\\_test%");
      });

      it("should combine text search with GEL query constraints", async () => {
        const statements: GELAtom[] = [
          atom(entity("101"), entity("1190"), variable(1)),
        ];
        const filterOptions = {
          search: {
            field: "rh_object_name" as const,
            term: "pump",
            mode: "contains" as const,
          },
        };

        const result = await converter.processGellishQuery(
          statements,
          1,
          10,
          filterOptions,
        );

        // Should have both GEL constraints AND text search
        expect(result.query).toContain("WITH RECURSIVE");
        expect(result.query).toContain("lh0_descendants");
        expect(result.query).toContain("f.rh_object_name ILIKE $searchTerm");
        expect(result.params.searchTerm).toBe("%pump%");
      });

      it("should combine text search with other filters", async () => {
        const filterOptions = {
          collections: ["500001"],
          search: {
            field: "lh_object_name" as const,
            term: "valve",
            mode: "prefix" as const,
          },
        };

        const result = await converter.processGellishQuery(
          [],
          1,
          10,
          filterOptions,
        );

        // Should have both collection and text search filters
        expect(result.query).toContain("f.collection_uid = ANY($collections)");
        expect(result.query).toContain("f.lh_object_name ILIKE $searchTerm");
        expect(result.params.collections).toEqual(["500001"]);
        expect(result.params.searchTerm).toBe("valve%");
      });
    });
  });

  describe("Negation (! prefix)", () => {
    function negatedAtom(
      lh: EntityRef | VariableRef,
      rel: EntityRef | VariableRef,
      rh: EntityRef | VariableRef,
    ): GELAtom {
      return { ...atom(lh, rel, rh), negate: true };
    }

    describe("Validation", () => {
      it("should throw when negated atom defines a new placeholder", async () => {
        const statements: GELAtom[] = [
          negatedAtom(variable(1), entity("1199"), variable(-1, true)),
        ];

        await expect(
          converter.processGellishQuery(statements, 1, 10),
        ).rejects.toThrow(/Negated statement.*cannot define new placeholder/);
      });

      it("should throw when negated atom in multi-statement defines new placeholder", async () => {
        const statements: GELAtom[] = [
          atom(entity("101"), entity("5448"), variable(1)),
          negatedAtom(variable(2), entity("1199"), variable(-1, true)),
        ];

        await expect(
          converter.processGellishQuery(statements, 1, 10),
        ).rejects.toThrow(
          /Negated statement.*cannot define new placeholder.*\?2/,
        );
      });
    });

    describe("Single-statement NOT EXISTS", () => {
      it("should generate NOT EXISTS for negated concrete atom", async () => {
        const statements: GELAtom[] = [
          atom(entity("101"), entity("1190"), variable(1)),
          negatedAtom(entity("101"), entity("1199"), variable(-1, true)),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        expect(result.query).toContain("NOT EXISTS");
        expect(result.query).toContain("SELECT 1 FROM facts nf");
        expect(result.query).toContain("neg1_lh_descendants");
        expect(result.query).toContain("neg1_rel_descendants");
      });
    });

    describe("Multi-statement NOT EXISTS with placeholder references", () => {
      it("should generate correlated NOT EXISTS for two-statement query", async () => {
        // 101 > 5448 > ?1       (positive: defines ?1 on rh)
        // !?1 > 1199 > ?        (negated: references ?1 — "no outgoing 1199")
        const statements: GELAtom[] = [
          atom(entity("101"), entity("5448"), variable(1)),
          negatedAtom(variable(1), entity("1199"), variable(-1, true)),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Result is from statement 0 (last positive)
        expect(result.query).toContain("lh0_descendants");
        expect(result.query).toContain("rel0_descendants");
        // NOT EXISTS for the negated atom
        expect(result.query).toContain("NOT EXISTS");
        // Negated atom correlates ?1 against outer f.rh_object_uid (where ?1 is defined)
        expect(result.query).toContain("nf.lh_object_uid = f.rh_object_uid");
        // Negated atom's concrete rel gets its own descendant CTE
        expect(result.query).toContain("neg1_rel_descendants");
        // Variable column for ?1
        expect(result.query).toContain("var_1");
      });

      it("should handle three-statement with negation in the middle", async () => {
        // ?1 > 1146 > 730044       (defines ?1)
        // !?1 > 5935 > 40043       (negated: ?1 is NOT classified as bearing)
        // ?1 > 1727 > ?2           (result: aspects of ?1)
        const statements: GELAtom[] = [
          atom(variable(1), entity("1146"), entity("730044")),
          negatedAtom(variable(1), entity("5935"), entity("40043")),
          atom(variable(1), entity("1727"), variable(2)),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Positive statements generate their CTEs
        expect(result.query).toContain("ph_1 AS");
        expect(result.query).toContain("rel0_descendants");
        expect(result.query).toContain("rh0_descendants");
        expect(result.query).toContain("rel2_descendants");
        // Negated atom generates NOT EXISTS with its own descendant CTEs
        expect(result.query).toContain("NOT EXISTS");
        expect(result.query).toContain("neg1_rel_descendants");
        expect(result.query).toContain("neg1_rh_descendants");
        // Negated atom correlates ?1 against the outer query's column
        expect(result.query).toMatch(/nf\.lh_object_uid = [fl]\./);
        // No descendant CTEs for negated atom's positions in the main CTE chain
        expect(result.query).not.toContain("rel1_descendants");
        expect(result.query).not.toContain("rh1_descendants");
      });

      it("should generate descendant expansion inside negated subquery", async () => {
        // ?1 > 1146 > 730044       (defines ?1)
        // !730044 > 1146 > ?1       (negated: 730044 does not specialize to ?1)
        const statements: GELAtom[] = [
          atom(variable(1), entity("1146"), entity("730044")),
          negatedAtom(entity("730044"), entity("1146"), variable(1)),
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        expect(result.query).toContain("NOT EXISTS");
        // Descendant CTEs with neg prefix
        expect(result.query).toContain("neg1_lh_descendants");
        expect(result.query).toContain("neg1_rel_descendants");
        expect(result.query).toContain(
          "nf.lh_object_uid IN (SELECT uid FROM neg1_lh_descendants)",
        );
      });
    });

    describe("OR integration", () => {
      it("should handle negation within | OR alternatives", async () => {
        // (101 > 1190 > 201) | (!102 > 1191 > 202)
        const parserResult: GELIRResult = {
          type: "or_statements",
          content: [
            factsIR([atom(entity("101"), entity("1190"), entity("201"))]),
            factsIR([
              negatedAtom(entity("102"), entity("1191"), entity("202")),
            ]),
          ],
        };

        const result = await converter.processParserResult(parserResult, 1, 10);

        expect(result.query).toContain(" OR ");
        expect(result.query).toContain("NOT EXISTS");
        expect(result.query).toContain("neg1000_lh_descendants");
      });

      it("should handle negation within || OR blocks", async () => {
        // (101 > 1190 > ?1 AND !?1 > 1199 > ?) || (102 > 1191 > 201)
        const parserResult: GELIRResult = {
          type: "or_blocks",
          content: [
            factsIR([
              atom(entity("101"), entity("1190"), variable(1)),
              negatedAtom(variable(1), entity("1199"), variable(-1, true)),
            ]),
            factsIR([atom(entity("102"), entity("1191"), entity("201"))]),
          ],
        };

        const result = await converter.processParserResult(parserResult, 1, 10);

        expect(result.query).toContain("UNION");
        expect(result.query).toContain("NOT EXISTS");
      });
    });

    describe("Collection scoping coexistence", () => {
      it("should combine collection filter with negation", async () => {
        const statements: GELAtom[] = [
          atom(entity("101"), entity("5448"), variable(1)),
          negatedAtom(variable(1), entity("1199"), variable(-1, true)),
        ];
        const filterOptions = { collections: ["500001", "500002"] };

        const result = await converter.processGellishQuery(
          statements,
          1,
          10,
          filterOptions,
        );

        expect(result.query).toContain("NOT EXISTS");
        expect(result.query).toContain("f.collection_uid = ANY($collections)");
        expect(result.params.collections).toEqual(["500001", "500002"]);
      });
    });
  });

  describe("Boolean OR Operators (Task 2.3)", () => {
    describe("OR Statements (| operator)", () => {
      it("should generate OR clause for two statement alternatives", async () => {
        // GEL: 101 > 1190 > 201 | 102 > 1191 > 202
        const parserResult: GELIRResult = {
          type: "or_statements",
          content: [
            factsIR([atom(entity("101"), entity("1190"), entity("201"))]),
            factsIR([atom(entity("102"), entity("1191"), entity("202"))]),
          ],
        };

        const result = await converter.processParserResult(parserResult, 1, 10);

        // Should have OR in the WHERE clause
        expect(result.query).toContain(" OR ");
        // Should have CTEs for both alternatives
        expect(result.query).toContain("lh0_descendants");
        expect(result.query).toContain("lh1000_descendants");
      });

      it("should handle multiple facts per alternative with AND", async () => {
        // GEL: (101 > 1190 > ?2 AND ?2 > 5935 > 40043) | (102 > 1191 > 201)
        const parserResult: GELIRResult = {
          type: "or_statements",
          content: [
            factsIR([
              atom(entity("101"), entity("1190"), variable(2)),
              atom(variable(2), entity("5935"), entity("40043")),
            ]),
            factsIR([atom(entity("102"), entity("1191"), entity("201"))]),
          ],
        };

        const result = await converter.processParserResult(parserResult, 1, 10);

        // Should have OR between the two alternatives
        expect(result.query).toContain(" OR ");
        // First alternative should have AND between its two facts
        expect(result.query).toContain(" AND ");
      });
    });

    describe("OR Blocks (|| operator)", () => {
      it("should generate UNION for two blocks", async () => {
        // GEL: 101 > 1190 > 201 || 102 > 1191 > 202
        const parserResult: GELIRResult = {
          type: "or_blocks",
          content: [
            factsIR([atom(entity("101"), entity("1190"), entity("201"))]),
            factsIR([atom(entity("102"), entity("1191"), entity("202"))]),
          ],
        };

        const result = await converter.processParserResult(parserResult, 1, 10);

        // Should use UNION
        expect(result.query).toContain("UNION");
        // Each block should be wrapped in parentheses
        expect(result.query).toMatch(/\([\s\S]*SELECT f\.\*[\s\S]*\)/);
      });

      it("should handle blocks with multiple statements using CTE chain", async () => {
        // GEL: (101 > 1190 > ?2 AND ?2 > 5935 > 40043) || (102 > 1191 > 201)
        const parserResult: GELIRResult = {
          type: "or_blocks",
          content: [
            factsIR([
              atom(entity("101"), entity("1190"), variable(2)),
              atom(variable(2), entity("5935"), entity("40043")),
            ]),
            factsIR([atom(entity("102"), entity("1191"), entity("201"))]),
          ],
        };

        const result = await converter.processParserResult(parserResult, 1, 10);

        // Should use UNION
        expect(result.query).toContain("UNION");
        // First block should use CTE chain for multi-statement (ph_2 CTE)
        expect(result.query).toContain("ph_2 AS");
        expect(result.query).toContain("IN (SELECT uid FROM ph_2)");
      });

      it("should apply pagination to final UNION result", async () => {
        const parserResult: GELIRResult = {
          type: "or_blocks",
          content: [
            factsIR([atom(entity("101"), entity("1190"), entity("201"))]),
            factsIR([atom(entity("102"), entity("1191"), entity("202"))]),
          ],
        };

        const result = await converter.processParserResult(parserResult, 2, 20);

        // Pagination should be at the end (after UNION)
        expect(result.params.pageSize).toBe(20);
        expect(result.params.offset).toBe(20); // page 2, offset = (2-1) * 20
        // LIMIT/OFFSET should appear after UNION
        expect(result.query).toMatch(/UNION[\s\S]*LIMIT/);
      });
    });
  });

  describe("Exact-match modifier (#891)", () => {
    const exactEntity = (uid: Uid): EntityRef => ({
      kind: "entity",
      uid,
      matchMode: "exact",
    });

    it("single-statement: exact rel emits a single-row CTE (no recursive cone)", async () => {
      const result = await converter.processGellishQuery(
        [atom(entity("101"), exactEntity("4800"), variable(1))],
        1,
        10,
      );

      // single-row CTE under the same _descendants name
      expect(result.query).toMatch(
        /rel0_descendants AS \(\s*SELECT '4800' COLLATE "C" as uid\s*\)/,
      );
      // and NOT the recursive cone for that CTE
      expect(result.query).not.toMatch(
        /rel0_descendants AS \(\s*SELECT '4800' COLLATE "C" as uid\s*UNION ALL/,
      );
      // constraint still references the CTE unchanged
      expect(result.query).toContain(
        "f.rel_type_uid IN (SELECT uid FROM rel0_descendants)",
      );
    });

    it("single-statement: default (no marker) still emits the recursive cone", async () => {
      const result = await converter.processGellishQuery(
        [atom(entity("101"), entity("4800"), variable(1))],
        1,
        10,
      );

      expect(result.query).toMatch(
        /rel0_descendants AS \(\s*SELECT '4800' COLLATE "C" as uid\s*UNION ALL/,
      );
      expect(result.query).toContain("f.rel_type_uid = '1146'");
    });

    it("multi-statement: exact rel in the result statement is not expanded", async () => {
      // ?1 > 1225 > 550023  |  1000000083 > =4800 > ?1  (the #890 fix shape)
      const result = await converter.processGellishQuery(
        [
          atom(variable(1), entity("1225"), entity("550023")),
          atom(entity("1000000083"), exactEntity("4800"), variable(1)),
        ],
        1,
        10,
      );

      expect(result.query).toMatch(
        /rel1_descendants AS \(\s*SELECT '4800' COLLATE "C" as uid\s*\)/,
      );
      expect(result.query).not.toMatch(
        /rel1_descendants AS \(\s*SELECT '4800' COLLATE "C" as uid\s*UNION ALL/,
      );
      // the non-exact positions keep their cones
      expect(result.query).toMatch(
        /rel0_descendants AS \(\s*SELECT '1225' COLLATE "C" as uid\s*UNION ALL/,
      );
    });

    it("negated atom: exact rel is not expanded in the NOT EXISTS pattern", async () => {
      const negated: GELAtom = {
        ...atom(variable(1), exactEntity("1393"), variable(1)),
        negate: true,
      };
      // positive definer + negated exact
      const result = await converter.processGellishQuery(
        [atom(entity("101"), entity("5444"), variable(1)), negated],
        1,
        10,
      );

      expect(result.query).toMatch(
        /neg1_rel_descendants AS \(\s*SELECT '1393' COLLATE "C" as uid\s*\)/,
      );
      expect(result.query).not.toMatch(
        /neg1_rel_descendants AS \(\s*SELECT '1393' COLLATE "C" as uid\s*UNION ALL/,
      );
    });
  });

  describe("UIDs go into the SQL as text (#30)", () => {
    it("quotes a # number, in a recursive seed with the columns' collation", async () => {
      const result = await converter.processGellishQuery(
        [atom(variable(1), entity("5025"), entity("#34E-1"))],
        1,
        10,
      );
      expect(result.query).toContain(`SELECT '#34E-1' COLLATE "C" as uid`);
      expect(result.query).toContain(`SELECT '5025' COLLATE "C" as uid`);
      // never unquoted, never cast to a whole number
      expect(result.query).not.toMatch(/SELECT #34E-1|::BIGINT|::bigint/);
    });

    it("quotes an exact # number as a single-row CTE", async () => {
      const result = await converter.processGellishQuery(
        [
          atom(variable(1), entity("5025"), {
            kind: "entity",
            uid: "#340E-2",
            matchMode: "exact",
          }),
        ],
        1,
        10,
      );
      expect(result.query).toMatch(
        /rh0_descendants AS \(\s*SELECT '#340E-2' COLLATE "C" as uid\s*\)/,
      );
    });

    it("refuses to write anything that is not a UID into the SQL", async () => {
      await expect(
        converter.processGellishQuery(
          [atom(variable(1), entity("5025"), entity("1; DROP TABLE facts"))],
          1,
          10,
        ),
      ).rejects.toThrow(/Not a UID/);
    });
  });
});
