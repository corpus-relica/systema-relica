import { BadRequestException } from "@nestjs/common";
import {
  assertSearchableCollection,
  parseHybridSearchParams,
  parseResolveBody,
  parseSuggestSupertypeBody,
  parseSearchFilterParam,
} from "./search-filter";

describe("parseSearchFilterParam (#1104)", () => {
  it.each([undefined, null, ""])("is absent for %p", (raw) => {
    expect(parseSearchFilterParam(raw)).toBeUndefined();
  });

  it("reads a nested query object with a string uid", () => {
    expect(
      parseSearchFilterParam({ type: "individuals-of", uid: "730044" }),
    ).toEqual({ type: "individuals-of", uid: "730044" });
  });

  it("reads a JSON string, UIDs as text", () => {
    expect(
      parseSearchFilterParam('{"type":"constraint","uid":"40018"}'),
    ).toEqual({ type: "constraint", uid: "40018" });
  });

  it("keeps a # number as written (#32)", () => {
    expect(
      parseSearchFilterParam({ type: "constraint", uid: "#34E-1" }),
    ).toEqual({ type: "constraint", uid: "#34E-1" });
  });

  it("reads the kinds to leave out, from a query or JSON (#1122)", () => {
    expect(
      parseSearchFilterParam({
        type: "constraint",
        uid: "790229",
        exclude: ["970002", "160170"],
      }),
    ).toEqual({
      type: "constraint",
      uid: "790229",
      exclude: ["970002", "160170"],
    });
    expect(
      parseSearchFilterParam({
        type: "constraint",
        uid: "790229",
        exclude: "970002",
      }),
    ).toEqual({ type: "constraint", uid: "790229", exclude: ["970002"] });
    expect(
      parseSearchFilterParam(
        '{"type":"constraint","uid":"790229","exclude":["970002"]}',
      ),
    ).toEqual({ type: "constraint", uid: "790229", exclude: ["970002"] });
  });

  it("reads withoutValues, from a query or JSON (#1123)", () => {
    expect(
      parseSearchFilterParam({
        type: "constraint",
        uid: "970002",
        withoutValues: "true",
      }),
    ).toEqual({ type: "constraint", uid: "970002", withoutValues: true });
    expect(
      parseSearchFilterParam(
        '{"type":"constraint","uid":"970002","withoutValues":false}',
      ),
    ).toEqual({ type: "constraint", uid: "970002", withoutValues: false });
  });

  it.each([
    ["an unknown type", { type: "subtypes", uid: "1" }],
    [
      "a non-numeric exclude",
      { type: "constraint", uid: "1", exclude: ["abc"] },
    ],
    [
      "a JSON exclude that is not a list",
      '{"type":"constraint","uid":"1","exclude":2}',
    ],
    [
      "a withoutValues that is not true or false",
      { type: "constraint", uid: "1", withoutValues: "yes" },
    ],
    ["a non-numeric uid", { type: "constraint", uid: "abc" }],
    ["an empty uid", { type: "constraint", uid: "" }],
    ["a bare word", "constraint"],
    ["a number", 40018],
    // UIDs are text (#32): a JSON number is refused, never converted
    ["a JSON number uid", '{"type":"constraint","uid":40018}'],
    [
      "a JSON number in exclude",
      '{"type":"constraint","uid":"790229","exclude":[970002]}',
    ],
    ["a leading zero", { type: "constraint", uid: "040018" }],
    [
      "a # number not in its canonical form",
      { type: "constraint", uid: "#3.4" },
    ],
  ])("refuses %s with a 400", (_label, raw) => {
    expect(() => parseSearchFilterParam(raw)).toThrow(BadRequestException);
  });
});

describe("parseHybridSearchParams (#959)", () => {
  it("reads the query alone", () => {
    expect(parseHybridSearchParams({ query: "car" })).toEqual({ query: "car" });
  });

  it("reads UIDs as text, limit as a number, and a filter", () => {
    expect(
      parseHybridSearchParams({
        query: "gren",
        filter: '{"type":"constraint","uid":"790229"}',
        valuesOf: "550003",
        limit: "5",
      }),
    ).toEqual({
      query: "gren",
      filter: { type: "constraint", uid: "790229" },
      valuesOf: "550003",
      limit: 5,
    });
  });

  it("treats empty valuesOf and limit as absent", () => {
    expect(
      parseHybridSearchParams({ query: "car", valuesOf: "", limit: "" }),
    ).toEqual({ query: "car" });
  });

  it("reads collectionUID as text, and an empty one as absent (#1217, #32)", () => {
    expect(
      parseHybridSearchParams({ query: "car", collectionUID: "1000000000" }),
    ).toEqual({ query: "car", collectionUID: "1000000000" });
    expect(
      parseHybridSearchParams({ query: "car", collectionUID: "" }),
    ).toEqual({ query: "car" });
  });

  it("reads vectors=false as names only, and an empty one as absent (#965)", () => {
    expect(parseHybridSearchParams({ query: "car", vectors: "false" })).toEqual(
      { query: "car", vectors: false },
    );
    expect(parseHybridSearchParams({ query: "car", vectors: "true" })).toEqual({
      query: "car",
      vectors: true,
    });
    expect(parseHybridSearchParams({ query: "car", vectors: "" })).toEqual({
      query: "car",
    });
  });

  it.each([
    [
      "vectors that isn't true or false",
      { query: "car", vectors: "no" },
      "vectors",
    ],
    ["no query", {}, "query"],
    ["a limit above 100", { query: "car", limit: "500" }, "limit"],
    ["a zero limit", { query: "car", limit: "0" }, "limit"],
    ["a word for valuesOf", { query: "car", valuesOf: "colour" }, "valuesOf"],
    [
      "a negative collectionUID",
      { query: "car", collectionUID: "-5" },
      "collectionUID",
    ],
  ])("refuses %s with a 400 naming it", (_label, params, field) => {
    expect(() => parseHybridSearchParams(params)).toThrow(BadRequestException);
    expect(() => parseHybridSearchParams(params)).toThrow(field);
  });

  it("refuses a malformed filter with a 400", () => {
    expect(() =>
      parseHybridSearchParams({ query: "car", filter: { type: "subtypes" } }),
    ).toThrow(BadRequestException);
  });
});

describe("assertSearchableCollection (#1217)", () => {
  it("lets a search with no collectionUID, or a visible one, through", () => {
    expect(() =>
      assertSearchableCollection({ query: "car" }, ["1049"]),
    ).not.toThrow();
    expect(() =>
      assertSearchableCollection({ query: "car", collectionUID: "1049" }, [
        "500",
        "1049",
      ]),
    ).not.toThrow();
  });

  it('finds "44" in ["11", "22", "44"], by text (#32)', () => {
    expect(() =>
      assertSearchableCollection({ query: "car", collectionUID: "44" }, [
        "11",
        "22",
        "44",
      ]),
    ).not.toThrow();
  });

  it("refuses a collection the caller can't see, with a 400", () => {
    expect(() =>
      assertSearchableCollection({ query: "car", collectionUID: "4242" }, [
        "1049",
      ]),
    ).toThrow(
      new BadRequestException(
        "collectionUID 4242 is not one of your collections",
      ),
    );
  });
});

describe("parseResolveBody (#1309)", () => {
  it("takes the mentions", () => {
    expect(
      parseResolveBody({ mentions: [{ mention: "car", want: "kind" }] }),
    ).toEqual({
      mentions: [{ mention: "car", want: "kind" }],
    });
  });

  it("is a 400 naming what's wrong", () => {
    expect(() =>
      parseResolveBody({ mentions: [{ mention: "grey", want: "value" }] }),
    ).toThrow(/Invalid resolve request: mentions\.0\.under/);
    expect(() => parseResolveBody(undefined)).toThrow(
      /Invalid resolve request/,
    );
  });
});

describe("parseSuggestSupertypeBody (#1427)", () => {
  it("takes the concepts", () => {
    const concepts = [{ term: "hovercraft", definition: "a vehicle on air" }];
    expect(parseSuggestSupertypeBody({ concepts })).toEqual({ concepts });
  });

  it("is a 400 naming what's wrong", () => {
    expect(() =>
      parseSuggestSupertypeBody({ concepts: [{ term: "hovercraft" }] }),
    ).toThrow(/Invalid suggest-supertype request: concepts\.0\.definition/);
    expect(() => parseSuggestSupertypeBody(undefined)).toThrow(
      /Invalid suggest-supertype request/,
    );
  });
});
