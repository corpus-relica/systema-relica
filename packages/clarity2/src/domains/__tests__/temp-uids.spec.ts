import { describe, it, expect } from "@jest/globals";

import {
  tempAfter,
  tempCounter,
  tempTaker,
  tempsLeftAfter,
} from "../temp-uids";

// #31: a temporary UID is the text "1" to "99"; writers count with numbers.

describe("temporary UIDs (#31)", () => {
  it("count from a temporary UID's text", () => {
    expect(tempCounter("1")).toBe(1);
    expect(tempCounter("99")).toBe(99);
  });

  it("refuse what isn't a temporary UID", () => {
    for (const uid of ["0", "100", "07", "#5", "-1", "", "730000"]) {
      expect(() => tempCounter(uid)).toThrow(/isn't a temporary UID/);
    }
  });

  it("step from one to the next as text, never by joining strings", () => {
    expect(tempAfter("5", 2)).toBe("7");
    expect(tempAfter("9", 1)).toBe("10");
    expect(() => tempAfter("99", 1)).toThrow();
  });

  it("say how many are left", () => {
    expect(tempsLeftAfter("1")).toBe(98);
    expect(tempsLeftAfter("97")).toBe(2);
    expect(tempsLeftAfter("99")).toBe(0);
  });

  it("hand them out in order, after the start or from it", () => {
    const after = tempTaker("8", "The aspects");
    expect([after(), after(), after()]).toEqual(["9", "10", "11"]);
    const from = tempTaker("8", "The points", 0);
    expect([from(), from()]).toEqual(["8", "9"]);
  });

  it("throw only when one past 99 is asked for, naming what needed it", () => {
    const take = tempTaker("98", "The object's aspects and new values");
    expect(take()).toBe("99");
    expect(() => take()).toThrow(
      "The object's aspects and new values need temporary UIDs up to 99; there are too many.",
    );
    expect(() => tempTaker("99", "Nothing")).not.toThrow();
  });
});
