import { EMBED_TEXT_MAX, composeEmbedText, hashEmbedText } from "../embed-text";

const parts = (over: Partial<Parameters<typeof composeEmbedText>[0]> = {}) => ({
  name: "automobile",
  names: [],
  definition: null,
  parents: [],
  ...over,
});

describe("composeEmbedText (#963)", () => {
  it("is the name, its other names and the full definition", () => {
    expect(
      composeEmbedText(
        parts({
          names: ["motorcar", "auto"],
          definition: "is a car intended to transport passengers.",
          parents: ["car"],
        }),
      ),
    ).toBe(
      "automobile (motorcar, auto): is a car intended to transport passengers.",
    );
  });

  it("says what the thing is when it has no definition", () => {
    expect(composeEmbedText(parts({ name: "teal", parents: ["colour"] }))).toBe(
      "teal: is a colour",
    );
    expect(
      composeEmbedText(parts({ name: "x", parents: ["a", "b", "a", " "] })),
    ).toBe("x: is a a, b");
  });

  it("is just the name when there is nothing else", () => {
    expect(composeEmbedText(parts())).toBe("automobile");
  });

  it("drops repeated names and the own name, case aside, keeping the first", () => {
    expect(
      composeEmbedText(
        parts({ names: ["Automobile", "motorcar", "MOTORCAR", "", "  car  "] }),
      ),
    ).toBe("automobile (motorcar, car)");
  });

  it("keeps at most eight other names, in the order given", () => {
    const names = Array.from({ length: 12 }, (_, i) => `n${i}`);
    expect(composeEmbedText(parts({ names }))).toBe(
      "automobile (n0, n1, n2, n3, n4, n5, n6, n7)",
    );
  });

  it("uses another name when the thing's own name is empty", () => {
    expect(
      composeEmbedText(
        parts({ name: " ", names: ["Mohm", "megaohm"], parents: ["scale"] }),
      ),
    ).toBe("Mohm (megaohm): is a scale");
  });

  it("is empty for a thing with no name at all", () => {
    expect(composeEmbedText(parts({ name: null, parents: ["car"] }))).toBe("");
  });

  it("skips a blank definition", () => {
    expect(
      composeEmbedText(parts({ definition: "  ", parents: ["car"] })),
    ).toBe("automobile: is a car");
  });

  it("is cut at the cap", () => {
    const text = composeEmbedText(parts({ definition: "x".repeat(5000) }));
    expect(text).toHaveLength(EMBED_TEXT_MAX);
  });

  it("gives the same text for the same parts", () => {
    const p = parts({ names: ["b", "a"], parents: ["c"] });
    expect(composeEmbedText(p)).toBe(composeEmbedText({ ...p }));
  });
});

describe("hashEmbedText", () => {
  it("is a stable sha256 hex", () => {
    expect(hashEmbedText("car: is a vehicle")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashEmbedText("car")).toBe(hashEmbedText("car"));
    expect(hashEmbedText("car")).not.toBe(hashEmbedText("car "));
  });
});
