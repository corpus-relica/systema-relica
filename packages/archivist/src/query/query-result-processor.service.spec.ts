import { QueryResultProcessor } from "./query-result-processor.service";
import { GELAtom } from "./gel-ir";

function atom(
  lh: GELAtom["lh"],
  rel: GELAtom["rel"],
  rh: GELAtom["rh"],
): GELAtom {
  return {
    lh,
    rel,
    rh,
    intention:
      lh.kind === "variable" ||
      rel.kind === "variable" ||
      rh.kind === "variable"
        ? "question"
        : "assertion",
  };
}

describe("QueryResultProcessor", () => {
  let processor: QueryResultProcessor;

  beforeEach(() => {
    processor = new QueryResultProcessor();
  });

  describe("processSQLResults", () => {
    it("keeps created_at on the fact", () => {
      const { facts } = processor.processSQLResults([
        {
          fact_uid: "2000000001",
          lh_object_uid: "1001",
          rel_type_uid: "1225",
          rh_object_uid: "730044",
          effective_from: null,
          created_at: "2026-11-29T22:00:00.000Z",
        },
      ]);
      // The export's Created column reads it (#1451).
      expect(facts[0]).toMatchObject({
        created_at: "2026-11-29T22:00:00.000Z",
        effective_from: null,
      });
    });
  });

  describe("resolveVariables", () => {
    it("skips anonymous placeholders", () => {
      const variables = new Map<string, Set<string>>([
        ["var_1", new Set(["201"])],
        ["var_-1", new Set(["999"])],
      ]);
      const atoms: GELAtom[] = [
        atom(
          { kind: "entity", uid: "101" },
          { kind: "entity", uid: "1190" },
          { kind: "variable", id: -1, anonymous: true },
        ),
        atom(
          { kind: "entity", uid: "101" },
          { kind: "entity", uid: "1190" },
          { kind: "variable", id: 1, anonymous: false },
        ),
      ];

      expect(processor.resolveVariables(variables, atoms)).toEqual([
        {
          uid: 1,
          name: "?1",
          possibleValues: ["201"],
          isResolved: true,
        },
      ]);
    });

    it("prefers a later explicit label over an earlier fallback name", () => {
      const variables = new Map<string, Set<string>>([
        ["var_1", new Set(["201", "202"])],
      ]);
      const atoms: GELAtom[] = [
        atom(
          { kind: "entity", uid: "101" },
          { kind: "entity", uid: "1190" },
          { kind: "variable", id: 1, anonymous: false },
        ),
        atom(
          { kind: "variable", id: 1, anonymous: false, label: "Part" },
          { kind: "entity", uid: "5935" },
          { kind: "entity", uid: "40043" },
        ),
      ];

      expect(processor.resolveVariables(variables, atoms)).toEqual([
        {
          uid: 1,
          name: "Part",
          possibleValues: ["201", "202"],
          isResolved: true,
        },
      ]);
    });
  });
});
