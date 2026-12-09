import * as path from "path";
import * as XLSX from "xlsx";
import { lintMethodDSL } from "../dsl/dsl-validator";
import { parseMethodDSL } from "../dsl/method-dsl-parser";
import { BINDING_FUNCTIONS } from "../native/native-registry";

/**
 * #28, MDR-003: the two methods that write a quantity's number, as seed 099
 * carries them. A number's UID follows from its written text, so neither
 * body looks a number up by name any more (`findOrNew` under 928234): both
 * compute the UID and the kind, and write the number's own 1726 only when
 * the caller sees none.
 *
 * This reads the bodies out of the seed file and checks their SHAPE. What
 * they write is checked on a real graph by the content check
 * `content-checks/number-values.content.spec.ts`, which can run once the
 * method runtime handles text UIDs (#30).
 */

const SEED = path.resolve(
  __dirname,
  "../../../../../seed_xls/099_systema relica - Individuals.xlsx",
);
const LH_NAME = 7;
const REL = 9;
const RH_NAME = 13;
const FULL_DEFINITION = 15;

function seededBodies(names: string[]): Record<string, any> {
  // A light parse: values only, which is all the loader reads.
  const workbook = XLSX.readFile(SEED, {
    sheets: "main",
    dense: true,
    cellText: false,
    cellFormula: false,
    cellHTML: false,
    cellStyles: false,
    cellNF: false,
  });
  const rows = XLSX.utils.sheet_to_json<any[]>(workbook.Sheets.main, {
    header: 1,
    raw: true,
    defval: "",
  });
  const found: Record<string, any> = {};
  for (const row of rows) {
    const name = String(row[LH_NAME]);
    if (
      names.includes(name) &&
      String(row[REL]) === "1225" &&
      row[RH_NAME] === "Relica method definition"
    ) {
      if (found[name]) throw new Error(`${name} is defined twice in 099`);
      found[name] = JSON.parse(String(row[FULL_DEFINITION]));
    }
  }
  return found;
}

const allSteps = (steps: any[]): any[] =>
  steps.flatMap((step) => [step, ...allSteps(step.body ?? [])]);

describe("seed 099: the methods that write a number (#28)", () => {
  let bodies: Record<string, any>;
  beforeAll(() => {
    bodies = seededBodies(["addQuantitativeAspect", "setValue"]);
  });

  describe.each(["addQuantitativeAspect", "setValue"])("%s", (name) => {
    let parsed: ReturnType<typeof parseMethodDSL>;
    beforeAll(() => {
      parsed = parseMethodDSL(bodies[name].dsl);
    });
    const binding = (ref: string) =>
      parsed.bindings.find((b: any) => b.name === ref) as any;

    it("is in the seed, parses, and uses only what the runtime knows", () => {
      expect(bodies[name]).toBeDefined();
      expect(lintMethodDSL(parsed)).toEqual([]);
      for (const b of parsed.bindings as any[]) {
        if (b.type === "fn") expect(BINDING_FUNCTIONS).toHaveProperty(b.fn);
      }
    });

    it("computes the number and its kind from the written text", () => {
      expect(binding("$number")).toMatchObject({
        type: "fn",
        fn: "numberOf",
        args: ["$valueStr"],
      });
      expect(binding("$numberKind")).toMatchObject({
        type: "fn",
        fn: "numberKindOf",
        args: ["$valueStr"],
      });
    });

    it("looks no number up by name, and names no number kind", () => {
      expect(parsed.bindings.some((b: any) => b.type === "findOrNew")).toBe(
        false,
      );
      expect(bodies[name].dsl).not.toMatch(/findOrNew|928234|scalarKind/);
    });

    it("writes the number's own 1726 only when the caller sees none", () => {
      expect(binding("$known")).toMatchObject({
        type: "query",
        pattern: { lh: "$number", relUid: "1726", rh: "*", relExact: true },
      });
      const qualifications = allSteps(parsed.steps).filter(
        (s) => s.type === "fact" && s.relUid === "1726",
      );
      expect(qualifications).toEqual([
        expect.objectContaining({ lhRef: "$number", rhRef: "$numberKind" }),
      ]);
      const guarded = parsed.steps.filter(
        (s: any) =>
          s.type === "if" &&
          s.condition.kind === "not_exists" &&
          s.condition.ref === "$known",
      ) as any[];
      expect(guarded).toHaveLength(1);
      expect(guarded[0].body).toEqual(qualifications);
    });

    it("writes the quantity's value as the number, with its unit", () => {
      const values = allSteps(parsed.steps).filter(
        (s) => s.type === "fact" && s.relUid === "5025",
      );
      expect(values).toEqual([
        expect.objectContaining({
          rhRef: "$number",
          metadata: { uom: "$uomRef" },
        }),
      ]);
    });

    it("has no silent skip: a text that isn't a number fails the call", () => {
      // numberOf throws while the bindings resolve, before any step runs.
      expect(allSteps(parsed.steps).some((s) => s.type === "guard")).toBe(
        false,
      );
      expect(() => BINDING_FUNCTIONS.numberOf(["not-a-number"])).toThrow(
        "isn't a number as it must be written",
      );
    });

    it("keeps valueStr as a required text param", () => {
      expect(bodies[name].params).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: "valueStr",
            type: "string",
            required: true,
          }),
        ]),
      );
    });
  });

  it("addQuantitativeAspect keeps its params, its category check and its return", () => {
    const body = bodies.addQuantitativeAspect;
    expect(body.params.map((p: any) => p.name)).toEqual([
      "aspectKindUid",
      "valueStr",
      "unit",
      "unitName",
    ]);
    const parsed = parseMethodDSL(body.dsl);
    expect(parsed.steps[0]).toMatchObject({
      type: "assert",
      validator: "kindInCategoryOf",
    });
    expect(parsed.steps.at(-1)).toEqual({
      type: "return",
      entries: [{ key: "aspect", ref: "$aspect" }],
    });
    expect(body.returns.map((r: any) => r.key)).toEqual(["aspect"]);
  });

  it("setValue removes the old value by exact relation, then writes the new one", () => {
    const body = bodies.setValue;
    expect(body.params.map((p: any) => p.name)).toEqual([
      "valueStr",
      "unit",
      "unitName",
    ]);
    const parsed = parseMethodDSL(body.dsl);
    // The old value facts: exactly 5025, never its subtypes (a deprecate
    // loop over a cone deletes more than it means to).
    expect(
      (parsed.bindings as any[]).find((b) =>
        b.destructuredNames?.includes("$oldValFacts"),
      ),
    ).toMatchObject({
      pattern: { lh: "$entityRef", relUid: "5025", rh: "*", relExact: true },
    });
    const kinds = parsed.steps.map((s: any) => s.type);
    expect(kinds).toEqual(["for_each", "if", "fact", "return"]);
    expect((parsed.steps[0] as any).body).toEqual([
      { type: "deprecate", factRef: "$oldValFact" },
    ]);
    expect(parsed.steps.at(-1)).toEqual({
      type: "return",
      entries: [
        { key: "value", ref: "$number" },
        { key: "aspect", ref: "$entityRef" },
      ],
    });
    expect(body.returns.map((r: any) => r.key)).toEqual(["value", "aspect"]);
  });
});
