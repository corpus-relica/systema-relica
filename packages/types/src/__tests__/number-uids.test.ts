/**
 * Gellish `#` numbers (#28, MDR-003): a number's UID from its written text,
 * back again, and its kind. The round trip over every number UID of
 * Gellish 2020 is in `gellish-2020-numbers.test.ts`.
 */
import {
  MAX_NUMBER_DECIMALS,
  MAX_NUMBER_DIGITS,
  canonicalNumberUid,
  compareNumberUids,
  decimalsOf,
  howToWriteNumber,
  numberKindOf,
  numberPartsOf,
  numberUidOf,
  writtenTextOf,
} from "../number-uids";
import { isNumberUidShape, uidSchema } from "../uid";
import { NUMBER_KINDS } from "../uid-constants";

/** Written text, its UID, and the kind the UID gives. */
const NUMBERS: [text: string, uid: string, kind: string][] = [
  ["0", "#0", NUMBER_KINDS.integer],
  ["7", "#7", NUMBER_KINDS.natural],
  ["42", "#42", NUMBER_KINDS.natural],
  ["1000000", "#1000000", NUMBER_KINDS.natural],
  ["-7", "#-7", NUMBER_KINDS.integer],
  ["-101", "#-101", NUMBER_KINDS.integer],
  ["3.4", "#34E-1", NUMBER_KINDS.decimals[1]],
  ["3.40", "#340E-2", NUMBER_KINDS.decimals[2]],
  ["3.400", "#3400E-3", NUMBER_KINDS.decimals[3]],
  ["3.4000", "#34000E-4", NUMBER_KINDS.decimals[4]],
  ["3.40000", "#340000E-5", NUMBER_KINDS.rational],
  ["-10.1", "#-101E-1", NUMBER_KINDS.decimals[1]],
  ["0.5", "#5E-1", NUMBER_KINDS.decimals[1]],
  ["-0.5", "#-5E-1", NUMBER_KINDS.decimals[1]],
  ["0.05", "#5E-2", NUMBER_KINDS.decimals[2]],
  ["0.50", "#50E-2", NUMBER_KINDS.decimals[2]],
  ["0.000001", "#1E-6", NUMBER_KINDS.rational],
  ["0.0", "#0E-1", NUMBER_KINDS.decimals[1]],
  ["0.00", "#0E-2", NUMBER_KINDS.decimals[2]],
  ["10.0", "#100E-1", NUMBER_KINDS.decimals[1]],
  ["148.375", "#148375E-3", NUMBER_KINDS.decimals[3]],
];

describe("a number's UID", () => {
  it.each(NUMBERS)("%s is %s", (text, uid) => {
    expect(numberUidOf(text)).toBe(uid);
  });

  it.each(NUMBERS)("%s reads back from its UID", (text, uid) => {
    expect(writtenTextOf(uid)).toBe(text);
  });

  it("gives 3.4 and 3.40 different UIDs", () => {
    expect(numberUidOf("3.4")).not.toBe(numberUidOf("3.40"));
  });

  it.each([
    ["nothing", ""],
    ["a space", " "],
    ["a space before", " 3"],
    ["a space after", "3 "],
    ["a plus sign", "+3"],
    ["no digit before the point", ".5"],
    ["no digit after the point", "5."],
    ["a lone point", "."],
    ["an exponent", "1e6"],
    ["a capital exponent", "1E6"],
    ["grouping", "1,000"],
    ["a decimal comma", "3,4"],
    ["a space in the digits", "1 000"],
    ["a fraction", "1/2"],
    ["a mixed fraction", "3 2/8"],
    ["leading zeros", "007"],
    ["a leading zero before decimals", "03.40"],
    ["two zeros before the point", "00.5"],
    ["negative zero", "-0"],
    ["negative zero with decimals", "-0.0"],
    ["a lone minus", "-"],
    ["two minus signs", "--5"],
    ["two points", "1.2.3"],
    ["hexadecimal", "0x10"],
    ["a word", "abc"],
    ["not a number", "NaN"],
    ["infinity", "Infinity"],
    ["full-width digits", "３.４"],
    ["Arabic-Indic digits", "٣"],
    ["a UID", "#34E-1"],
    ["a line break after", "3\n"],
  ])("refuses %s", (_label, text) => {
    expect(numberUidOf(text)).toBeNull();
  });

  it("refuses what isn't text", () => {
    const loose = (value: unknown) => value as string;
    expect(numberUidOf(loose(3.4))).toBeNull();
    expect(numberUidOf(loose(null))).toBeNull();
    expect(numberUidOf(loose(undefined))).toBeNull();
  });

  it(`takes ${MAX_NUMBER_DIGITS} digits and no more`, () => {
    const most = "1".repeat(MAX_NUMBER_DIGITS);
    expect(numberUidOf(most)).toBe(`#${most}`);
    expect(numberUidOf(`${most}1`)).toBeNull();
    // Leading zeros of a decimal aren't digits of the UID.
    expect(numberUidOf(`0.${most}`)).toBe(`#${most}E-${MAX_NUMBER_DIGITS}`);
    expect(numberUidOf(`1.${most}`)).toBeNull();
  });

  it(`takes ${MAX_NUMBER_DECIMALS} decimals and no more`, () => {
    const most = `${"0".repeat(MAX_NUMBER_DECIMALS - 1)}1`;
    expect(numberUidOf(`0.${most}`)).toBe(`#1E-${MAX_NUMBER_DECIMALS}`);
    expect(numberUidOf(`0.0${most}`)).toBeNull();
  });
});

describe("accepted text is its own canonical writing", () => {
  // Every sign, whole part and decimals from small alphabets: 2 × 7 × 8.
  const wholes = ["0", "1", "9", "10", "42", "100", "907"];
  const decimals = ["", "0", "5", "00", "05", "50", "125", "00001"];
  const texts = ["", "-"].flatMap((sign) =>
    wholes.flatMap((whole) =>
      decimals.map(
        (decimal) => `${sign}${whole}${decimal ? `.${decimal}` : ""}`,
      ),
    ),
  );

  it("reads every accepted text back unchanged, and refuses only negative zeros", () => {
    const refused: string[] = [];
    for (const text of texts) {
      const uid = numberUidOf(text);
      if (uid === null) {
        refused.push(text);
        continue;
      }
      expect(writtenTextOf(uid)).toBe(text);
      expect(canonicalNumberUid(uid)).toBe(uid);
    }
    expect(refused).toEqual(["-0", "-0.0", "-0.00"]);
  });

  it("gives every accepted text its own UID", () => {
    const uids = texts.map(numberUidOf).filter((uid) => uid !== null);
    expect(new Set(uids).size).toBe(uids.length);
  });
});

describe("uidSchema takes the canonical form only", () => {
  it.each(NUMBERS)("%s: %s is a UID", (_text, uid) => {
    expect(isNumberUidShape(uid)).toBe(true);
    expect(uidSchema.safeParse(uid).success).toBe(true);
  });

  // Every sign, digits and exponent from small alphabets, canonical or not:
  // the shape accepts exactly the writings that are their own canonical UID.
  const signs = ["", "-"];
  const digits = ["0", "00", "1", "01", "5", "10", "123", "1".repeat(40)];
  const exponents = [
    "",
    "E-0",
    "E-1",
    "E-01",
    "E-10",
    "E-99",
    "E-100",
    "E+0",
    "E+1",
    "E+6",
  ];
  const written = signs.flatMap((sign) =>
    digits.flatMap((digit) =>
      exponents.map((exponent) => `#${sign}${digit}${exponent}`),
    ),
  );

  it("accepts a writing exactly when it is its own canonical UID", () => {
    const accepted = written.filter((uid) => isNumberUidShape(uid));
    const canonical = written.filter((uid) => canonicalNumberUid(uid) === uid);
    expect(accepted).toEqual(canonical);
    // 0, 1, 5, 10, 123 and the 40 digits, negative but for 0, each plain or
    // with one of three exponents: 11 × 4.
    expect(accepted).toHaveLength(44);
  });

  it("refuses a 41st digit", () => {
    expect(isNumberUidShape(`#${"1".repeat(41)}`)).toBe(false);
  });
});

describe("reading Gellish's own writing", () => {
  it.each([
    ["#1E+6", "1000000", "#1000000"],
    ["#1E+9", "1000000000", "#1000000000"],
    ["#1E+24", `1${"0".repeat(24)}`, `#1${"0".repeat(24)}`],
    ["#5E+3", "5000", "#5000"],
    ["#007", "7", "#7"],
    ["#-0", "0", "#0"],
    ["#0E+3", "0", "#0"],
    ["#3E-01", "0.3", "#3E-1"],
    ["#34E-0", "34", "#34"],
    ["#034E-1", "3.4", "#34E-1"],
  ])("%s is %s, the UID %s", (written, text, uid) => {
    expect(writtenTextOf(written)).toBe(text);
    expect(canonicalNumberUid(written)).toBe(uid);
  });

  it.each([
    ["a point in the digits (a 2020 typo)", "#1.490E-3"],
    ["two exponents (a 2020 typo)", "#225E-4-2"],
    ["no #", "34E-1"],
    ["a digit UID", "730000"],
    ["a lone #", "#"],
    ["a lower-case e", "#34e-1"],
    ["an exponent with no sign", "#34E1"],
    ["a space", "#34 E-1"],
    ["nothing", ""],
  ])("refuses %s", (_label, written) => {
    expect(numberPartsOf(written)).toBeNull();
    expect(writtenTextOf(written)).toBeNull();
    expect(canonicalNumberUid(written)).toBeNull();
    expect(numberKindOf(written)).toBeNull();
    expect(decimalsOf(written)).toBeNull();
  });

  it("has no canonical UID for a number over the limits", () => {
    expect(writtenTextOf("#1E+40")).toBe(`1${"0".repeat(40)}`);
    expect(canonicalNumberUid("#1E+40")).toBeNull();
    expect(canonicalNumberUid("#1E-100")).toBeNull();
  });

  it("gives the parts", () => {
    expect(numberPartsOf("#-101E-1")).toEqual({
      negative: true,
      mantissa: "101",
      exponent: -1,
    });
    expect(numberPartsOf("#1E+6")).toEqual({
      negative: false,
      mantissa: "1",
      exponent: 6,
    });
    // A zero is never negative, and "E-0" is no exponent (not -0).
    expect(numberPartsOf("#-0E-0")).toEqual({
      negative: false,
      mantissa: "0",
      exponent: 0,
    });
  });
});

describe("a number's kind follows from its UID", () => {
  it.each(NUMBERS)("%s (%s) is a %s", (_text, uid, kind) => {
    expect(numberKindOf(uid)).toBe(kind);
  });

  it("counts the decimals written", () => {
    expect(decimalsOf("#34")).toBe(0);
    expect(decimalsOf("#34E-1")).toBe(1);
    expect(decimalsOf("#340E-2")).toBe(2);
    expect(decimalsOf("#1E+6")).toBe(0);
  });

  it("reads a power of ten as a natural number", () => {
    expect(numberKindOf("#1E+6")).toBe(NUMBER_KINDS.natural);
  });
});

describe("value order", () => {
  it("sorts by value, not by text or length", () => {
    const sorted = [
      "#10",
      "#34E-1",
      "#-5",
      "#9",
      "#0",
      "#-101E-1",
      "#5E-1",
      "#1000000",
      "#-5E-1",
      "#1E-6",
      "#99E-1",
    ].sort(compareNumberUids);
    expect(sorted).toEqual([
      "#-101E-1",
      "#-5",
      "#-5E-1",
      "#0",
      "#1E-6",
      "#5E-1",
      "#34E-1",
      "#9",
      "#99E-1",
      "#10",
      "#1000000",
    ]);
  });

  it("puts equal values in the order of decimals written", () => {
    expect(["#3400E-3", "#34E-1", "#340E-2"].sort(compareNumberUids)).toEqual([
      "#34E-1",
      "#340E-2",
      "#3400E-3",
    ]);
    expect(["#0E-2", "#0", "#0E-1"].sort(compareNumberUids)).toEqual([
      "#0",
      "#0E-1",
      "#0E-2",
    ]);
    expect(compareNumberUids("#34E-1", "#34E-1")).toBe(0);
  });

  it("is exact past what a float holds", () => {
    const big = "9".repeat(MAX_NUMBER_DIGITS);
    expect(compareNumberUids(`#${big}`, `#${big.slice(0, -1)}8`)).toBe(1);
    expect(compareNumberUids("#1E-99", "#2E-99")).toBe(-1);
    expect(compareNumberUids("#1E-99", "#0")).toBe(1);
  });

  it("throws on what isn't a number UID", () => {
    expect(() => compareNumberUids("#34E-1", "730000")).toThrow(
      "730000 isn't a number UID",
    );
    expect(() => compareNumberUids("3.4", "#34E-1")).toThrow(
      "3.4 isn't a number UID",
    );
  });
});

describe("howToWriteNumber (#31: one wording for methods and forms)", () => {
  it.each([
    ["+3", 'leave out the "+": "3"'],
    [".5", 'write it "0.5"'],
    ["-.5", 'write it "-0.5"'],
    ["5.", 'write it "5" or "5.0" (two different numbers)'],
    ["-0", 'zero has no sign: write it "0"'],
    ["007", 'leave out the leading zeros: "7"'],
    ["03.4", 'leave out the leading zeros: "3.4"'],
    ["1".repeat(41), "a number has at most 40 digits and 99 decimals"],
    [
      "1,000",
      "write plain digits with an optional - in front and one decimal point, like 3.4, -10.1 or 0.5 (no grouping, no exponent, no unit)",
    ],
    [
      "1e6",
      "write plain digits with an optional - in front and one decimal point, like 3.4, -10.1 or 0.5 (no grouping, no exponent, no unit)",
    ],
  ])("%p: %s", (text, advice) => {
    expect(numberUidOf(text)).toBeNull();
    expect(howToWriteNumber(text)).toBe(advice);
  });
});
