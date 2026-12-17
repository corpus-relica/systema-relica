import { BINDING_FUNCTIONS } from "../native-registry";
import type { MethodContext } from "../../method-runtime.types";
import type { Uid } from "@relica/types";

/** #1269: binding functions give a `let` a value the DSL can't compute. */
describe("BINDING_FUNCTIONS", () => {
  describe("dateOf", () => {
    const dateOf = BINDING_FUNCTIONS.dateOf;

    it("gives the date's UID and its MM/DD/YYYY name", () => {
      expect(dateOf([1996, 2, 19])).toEqual({
        uid: "19960219",
        name: "02/19/1996",
      });
      expect(dateOf([2026, 10, 1])).toEqual({
        uid: "20261001",
        name: "10/01/2026",
      });
    });

    it("takes numbers given as text (params from a form or script)", () => {
      expect(dateOf(["1996", "2", "19"])).toEqual({
        uid: "19960219",
        name: "02/19/1996",
      });
    });

    it("knows leap years", () => {
      expect(dateOf([2024, 2, 29]).uid).toBe("20240229");
      expect(() => dateOf([2023, 2, 29])).toThrow(
        "February 29, 2023 isn't a date",
      );
      expect(() => dateOf([1900, 2, 29])).toThrow(
        "February 29, 1900 isn't a date",
      );
    });

    it("refuses days and months that don't exist", () => {
      expect(() => dateOf([1996, 2, 30])).toThrow(
        "February 30, 1996 isn't a date",
      );
      expect(() => dateOf([1996, 4, 31])).toThrow(
        "April 31, 1996 isn't a date",
      );
      expect(() => dateOf([1996, 1, 0])).toThrow(
        "January 0, 1996 isn't a date",
      );
      expect(() => dateOf([1996, 13, 1])).toThrow("13 isn't a month (1–12)");
    });

    it("refuses years Archivist doesn't read as dates", () => {
      expect(() => dateOf([1499, 12, 31])).toThrow(
        "1499 is outside the years a date can have (1500–2999)",
      );
      expect(() => dateOf([3000, 1, 1])).toThrow(/outside the years/);
      expect(dateOf([1500, 1, 1]).uid).toBe("15000101");
      expect(dateOf([2999, 12, 31]).uid).toBe("29991231");
    });

    it("refuses anything that isn't a whole number", () => {
      expect(() => dateOf([1996.5, 2, 19])).toThrow(
        "the year must be a whole number",
      );
      expect(() => dateOf([1996, "Feb", 19])).toThrow(
        "the month must be a whole number",
      );
      expect(() => dateOf([1996, 2, undefined])).toThrow(
        "the day must be a whole number",
      );
      expect(() => dateOf([1996, 2])).toThrow(
        "dateOf expects 3 argument(s); got 2",
      );
    });
  });

  describe("firstWords", () => {
    const firstWords = BINDING_FUNCTIONS.firstWords;

    it("keeps the first n words and marks the cut", () => {
      expect(
        firstWords(["Let's see. Target left work at 5:01 PM.", 4]),
      ).toEqual({
        name: "Let's see. Target left…",
      });
    });

    it("adds nothing when the text is short enough, and collapses spaces", () => {
      expect(firstWords(["  Yes.  ", 4])).toEqual({ name: "Yes." });
      expect(firstWords(["one  two\nthree", 3])).toEqual({
        name: "one two three",
      });
    });

    it("reads a ref's name as its text", () => {
      expect(firstWords([{ uid: null, name: "a b c" }, 2])).toEqual({
        name: "a b…",
      });
    });

    it("refuses an empty text or a count under 1", () => {
      expect(() => firstWords(["   ", 3])).toThrow(
        "firstWords: the text is empty",
      );
      expect(() => firstWords(["a", 0])).toThrow("at least 1");
    });
  });

  describe("definitionOr (#1262)", () => {
    const definitionOr = BINDING_FUNCTIONS.definitionOr;

    function ctxWith(
      rows: Record<string, unknown>[],
      visibleCollections = ["7"],
    ) {
      const execQuery = jest.fn(async () => rows);
      const ctx = {
        graphService: { execQuery },
        visibleCollections,
      } as unknown as MethodContext;
      return { ctx, execQuery };
    }

    const self = { uid: "31", name: "poodle" };
    const from = { uid: "30", name: "dog" };

    it("gives the given text, trimmed, without reading the graph", async () => {
      const { ctx, execQuery } = ctxWith([]);
      await expect(
        definitionOr(["  that is small ", self, from], ctx),
      ).resolves.toEqual({
        name: "that is small",
      });
      expect(execQuery).not.toHaveBeenCalled();
    });

    it("else carries the old fact's clause, read in the caller's collections", async () => {
      const { ctx, execQuery } = ctxWith([
        { partial_definition: "that has curly fur", rh_object_name: "dog" },
      ]);
      await expect(definitionOr([undefined, self, from], ctx)).resolves.toEqual(
        {
          name: "that has curly fur",
        },
      );
      expect(execQuery).toHaveBeenCalledWith(
        expect.stringContaining("rel_type_uid = '1146'"),
        ["31", "30", ["7"]],
      );
    });

    it("drops a leading 'is a(n) <old supertype>' from an older Relica fact", async () => {
      const { ctx } = ctxWith([
        {
          partial_definition: "is a dog that has curly fur",
          rh_object_name: "dog",
        },
      ]);
      expect((await definitionOr(["", self, from], ctx)).name).toBe(
        "that has curly fur",
      );
      const { ctx: an } = ctxWith([
        {
          partial_definition: "Is an animal (pet) that barks",
          rh_object_name: "animal (pet)",
        },
      ]);
      expect((await definitionOr(["", self, from], an)).name).toBe(
        "that barks",
      );
    });

    it("is blank when there's nothing to carry, or nothing visible", async () => {
      const { ctx } = ctxWith([]);
      expect((await definitionOr([undefined, self, from], ctx)).name).toBe("");
      const { ctx: empty, execQuery } = ctxWith(
        [{ partial_definition: "x" }],
        [],
      );
      expect((await definitionOr([undefined, self, from], empty)).name).toBe(
        "",
      );
      expect(execQuery).not.toHaveBeenCalled();
    });

    it("takes UIDs as params too, and refuses a non-UID", async () => {
      const { ctx, execQuery } = ctxWith([]);
      await definitionOr([undefined, "31", "30"], ctx);
      expect(execQuery).toHaveBeenCalledWith(expect.any(String), [
        "31",
        "30",
        ["7"],
      ]);
      // A UID is text: a JSON number is refused, never converted
      await expect(definitionOr([undefined, "31", 30], ctx)).rejects.toThrow(
        "definitionOr: the old supertype must be a UID",
      );
      await expect(
        definitionOr([undefined, "poodle", from], ctx),
      ).rejects.toThrow("definitionOr: the thing must be a UID");
    });
  });

  describe("carriedPartial / carriedFull (#1262)", () => {
    const partial = BINDING_FUNCTIONS.carriedPartial;
    const full = BINDING_FUNCTIONS.carriedFull;

    function ctxWith(
      rows: Record<string, unknown>[],
      visibleCollections = ["7"],
    ) {
      const execQuery = jest.fn(async () => rows);
      const ctx = {
        graphService: { execQuery },
        visibleCollections,
      } as unknown as MethodContext;
      return { ctx, execQuery };
    }

    const fido = { uid: "50", name: "Fido" };
    const poodle = { uid: "31", name: "poodle" };
    const toy = { uid: "32", name: "toy dog" };

    it("carries a description as it is when it doesn't name the old kind", async () => {
      const { ctx, execQuery } = ctxWith([
        { text: "the neighbour's dog", rh_object_name: "poodle" },
      ]);
      expect(await partial([fido, poodle, toy], ctx)).toEqual({
        name: "the neighbour's dog",
      });
      expect(execQuery).toHaveBeenCalledWith(
        expect.stringContaining("partial_definition AS text"),
        ["50", "31", ["7"]],
      );
      await full([fido, poodle, toy], ctx);
      expect(execQuery).toHaveBeenLastCalledWith(
        expect.stringContaining("full_definition AS text"),
        ["50", "31", ["7"]],
      );
    });

    it("makes a leading 'is a <old kind>' name the new kind", async () => {
      const { ctx } = ctxWith([
        { text: "is a poodle that lives next door", rh_object_name: "poodle" },
      ]);
      expect((await full([fido, poodle, toy], ctx)).name).toBe(
        "is a toy dog that lives next door",
      );
      const { ctx: an } = ctxWith([
        { text: "Is a poodle", rh_object_name: "poodle" },
      ]);
      expect(
        (await full([fido, poodle, { uid: "33", name: "Airedale" }], an)).name,
      ).toBe("is an Airedale");
    });

    it("is blank when there's nothing to carry, or nothing visible", async () => {
      const { ctx } = ctxWith([]);
      expect((await partial([fido, poodle, toy], ctx)).name).toBe("");
      const { ctx: empty, execQuery } = ctxWith([{ text: "x" }], []);
      expect((await full([fido, poodle, toy], empty)).name).toBe("");
      expect(execQuery).not.toHaveBeenCalled();
    });
  });

  describe("unusedValueOf (#1315)", () => {
    const unusedValueOf = BINDING_FUNCTIONS.unusedValueOf;
    const car = { uid: "40", name: "Zephyr's car" };
    const aspect = { uid: "41", name: "Zephyr's car-mass" };

    function ctxWith(
      rows: Record<string, unknown>[],
      onlyUsed: (value: Uid) => boolean,
      visibleCollections = ["7"],
    ) {
      const execQuery = jest.fn(async () => rows);
      const onlyUsedBy = jest.fn(async (value: Uid) => onlyUsed(value));
      const ctx = {
        graphService: { execQuery },
        entityService: { onlyUsedBy },
        visibleCollections,
        defaultCollectionId: "7",
        params: {},
      } as unknown as MethodContext;
      return { ctx, execQuery, onlyUsedBy };
    }

    it("gives the aspect's number when nothing else uses it", async () => {
      const { ctx, execQuery, onlyUsedBy } = ctxWith(
        [{ value: "1000000267", name: "1250" }],
        () => true,
      );

      await expect(unusedValueOf([car, aspect], ctx)).resolves.toEqual({
        uid: "1000000267",
        name: "1250",
      });
      expect(execQuery).toHaveBeenCalledWith(
        expect.stringContaining("p.rel_type_uid = '1727'"),
        ["40", "41", ["7"]],
      );
      expect(onlyUsedBy).toHaveBeenCalledWith(
        "1000000267",
        "41",
        expect.objectContaining({ writableCollections: ["7"] }),
      );
    });

    it("gives nothing when the number is used elsewhere", async () => {
      const { ctx } = ctxWith([{ value: "267", name: "1250" }], () => false);
      await expect(unusedValueOf([car, aspect], ctx)).resolves.toBeNull();
    });

    it("gives nothing when the thing doesn't have the aspect, or sees nothing", async () => {
      const { ctx } = ctxWith([], () => true);
      await expect(unusedValueOf([car, aspect], ctx)).resolves.toBeNull();

      const { ctx: empty, execQuery } = ctxWith([], () => true, []);
      await expect(unusedValueOf([car, aspect], empty)).resolves.toBeNull();
      expect(execQuery).not.toHaveBeenCalled();
    });

    it("takes UIDs given as params", async () => {
      const { ctx, execQuery } = ctxWith([], () => true);
      await unusedValueOf(["40", "41"], ctx);
      expect(execQuery).toHaveBeenCalledWith(expect.any(String), [
        "40",
        "41",
        ["7"],
      ]);
      await expect(unusedValueOf(["car", "41"], ctx)).rejects.toThrow(
        "unusedValueOf: the owner must be a UID",
      );
    });
  });

  /** #1395: numbers named as the library names its values, so equal numbers are one value. */
  describe("numberOf (#28)", () => {
    const numberOf = (value: unknown) => BINDING_FUNCTIONS.numberOf([value]);

    it("gives a written number its # UID and its text as the name", () => {
      expect(numberOf("3.4")).toEqual({ uid: "#34E-1", name: "3.4" });
      expect(numberOf("12000")).toEqual({ uid: "#12000", name: "12000" });
      expect(numberOf("-10.1")).toEqual({ uid: "#-101E-1", name: "-10.1" });
      expect(numberOf("0")).toEqual({ uid: "#0", name: "0" });
      expect(numberOf("0.5")).toEqual({ uid: "#5E-1", name: "0.5" });
    });

    it("keeps trailing zeros: 3.4 and 3.40 are different numbers", () => {
      expect(numberOf("3.40")).toEqual({ uid: "#340E-2", name: "3.40" });
      expect(numberOf("5.0")).toEqual({ uid: "#50E-1", name: "5.0" });
      expect(numberOf("5")).toEqual({ uid: "#5", name: "5" });
    });

    it("drops the spaces around a param's text", () => {
      expect(numberOf(" 30 ")).toEqual({ uid: "#30", name: "30" });
    });

    it("takes a JS number as JavaScript writes it", () => {
      expect(numberOf(30)).toEqual({ uid: "#30", name: "30" });
      expect(numberOf(148.375)).toEqual({
        uid: "#148375E-3",
        name: "148.375",
      });
      // A JSON 3.40 is 3.4 by the time it arrives.
      expect(numberOf(3.4)).toEqual({ uid: "#34E-1", name: "3.4" });
      expect(numberOf(-0)).toEqual({ uid: "#0", name: "0" });
    });

    it("takes a ref's name", () => {
      expect(numberOf({ uid: null, name: "72.4" })).toEqual({
        uid: "#724E-1",
        name: "72.4",
      });
    });

    it("says how to write the commonest slips, and tidies none", () => {
      expect(() => numberOf(".5")).toThrow(
        `numberOf: ".5" isn't a number as it must be written: write it "0.5"`,
      );
      expect(() => numberOf("-.5")).toThrow('write it "-0.5"');
      expect(() => numberOf("5.")).toThrow(
        'write it "5" or "5.0" (two different numbers)',
      );
      expect(() => numberOf("+5")).toThrow('leave out the "+": "5"');
      expect(() => numberOf("007")).toThrow('leave out the leading zeros: "7"');
      expect(() => numberOf("-03.40")).toThrow(
        'leave out the leading zeros: "-3.40"',
      );
      expect(() => numberOf("-0")).toThrow('zero has no sign: write it "0"');
      expect(() => numberOf("-0.00")).toThrow(
        'zero has no sign: write it "0.00"',
      );
    });

    it("refuses what isn't a plain decimal number", () => {
      const rule = /write plain digits with an optional - in front/;
      expect(() => numberOf("abc")).toThrow(
        `numberOf: "abc" isn't a number as it must be written: write plain digits`,
      );
      expect(() => numberOf("not-a-number")).toThrow(rule);
      expect(() => numberOf("1,000")).toThrow(rule);
      expect(() => numberOf("1e3")).toThrow(rule);
      expect(() => numberOf("12 in")).toThrow(rule);
      expect(() => numberOf("3 2/8")).toThrow(rule);
      expect(() => numberOf(1e21)).toThrow(rule);
      expect(() => numberOf(NaN)).toThrow(rule);
      expect(() => numberOf("#34E-1")).toThrow(rule);
    });

    it("refuses a number past the limits", () => {
      expect(() => numberOf("1".repeat(41))).toThrow(
        "a number has at most 40 digits and 99 decimals",
      );
    });

    it("refuses a missing number", () => {
      expect(() => numberOf(undefined)).toThrow(
        "numberOf: the number is missing",
      );
      expect(() => numberOf("")).toThrow("the number is missing");
      expect(() => numberOf("   ")).toThrow("the number is missing");
    });

    it("takes exactly one argument", () => {
      expect(() => BINDING_FUNCTIONS.numberOf([])).toThrow(
        "numberOf expects 1 argument(s); got 0",
      );
    });
  });

  describe("numberKindOf (#28)", () => {
    const NAMES: Record<string, string[]> = {
      "920245": ["natural number"],
      "920005": ["integer number"],
      "928233": ["rational number with one decimal"],
      "928234": ["rational number with two decimals"],
      "928235": ["rational number with three decimals"],
      "928236": ["rational number with four decimal"],
      "920008": ["rational number"],
    };
    const ctxWith = (names: Record<string, string[]> = NAMES) => {
      const getNames = jest.fn(async (uid: string) => names[uid] ?? []);
      const ctx = {
        gellishBaseService: { getNames },
      } as unknown as MethodContext;
      return { ctx, getNames };
    };
    const numberKindOf = (value: unknown, ctx = ctxWith().ctx) =>
      BINDING_FUNCTIONS.numberKindOf([value], ctx);

    it.each([
      ["12000", "920245", "natural number"],
      ["0", "920005", "integer number"],
      ["-7", "920005", "integer number"],
      ["3.4", "928233", "rational number with one decimal"],
      ["3.40", "928234", "rational number with two decimals"],
      ["148.375", "928235", "rational number with three decimals"],
      ["0.0001", "928236", "rational number with four decimal"],
      ["0.00001", "920008", "rational number"],
    ])("%s is a %s (%s)", async (text, uid, name) => {
      expect(await numberKindOf(text)).toEqual({ uid, name });
    });

    it("reads the kind's name from the graph, by the kind's UID as text", async () => {
      const { ctx, getNames } = ctxWith({ "920005": ["integer"] });
      expect(await numberKindOf("-7", ctx)).toEqual({
        uid: "920005",
        name: "integer",
      });
      expect(getNames).toHaveBeenCalledWith("920005");
    });

    it("leaves the name empty when the graph has none, for the write to fill", async () => {
      expect(await numberKindOf("3.4", ctxWith({}).ctx)).toEqual({
        uid: "928233",
        name: "",
      });
    });

    it("refuses what numberOf refuses, before reading the graph", async () => {
      const { ctx, getNames } = ctxWith();
      await expect(numberKindOf(".5", ctx)).rejects.toThrow(
        `numberKindOf: ".5" isn't a number as it must be written: write it "0.5"`,
      );
      await expect(numberKindOf(undefined, ctx)).rejects.toThrow(
        "numberKindOf: the number is missing",
      );
      expect(getNames).not.toHaveBeenCalled();
    });
  });

  describe("numberText", () => {
    const numberText = (value: unknown) =>
      BINDING_FUNCTIONS.numberText([value, "length"]).name;

    it("writes numbers as the library does", () => {
      expect(numberText("148.3750")).toBe("148.375");
      expect(numberText("90.0")).toBe("90");
      expect(numberText("007")).toBe("7");
      expect(numberText("+5")).toBe("5");
      expect(numberText("-0.000")).toBe("0");
      expect(numberText(" 30 ")).toBe("30");
      expect(numberText("-2.50")).toBe("-2.5");
      expect(numberText("0.000001")).toBe("0.000001");
    });

    it("takes a number as well as text (params from a script)", () => {
      expect(numberText(30)).toBe("30");
      expect(numberText(148.375)).toBe("148.375");
    });

    it("says how to write a leading or trailing point", () => {
      expect(() => numberText(".5")).toThrow(
        'numberText: write the length ".5" as "0.5"',
      );
      expect(() => numberText("-.5")).toThrow('as "-0.5"');
      expect(() => numberText("5.")).toThrow(
        'numberText: write the length "5." as "5"',
      );
    });

    it("refuses float noise past 6 decimals", () => {
      expect(() => numberText(0.1 + 0.2)).toThrow(
        "numberText: the length 0.30000000000000004 has 17 decimals; round it to at most 6",
      );
      expect(() => numberText("1.0000001")).toThrow(/has 7 decimals/);
    });

    it("refuses anything but a plain decimal, naming it", () => {
      expect(() => numberText("1e3")).toThrow(
        'numberText: the length must be a plain decimal number like 148.375; got "1e3"',
      );
      expect(() => numberText("12 in")).toThrow(/plain decimal/);
      expect(() => numberText(undefined)).toThrow(
        "numberText: the length is missing",
      );
      expect(() => numberText("")).toThrow("the length is missing");
    });

    it("calls the number 'number' when the body names nothing", () => {
      expect(() => BINDING_FUNCTIONS.numberText(["x", ""])).toThrow(
        "the number must be a plain decimal",
      );
    });
  });

  describe("tripleText", () => {
    const tripleText = (...values: unknown[]) =>
      BINDING_FUNCTIONS.tripleText(values).name;

    it("joins three numbers as the library's triples are named", () => {
      expect(tripleText("90", "0", "0")).toBe("90, 0, 0");
      expect(tripleText("10.50", "-0", 2)).toBe("10.5, 0, 2");
    });

    it("names the coordinate that is wrong", () => {
      expect(() => tripleText("1", "two", "3")).toThrow(
        'tripleText: the y must be a plain decimal number like 148.375; got "two"',
      );
      expect(() => tripleText("1", "2", undefined)).toThrow(
        "tripleText: the z is missing",
      );
    });
  });

  describe("angleTripleText", () => {
    const angleTripleText = (...values: unknown[]) =>
      BINDING_FUNCTIONS.angleTripleText(values).name;

    it("turns each angle into [0, 360), so -90 and 270 are one value", () => {
      expect(angleTripleText("-90", "0", "0")).toBe("270, 0, 0");
      expect(angleTripleText("270", "0", "0")).toBe("270, 0, 0");
      expect(angleTripleText("360", "720.25", "-0.5")).toBe("0, 0.25, 359.5");
      expect(angleTripleText("0", "90.0", "180")).toBe("0, 90, 180");
    });

    it("names the angle that is wrong", () => {
      expect(() => angleTripleText("0", ".5", "0")).toThrow(
        'angleTripleText: write the ry ".5" as "0.5"',
      );
    });
  });
});
