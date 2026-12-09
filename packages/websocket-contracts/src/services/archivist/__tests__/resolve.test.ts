import {
  EvidenceCardSchema,
  RESOLVE_MAX_MENTIONS,
  ResolveInputSchema,
  ResolveMessageSchema,
  ResolveResultSchema,
  resolveHiddenThingMessage,
} from "../resolve";
import { SearchActions } from "../search";
import {
  NOUSActions,
  NOUSJudgeRequestSchema,
  NOUSJudgeResponseSchema,
} from "../../nous";
import {
  PortalUserActions,
  ResolveRequestSchema,
} from "../../portal/user-actions";

// #1309: which existing thing a mention means.
describe("search:resolve contract", () => {
  const trinity = {
    mention: "Trinity",
    want: "individual",
    under: "990010",
    context: {
      description: "a hacker in black leather who works with Morpheus",
      related: [{ name: "Morpheus" }, { name: "Neo", uid: "1900988492" }],
      source: "The Matrix",
    },
  };

  const card = {
    uid: "1900988493",
    names: ["Trinity"],
    nature: "individual",
    category: "physical-object",
    definition: "a hacker in Morpheus's crew",
    collection: "resolve lab",
    kinds: ["woman"],
    kindChain: [["woman"], ["person"], ["organism", "social entity"]],
    facts: ["Trinity is located in Nebuchadnezzar (with Morpheus)"],
    signals: {
      foundBy: ["name", "description", "neighbour"],
      nameCloseness: 1,
      meaningCloseness: 0.78,
      exactName: true,
      facts: 3,
      linkedToRelated: 2,
    },
  };

  it("is an Archivist search action", () => {
    expect(SearchActions.RESOLVE).toBe("search:resolve");
  });

  it("takes mentions with what the slot wants and what the document says", () => {
    expect(ResolveInputSchema.safeParse({ mentions: [trinity] }).success).toBe(
      true,
    );
    expect(
      ResolveInputSchema.safeParse({
        mentions: [{ mention: "car", want: "kind" }],
      }).success,
    ).toBe(true);
  });

  it("takes a relation's two ends as written", () => {
    expect(
      ResolveInputSchema.safeParse({
        mentions: [
          {
            mention: "is located in",
            want: "relation",
            context: {
              ends: [{ name: "Trinity", uid: "1" }, { name: "room 303" }],
            },
          },
        ],
      }).success,
    ).toBe(true);
  });

  it("refuses a value without the kind it is a value of", () => {
    const r = ResolveInputSchema.safeParse({
      mentions: [{ mention: "grey", want: "value" }],
    });
    expect(r.success).toBe(false);
    expect(
      ResolveInputSchema.safeParse({
        mentions: [{ mention: "grey", want: "value", under: "550003" }],
      }).success,
    ).toBe(true);
  });

  it("refuses an empty mention, an empty call and too many mentions", () => {
    expect(
      ResolveInputSchema.safeParse({
        mentions: [{ mention: " ", want: "any" }],
      }).success,
    ).toBe(false);
    expect(ResolveInputSchema.safeParse({ mentions: [] }).success).toBe(false);
    const many = Array.from({ length: RESOLVE_MAX_MENTIONS + 1 }, () => ({
      mention: "x",
      want: "any",
    }));
    expect(ResolveInputSchema.safeParse({ mentions: many }).success).toBe(
      false,
    );
  });

  it("carries the caller's collections to Archivist", () => {
    expect(
      ResolveMessageSchema.safeParse({ mentions: [trinity] }).success,
    ).toBe(false);
    expect(
      ResolveMessageSchema.safeParse({
        mentions: [trinity],
        visibleCollections: ["1", "2"],
      }).success,
    ).toBe(true);
  });

  it("accepts a card for a relation, with its readings and roles", () => {
    expect(EvidenceCardSchema.safeParse(card).success).toBe(true);
    expect(
      EvidenceCardSchema.safeParse({
        ...card,
        uid: "1190",
        nature: "kind",
        category: "relation",
        collection: null,
        kinds: undefined,
        readings: { role1First: ["is a part of"], role2First: ["has as part"] },
        roles: { role1: "part", role2: "assembled whole" },
      }).success,
    ).toBe(true);
  });

  it("answers a verdict per mention, with candidates and who judged", () => {
    const result = {
      answers: [
        {
          mention: "Trinity",
          verdict: "matched",
          uid: "1900988493",
          probability: 0.97,
          candidates: [
            { uid: "1900988493", name: "Trinity", probability: 0.97, card },
          ],
          retrieval: { vectors: "used" },
        },
        {
          mention: "has as part",
          verdict: "matched",
          uid: "1190",
          reading: { first: "role2", phrase: "has as part", via: "1986" },
          candidates: [],
          retrieval: { vectors: "skipped" },
        },
        {
          mention: "Cabie",
          verdict: "probably-new",
          probability: 0.92,
          newProbability: 0.92,
          candidates: [],
          retrieval: { vectors: "used" },
        },
      ],
      judge: {
        model: "jev-1.13.0",
        cutoff: 0.75,
        calibrated: false,
        available: true,
      },
    };
    expect(ResolveResultSchema.safeParse(result).success).toBe(true);
    expect(
      ResolveResultSchema.safeParse({
        answers: [{ ...result.answers[0], verdict: "maybe" }],
        judge: result.judge,
      }).success,
    ).toBe(false);
  });

  it("says no judge answered, with every verdict ambiguous", () => {
    expect(
      ResolveResultSchema.safeParse({
        answers: [
          {
            mention: "Trinity",
            verdict: "ambiguous",
            candidates: [],
            retrieval: { vectors: "used" },
          },
        ],
        judge: {
          model: null,
          cutoff: null,
          calibrated: false,
          available: false,
          reason: "NOUS is not connected",
        },
      }).success,
    ).toBe(true);
  });

  it("refuses a hidden thing without saying whether it exists", () => {
    expect(resolveHiddenThingMessage("42")).toBe(
      "42 is not a thing in your collections",
    );
  });
});

// The judge NOUS runs for it, and Portal's user action.
describe("nous.ai/judge and user:resolve contracts", () => {
  const card = {
    uid: "1",
    names: ["Trinity"],
    nature: "individual",
    category: "physical-object",
    definition: "",
    collection: null,
    kindChain: [],
    facts: [],
    signals: {
      foundBy: ["name"],
      nameCloseness: 1,
      meaningCloseness: 0,
      exactName: true,
      facts: 0,
      linkedToRelated: 0,
    },
  };

  it("names the actions", () => {
    expect(NOUSActions.JUDGE).toBe("nous.ai/judge");
    expect(PortalUserActions.RESOLVE).toBe("user:resolve");
  });

  it("sends a mention with its candidates' cards and its search", () => {
    expect(
      NOUSJudgeRequestSchema.safeParse({
        items: [
          {
            mention: { mention: "Trinity", want: "individual" },
            candidates: [card],
            retrieval: { vectors: "used" },
          },
        ],
      }).success,
    ).toBe(true);
    expect(NOUSJudgeRequestSchema.safeParse({ items: [] }).success).toBe(false);
  });

  it("answers judgements, or a failure as data", () => {
    expect(
      NOUSJudgeResponseSchema.safeParse({
        ok: true,
        judgements: [
          {
            verdict: "matched",
            uid: "1",
            probability: 0.9,
            probabilities: [
              { uid: "1", probability: 0.9 },
              { uid: null, probability: 0.1 },
            ],
          },
          { verdict: "ambiguous", probabilities: [], failed: "timeout" },
        ],
        model: "jev-1.13.0",
        cutoff: 0.75,
        calibrated: false,
      }).success,
    ).toBe(true);
    expect(
      NOUSJudgeResponseSchema.safeParse({
        ok: false,
        code: "not_configured",
        message: "no key",
      }).success,
    ).toBe(true);
  });

  it("takes Portal's resolve request with the user", () => {
    expect(
      ResolveRequestSchema.safeParse({
        userId: 26,
        mentions: [{ mention: "car", want: "kind" }],
      }).success,
    ).toBe(true);
  });
});
