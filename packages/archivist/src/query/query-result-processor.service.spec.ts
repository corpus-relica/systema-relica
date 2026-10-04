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

  describe("resolveVariables", () => {
    it("skips anonymous placeholders", () => {
      const variables = new Map<string, Set<number>>([
        ["var_1", new Set([201])],
        ["var_-1", new Set([999])],
      ]);
      const atoms: GELAtom[] = [
        atom(
          { kind: "entity", uid: 101 },
          { kind: "entity", uid: 1190 },
          { kind: "variable", id: -1, anonymous: true },
        ),
        atom(
          { kind: "entity", uid: 101 },
          { kind: "entity", uid: 1190 },
          { kind: "variable", id: 1, anonymous: false },
        ),
      ];

      expect(processor.resolveVariables(variables, atoms)).toEqual([
        {
          uid: 1,
          name: "?1",
          possibleValues: [201],
          isResolved: true,
        },
      ]);
    });

    it("prefers a later explicit label over an earlier fallback name", () => {
      const variables = new Map<string, Set<number>>([
        ["var_1", new Set([201, 202])],
      ]);
      const atoms: GELAtom[] = [
        atom(
          { kind: "entity", uid: 101 },
          { kind: "entity", uid: 1190 },
          { kind: "variable", id: 1, anonymous: false },
        ),
        atom(
          { kind: "variable", id: 1, anonymous: false, label: "Part" },
          { kind: "entity", uid: 5935 },
          { kind: "entity", uid: 40043 },
        ),
      ];

      expect(processor.resolveVariables(variables, atoms)).toEqual([
        {
          uid: 1,
          name: "Part",
          possibleValues: [201, 202],
          isResolved: true,
        },
      ]);
    });
  });
});
