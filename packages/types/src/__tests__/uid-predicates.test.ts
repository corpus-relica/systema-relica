/**
 * The edges of every UID predicate (#27): the old range boundaries, `#`
 * numbers, dates, and inputs that aren't UIDs. The same table is run
 * through the SQL twins in Postgres by `scripts/uid-predicates.check.js`.
 */
import {
  compareUids,
  dayOfUid,
  draftId,
  dayUidOf,
  isDateUid,
  isDayUid,
  isDraftId,
  isLibraryCollection,
  isMintedEntityUid,
  isMintedFactUid,
  isNumberUid,
  isStoredUid,
  isTempUid,
  lowestUid,
  tempUid,
  uidClassOf,
} from "../uid-predicates";
import { UID_EDGE_CASES } from "../uid-edge-cases";

// Inputs a typed caller can't pass; at run time they must answer false.
const loose = (value: unknown) => value as string;

describe("the edge table", () => {
  it.each(UID_EDGE_CASES)("$uid", (edge) => {
    expect({
      temp: isTempUid(edge.uid),
      stored: isStoredUid(edge.uid),
      number: isNumberUid(edge.uid),
      date: isDateUid(edge.uid),
      day: isDayUid(edge.uid),
      library: isLibraryCollection(edge.uid),
      mintedEntity: isMintedEntityUid(edge.uid),
      mintedFact: isMintedFactUid(edge.uid),
      class: uidClassOf(edge.uid),
    }).toEqual({
      temp: edge.temp,
      stored: edge.stored,
      number: edge.number,
      date: edge.date,
      day: edge.day,
      library: edge.library,
      mintedEntity: edge.mintedEntity,
      mintedFact: edge.mintedFact,
      class: edge.class,
    });
  });
});

describe("inputs that aren't UID text", () => {
  it.each([null, undefined])("%p is nothing, and library (global)", (value) => {
    expect(isTempUid(value)).toBe(false);
    expect(isStoredUid(value)).toBe(false);
    expect(isNumberUid(value)).toBe(false);
    expect(isDateUid(value)).toBe(false);
    expect(isDayUid(value)).toBe(false);
    expect(isMintedEntityUid(value)).toBe(false);
    expect(isMintedFactUid(value)).toBe(false);
    expect(uidClassOf(value)).toBeNull();
    expect(isLibraryCollection(value)).toBe(true);
  });

  it.each([5, 1_000_000_000, 2_000_000_000, 20261001, 0])(
    "the number %p answers as no UID at all",
    (value) => {
      expect(isTempUid(loose(value))).toBe(false);
      expect(isStoredUid(loose(value))).toBe(false);
      expect(isDateUid(loose(value))).toBe(false);
      expect(isMintedEntityUid(loose(value))).toBe(false);
      expect(isMintedFactUid(loose(value))).toBe(false);
      expect(uidClassOf(loose(value))).toBeNull();
      expect(isLibraryCollection(loose(value))).toBe(true);
    },
  );
});

describe("dayOfUid and dayUidOf", () => {
  it("reads a day", () => {
    expect(dayOfUid("20261001")).toEqual({ year: 2026, month: 10, day: 1 });
    expect(dayOfUid("15000101")).toEqual({ year: 1500, month: 1, day: 1 });
    expect(dayOfUid("29991231")).toEqual({ year: 2999, month: 12, day: 31 });
    expect(dayOfUid("20260100")).toBeNull();
  });

  it("knows leap years", () => {
    expect(isDayUid("20240229")).toBe(true);
    expect(isDayUid("20230229")).toBe(false);
    expect(isDayUid("19000229")).toBe(false);
    expect(isDayUid("20000229")).toBe(true);
  });

  it("builds a day's UID, or null", () => {
    expect(dayUidOf(2026, 10, 1)).toBe("20261001");
    expect(dayUidOf(1996, 2, 19)).toBe("19960219");
    expect(dayUidOf(2026, 2, 30)).toBeNull();
    expect(dayUidOf(2026, 13, 1)).toBeNull();
    expect(dayUidOf(2026, 0, 1)).toBeNull();
    expect(dayUidOf(1499, 12, 31)).toBeNull();
    expect(dayUidOf(3000, 1, 1)).toBeNull();
    expect(dayUidOf(2026.5, 1, 1)).toBeNull();
  });
});

describe("tempUid", () => {
  it("writes a counter as text", () => {
    expect(tempUid(1)).toBe("1");
    expect(tempUid(99)).toBe("99");
  });

  it.each([0, 100, -1, 1.5, NaN])("refuses %p", (n) => {
    expect(() => tempUid(n)).toThrow(RangeError);
  });
});

describe("draft ids (#31)", () => {
  it("writes a session's draft counter as negative text", () => {
    expect(draftId(1)).toBe("-1");
    expect(draftId(1234)).toBe("-1234");
  });

  it.each([0, -1, 1.5, NaN])("refuses counter %p", (n) => {
    expect(() => draftId(n)).toThrow(RangeError);
  });

  it.each(["-1", "-99", "-100", "-943001"])("knows %p is a draft id", (id) => {
    expect(isDraftId(id)).toBe(true);
  });

  it.each([
    "1",
    "0",
    "-0",
    "-01",
    "- 1",
    "#-1",
    "-1.5",
    "d1",
    "",
    null,
    undefined,
  ])("knows %p isn't", (id) => {
    expect(isDraftId(id as string)).toBe(false);
  });

  it("a draft id is never a UID, temporary or stored", () => {
    expect(isTempUid("-1")).toBe(false);
    expect(isStoredUid("-1")).toBe(false);
  });
});

describe("compareUids", () => {
  // Already in order: digit UIDs numerically, then # numbers by length,
  // then character.
  const sorted = [
    "1",
    "5",
    "99",
    "100",
    "730000",
    "999999999",
    "1000000000",
    "2000000000",
    "9007199254740991",
    "#0",
    "#5",
    "#-101",
    "#5E-1",
    "#34E-1",
  ];

  it("puts digit UIDs in numeric order and # numbers after them", () => {
    expect([...sorted].reverse().sort(compareUids)).toEqual(sorted);
  });

  it("is the order plain text sorting gets wrong", () => {
    expect([...sorted].sort()).not.toEqual(sorted);
    expect(compareUids("730000", "1000000000")).toBeLessThan(0);
    expect(compareUids("99", "100")).toBeLessThan(0);
    expect(compareUids("9007199254740991", "#5")).toBeLessThan(0);
    expect(compareUids("1", "#0")).toBeLessThan(0);
    expect(compareUids("730000", "730000")).toBe(0);
  });

  it("finds the lowest", () => {
    expect(lowestUid(["#5", "1000000000", "730000"])).toBe("730000");
    expect(lowestUid([])).toBeUndefined();
  });
});
