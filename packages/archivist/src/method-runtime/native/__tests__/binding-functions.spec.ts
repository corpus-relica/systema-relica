import { BINDING_FUNCTIONS } from "../native-registry";

/** #1269: binding functions give a `let` a value the DSL can't compute. */
describe("BINDING_FUNCTIONS", () => {
  describe("dateOf", () => {
    const dateOf = BINDING_FUNCTIONS.dateOf;

    it("gives the date's UID and its MM/DD/YYYY name", () => {
      expect(dateOf([1996, 2, 19])).toEqual({ uid: 19960219, name: "02/19/1996" });
      expect(dateOf([2026, 10, 1])).toEqual({ uid: 20261001, name: "10/01/2026" });
    });

    it("takes numbers given as text (params from a form or script)", () => {
      expect(dateOf(["1996", "2", "19"])).toEqual({ uid: 19960219, name: "02/19/1996" });
    });

    it("knows leap years", () => {
      expect(dateOf([2024, 2, 29]).uid).toBe(20240229);
      expect(() => dateOf([2023, 2, 29])).toThrow("February 29, 2023 isn't a date");
      expect(() => dateOf([1900, 2, 29])).toThrow("February 29, 1900 isn't a date");
    });

    it("refuses days and months that don't exist", () => {
      expect(() => dateOf([1996, 2, 30])).toThrow("February 30, 1996 isn't a date");
      expect(() => dateOf([1996, 4, 31])).toThrow("April 31, 1996 isn't a date");
      expect(() => dateOf([1996, 1, 0])).toThrow("January 0, 1996 isn't a date");
      expect(() => dateOf([1996, 13, 1])).toThrow("13 isn't a month (1–12)");
    });

    it("refuses years Archivist doesn't read as dates", () => {
      expect(() => dateOf([1499, 12, 31])).toThrow(
        "1499 is outside the years a date can have (1500–2999)",
      );
      expect(() => dateOf([3000, 1, 1])).toThrow(/outside the years/);
      expect(dateOf([1500, 1, 1]).uid).toBe(15000101);
      expect(dateOf([2999, 12, 31]).uid).toBe(29991231);
    });

    it("refuses anything that isn't a whole number", () => {
      expect(() => dateOf([1996.5, 2, 19])).toThrow("the year must be a whole number");
      expect(() => dateOf([1996, "Feb", 19])).toThrow("the month must be a whole number");
      expect(() => dateOf([1996, 2, undefined])).toThrow("the day must be a whole number");
      expect(() => dateOf([1996, 2])).toThrow("dateOf expects 3 argument(s); got 2");
    });
  });

  describe("firstWords", () => {
    const firstWords = BINDING_FUNCTIONS.firstWords;

    it("keeps the first n words and marks the cut", () => {
      expect(firstWords(["Let's see. Target left work at 5:01 PM.", 4])).toEqual({
        name: "Let's see. Target left…",
      });
    });

    it("adds nothing when the text is short enough, and collapses spaces", () => {
      expect(firstWords(["  Yes.  ", 4])).toEqual({ name: "Yes." });
      expect(firstWords(["one  two\nthree", 3])).toEqual({ name: "one two three" });
    });

    it("reads a ref's name as its text", () => {
      expect(firstWords([{ uid: 0, name: "a b c" }, 2])).toEqual({ name: "a b…" });
    });

    it("refuses an empty text or a count under 1", () => {
      expect(() => firstWords(["   ", 3])).toThrow("firstWords: the text is empty");
      expect(() => firstWords(["a", 0])).toThrow("at least 1");
    });
  });
});
