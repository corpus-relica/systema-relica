import type { MethodScriptStep } from "@relica/websocket-contracts";
import {
  bindingOf,
  checkScriptRefs,
  fillRefs,
  fillTarget,
  ScriptRefError,
  StepBinding,
} from "../script-refs";

describe("script references (#1264)", () => {
  const step = (s: Partial<MethodScriptStep>): MethodScriptStep => ({
    target: "1",
    method: "create",
    ...s,
  });

  describe("checkScriptRefs", () => {
    it("accepts references to earlier named steps, in target and nested args", () => {
      expect(() =>
        checkScriptRefs([
          step({ let: "a" }),
          step({ let: "b", target: "$a" }),
          step({ target: "$b.part", args: { uids: ["$a", { x: "$b" }] } }),
        ]),
      ).not.toThrow();
    });

    it("refuses a reference to a later step", () => {
      expect(() =>
        checkScriptRefs([step({ target: "$b" }), step({ let: "b" })]),
      ).toThrow(
        'Step 1 (create) refers to $b, but no earlier step is named "b"',
      );
    });

    it("refuses a reference to a step's own name", () => {
      expect(() =>
        checkScriptRefs([step({ let: "a", args: { x: "$a" } })]),
      ).toThrow(/no earlier step is named "a"/);
    });

    it("refuses two steps with the same name", () => {
      expect(() =>
        checkScriptRefs([
          step({ let: "a" }),
          step({ let: "a", method: "addPart" }),
        ]),
      ).toThrow('Step 2 (a: addPart): another step is already named "a"');
    });

    it("ignores strings that aren't whole references", () => {
      expect(() =>
        checkScriptRefs([step({ args: { name: "$5 fee", other: "$$a" } })]),
      ).not.toThrow();
    });
  });

  describe("bindingOf", () => {
    it("takes the first return value as primary", () => {
      expect(
        bindingOf({ returnMap: { part: "11", compositionFact: "22" } }),
      ).toEqual({
        primary: "11",
        values: { part: "11", compositionFact: "22" },
      });
    });

    it("takes the first item when the first value is a list", () => {
      expect(bindingOf({ returnMap: { xs: ["5", "6"] } }).primary).toBe("5");
    });

    it("falls back to the entity the method made", () => {
      expect(bindingOf({ entityUid: "9" })).toEqual({
        primary: "9",
        values: {},
      });
    });

    it("has no primary when the method returned nothing", () => {
      expect(bindingOf({ createdFacts: ["1"] })).toEqual({
        primary: undefined,
        values: {},
      });
    });
  });

  describe("fillRefs / fillTarget", () => {
    const bindings = new Map<string, StepBinding>([
      ["call", { primary: "100", values: { newEntity: "100", f: "200" } }],
      ["many", { primary: "1", values: { xs: ["1", "2"] } }],
      ["empty", { primary: undefined, values: {} }],
    ]);

    it("fills $name, $name.key, nested values and lists", () => {
      expect(
        fillRefs(
          { a: "$call", b: "$call.f", c: ["$many.xs", { d: "$call" }], n: 3 },
          bindings,
        ),
      ).toEqual({ a: "100", b: "200", c: [["1", "2"], { d: "100" }], n: 3 });
    });

    it("leaves other strings alone and unescapes $$", () => {
      expect(fillRefs({ a: "$5 fee", b: "$$call", c: "x" }, bindings)).toEqual({
        a: "$5 fee",
        b: "$call",
        c: "x",
      });
    });

    it("says which key is missing and which there are", () => {
      expect(() => fillRefs("$call.part", bindings)).toThrow(
        '$call.part: step "call" returned no "part" (it returned newEntity, f)',
      );
    });

    it("refuses $name when the step returned nothing", () => {
      expect(() => fillRefs("$empty", bindings)).toThrow(ScriptRefError);
    });

    it("fills a target, which must be one entity", () => {
      expect(fillTarget("7", bindings)).toBe("7");
      expect(fillTarget("$call.f", bindings)).toBe("200");
      expect(() => fillTarget("$many.xs", bindings)).toThrow(
        "$many.xs is a list of 2; a target must be one entity",
      );
    });
  });
});
