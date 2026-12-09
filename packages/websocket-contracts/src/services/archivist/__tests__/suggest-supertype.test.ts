import {
  SUGGEST_SUPERTYPE_MAX_CONCEPTS,
  SuggestSupertypeInputSchema,
  SuggestSupertypeMessageSchema,
  SuggestSupertypeResultSchema,
} from "../suggest-supertype";
import { SearchActions } from "../search";
import {
  NOUSActions,
  NOUSPlaceRequestSchema,
  NOUSPlaceResponseSchema,
  PLACE_MAX_SPINE_ROWS,
} from "../../nous";
import {
  PortalUserActions,
  SuggestSupertypeRequestSchema,
} from "../../portal/user-actions";

// #1427: which existing kinds a new concept is a kind of.
describe("search:suggest-supertype contract", () => {
  const flashlight = {
    term: "flashlight",
    definition: "a small portable electric lamp powered by batteries",
    definitionSource: "drafted",
    category: "physical-object",
    sentences: ["He sweeps the room with a flashlight."],
    source: "a screenplay",
  };

  const card = {
    uid: "730110",
    name: "lamp",
    category: "physical-object",
    definitions: [{ asKindOf: "device", text: "that emits light" }],
    lineage: ["anything", "physical object", "artefact", "device", "lamp"],
    directSupertypes: ["device"],
    children: ["oil lamp", "electric lamp"],
    childCount: 2,
  };

  it("is an Archivist search action and a Portal user action", () => {
    expect(SearchActions.SUGGEST_SUPERTYPE).toBe("search:suggest-supertype");
    expect(PortalUserActions.SUGGEST_SUPERTYPE).toBe("user:suggestSupertype");
    expect(NOUSActions.PLACE).toBe("nous.ai/place");
  });

  it("takes concepts with a word and a definition", () => {
    expect(
      SuggestSupertypeInputSchema.safeParse({ concepts: [flashlight] }).success,
    ).toBe(true);
    expect(
      SuggestSupertypeInputSchema.safeParse({
        concepts: [{ term: "hovercraft", definition: "a vehicle on air" }],
      }).success,
    ).toBe(true);
  });

  it("refuses a concept without a definition, an empty call and too many concepts", () => {
    expect(
      SuggestSupertypeInputSchema.safeParse({
        concepts: [{ term: "hovercraft", definition: " " }],
      }).success,
    ).toBe(false);
    expect(
      SuggestSupertypeInputSchema.safeParse({ concepts: [] }).success,
    ).toBe(false);
    const many = Array.from(
      { length: SUGGEST_SUPERTYPE_MAX_CONCEPTS + 1 },
      () => flashlight,
    );
    expect(
      SuggestSupertypeInputSchema.safeParse({ concepts: many }).success,
    ).toBe(false);
  });

  it("carries the caller's collections to Archivist", () => {
    expect(
      SuggestSupertypeMessageSchema.safeParse({
        concepts: [flashlight],
        visibleCollections: ["1", "2"],
      }).success,
    ).toBe(true);
  });

  it("answers candidate parents with cards, per concept, and who judged", () => {
    const result = {
      answers: [
        {
          term: "flashlight",
          status: "confident",
          confidence: 0.93,
          noneProbability: 0.01,
          category: { name: "physical object", probability: 0.97 },
          candidates: [
            { uid: "730110", name: "lamp", probability: 0.9, isA: 0.98, card },
          ],
          existsAs: [],
          senseTraps: [],
          retrieval: { vectors: "used" },
        },
      ],
      judge: {
        model: "jev-1.13.0",
        cutoff: 0.9,
        calibrated: true,
        available: true,
      },
    };
    expect(SuggestSupertypeResultSchema.safeParse(result).success).toBe(true);
  });

  it("says no judge answered, with every status review", () => {
    const result = {
      answers: [
        {
          term: "flashlight",
          status: "review",
          candidates: [{ uid: "730110", name: "lamp", card }],
          existsAs: [],
          senseTraps: [],
          retrieval: { vectors: "used" },
          failed: "NOUS is not connected",
        },
      ],
      judge: {
        model: null,
        cutoff: null,
        calibrated: false,
        available: false,
        reason: "NOUS is not connected",
      },
    };
    expect(SuggestSupertypeResultSchema.safeParse(result).success).toBe(true);
  });
});

describe("nous.ai/place and user:suggestSupertype contracts", () => {
  it("sends the spine as rows and each concept's nearest kinds", () => {
    const request = {
      concepts: [
        {
          term: "flashlight",
          definition: "a small portable electric lamp",
          found: ["730110", "730044"],
          retrieval: { vectors: "used" },
        },
      ],
      spine: [
        ["730110", "lamp", "730050", "device", "that emits light"],
        ["730050", "device", "730044", "physical object", ""],
      ],
      excluded: ["192806"],
    };
    expect(NOUSPlaceRequestSchema.safeParse(request).success).toBe(true);
    expect(PLACE_MAX_SPINE_ROWS).toBeGreaterThan(16600);
  });

  it("answers placements by UID, or a failure as data", () => {
    expect(
      NOUSPlaceResponseSchema.safeParse({
        ok: true,
        placements: [
          {
            status: "review",
            candidates: [{ uid: "730110", probability: 0.6, isA: 0.9 }],
            confidence: 0.6,
            noneProbability: 0.1,
            category: { name: "physical object", probability: 0.9 },
            existsAs: [{ uid: "730111", probability: 0.7 }],
            senseTraps: [],
          },
        ],
        model: "jev-1.13.0",
        cutoff: 0.9,
        calibrated: false,
      }).success,
    ).toBe(true);
    expect(
      NOUSPlaceResponseSchema.safeParse({
        ok: false,
        code: "not_configured",
        message: "TYPESAFE_API_KEY is not set for NOUS",
      }).success,
    ).toBe(true);
  });

  it("takes Portal's request with the user", () => {
    expect(
      SuggestSupertypeRequestSchema.safeParse({
        userId: 26,
        concepts: [{ term: "hovercraft", definition: "a vehicle on air" }],
      }).success,
    ).toBe(true);
  });
});
