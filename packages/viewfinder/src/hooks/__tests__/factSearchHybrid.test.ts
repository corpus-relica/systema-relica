// fact-search-ui has no test runner of its own; its pure search:hybrid
// helpers are tested here, from source (#1209).
import { picked } from "../../pages/Modelling/ui/FormParts";
import {
  HYBRID_FIRST_LIMIT,
  HYBRID_MAX_LIMIT,
  HybridHit,
  hitToResult,
  hybridOptions,
  matchedVia,
  nextLimit,
  parentsLine,
  pillColors,
} from "../../../../fact-search-ui/src/hybrid";

const hit = (overrides: Partial<HybridHit> = {}): HybridHit => ({
  uid: "700117",
  name: "location",
  matchedName: "location",
  matchedVia: "1146",
  nature: "kind",
  category: "physical-object",
  definition: "that is a place",
  parents: [{ uid: "730044", name: "physical object", via: "1146" }],
  score: 1,
  ...overrides,
});

describe("fact-search-ui search:hybrid helpers (#1209)", () => {
  it("sends no filter in search mode", () => {
    expect(hybridOptions("search", undefined, undefined, 20)).toEqual({
      limit: 20,
    });
  });

  it("restricts constrained mode to the kind, with its exclusions", () => {
    expect(
      hybridOptions("constrained", "790229", ["970002", "160170"], 20),
    ).toEqual({
      filter: {
        type: "constraint",
        uid: "790229",
        exclude: ["970002", "160170"],
      },
      limit: 20,
    });
    expect(hybridOptions("constrained", "2850", [], 40)).toEqual({
      filter: { type: "constraint", uid: "2850" },
      limit: 40,
    });
  });

  it("asks for individuals of the kind in individuals mode", () => {
    expect(hybridOptions("individuals", "730044", ["40018"], 20)).toEqual({
      filter: { type: "individuals-of", uid: "730044", exclude: ["40018"] },
      limit: 20,
    });
  });

  it("asks for the kind's values, and nothing else, in values mode", () => {
    expect(hybridOptions("values", "1733", ["40018"], 20)).toEqual({
      valuesOf: "1733",
      limit: 20,
    });
  });

  it("hands a hit back with the fact-row fields callers read", () => {
    expect(hitToResult(hit())).toMatchObject({
      uid: "700117",
      name: "location",
      lh_object_uid: "700117",
      lh_object_name: "location",
      definition: "that is a place",
    });
  });

  it("raises the limit by 20, up to 100", () => {
    expect(nextLimit(HYBRID_FIRST_LIMIT)).toBe(40);
    expect(nextLimit(80)).toBe(HYBRID_MAX_LIMIT);
    expect(nextLimit(HYBRID_MAX_LIMIT)).toBe(HYBRID_MAX_LIMIT);
  });

  it.each([
    ["1981", "via synonym 'locality'"],
    ["1982", "via abbreviation 'locality'"],
    ["1983", "via code 'locality'"],
    ["1986", "via inverse phrase 'locality'"],
    ["5523", "via symbol 'locality'"],
    ["1985", "via another name 'locality'"],
  ])("names the relation a match came through (%p)", (via, text) => {
    expect(matchedVia(hit({ matchedName: "locality", matchedVia: via }))).toBe(
      text,
    );
  });

  it("says nothing when the thing matched on its own name", () => {
    expect(matchedVia(hit())).toBeNull();
    expect(matchedVia(hit({ matchedVia: "1225" }))).toBeNull();
    expect(matchedVia(hit({ matchedVia: "1981" }))).toBeNull();
  });

  it("colours the pill as the graph draws the node", () => {
    expect(pillColors(hit())).toEqual({
      background: "#8d70c9",
      text: "#333",
      border: "#8d70c9",
    });
    expect(
      pillColors(hit({ nature: "individual", category: "occurrence" })),
    ).toEqual({ background: "#08090D", text: "#7fa44a", border: "#7fa44a" });
    expect(
      pillColors(hit({ uid: "730000", category: "anything" })).background,
    ).toBe("#fff");
    expect(pillColors(hit({ category: "unknown" })).background).toBe("#999");
  });

  it("lists the parents, or nothing without any", () => {
    expect(
      parentsLine(
        hit({
          parents: [
            { uid: "730044", name: "physical object", via: "1146" },
            { uid: "40018", name: "", via: "1146" },
          ],
        }),
      ),
    ).toBe("under: physical object, 40018");
    expect(parentsLine(hit({ parents: [] }))).toBeNull();
  });
});

// #33: a hit's UID is text, a # number's included, and the Modelling pickers
// take the pick by its left-hand UID.
describe("a # number hit (#33)", () => {
  it("is picked by its UID as written", () => {
    const three = hit({
      uid: "#34E-1",
      name: "3.4",
      matchedName: "3.4",
      matchedVia: "1726",
      nature: "qualification",
    });
    expect(hitToResult(three)).toMatchObject({
      lh_object_uid: "#34E-1",
      lh_object_name: "3.4",
    });
    expect(picked(hitToResult(three))).toEqual({ uid: "#34E-1", name: "3.4" });
    // A value's own 1726 is its own name, not "another name".
    expect(matchedVia(three)).toBeNull();
  });
});
