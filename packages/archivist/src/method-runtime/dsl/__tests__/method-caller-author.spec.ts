import { MethodInterpreterService } from "../method-interpreter.service";
import { MethodAuthor, MethodContext } from "../../method-runtime.types";
import { Uid } from "@relica/types";

/**
 * #1454: a method's facts carry who called it. Every fact-build site (a fact
 * step, a fact capture, a for_each body) writes the caller's username as
 * `author` and person UID as `author_uid`; with no caller (an in-process
 * call) they say "system" and have no person UID.
 */
describe("MethodInterpreterService fact author (#1454)", () => {
  const DEFINITION = [
    "let $eventRef = $entityUid.$entityName",
    "let $kindRef = $kindUid.$kindName",
    "$eventRef > 1225 > $kindRef",
    "let $f = $eventRef > 1727 > $kindRef",
    "let [$fuid, $participant] = query: $entityUid > 1260 > *",
    "for_each $q, $p in $fuid, $participant:",
    "  $eventRef > 5025 > $p",
  ].join("\n");

  const run = async (author?: MethodAuthor) => {
    const submitted: any[] = [];
    let factUid = 9000;
    const interpreter = new MethodInterpreterService({
      execute: jest.fn().mockResolvedValue({
        facts: [
          {
            fact_uid: "7001",
            lh_object_uid: "100001",
            lh_object_name: "E",
            rh_object_uid: "200001",
            rh_object_name: "P1",
          },
          {
            fact_uid: "7002",
            lh_object_uid: "100001",
            lh_object_name: "E",
            rh_object_uid: "200002",
            rh_object_name: "P2",
          },
        ],
        groundingFacts: [],
        vars: [],
        totalCount: 2,
      }),
    } as any);
    const ctx: MethodContext = {
      factService: {
        submitBinaryFacts: jest.fn(async (facts: any[]) => {
          submitted.push(...facts);
          return {
            facts: facts.map((f) => ({ ...f, fact_uid: String(++factUid) })),
          };
        }),
        deleteFact: jest.fn(),
      } as any,
      gellishBaseService: {
        getNames: jest.fn(async (uid: Uid) =>
          uid === "100001"
            ? ["the event"]
            : uid === "730044"
              ? ["kind"]
              : [String(uid)],
        ),
        findEntityByClassificationAndName: jest.fn(),
      } as any,
      entityService: {} as any,
      cacheService: {} as any,
      graphService: { execQuery: jest.fn().mockResolvedValue([]) } as any,
      entityUid: "100001",
      kindUid: "730044",
      visibleCollections: ["999"],
      defaultCollectionId: "999",
      params: {},
      ...(author ? { author } : {}),
    };
    await interpreter.execute(DEFINITION, ctx);
    return submitted;
  };

  it("a fact step, a fact capture and a for_each body write the caller's username and person UID", async () => {
    const facts = await run({ username: "benson", personUid: "1000006983" });
    // the fact step (1225), the capture (1727) and two for_each facts (5025)
    expect(facts.map((f) => f.rel_type_uid).sort()).toEqual([
      "1225",
      "1727",
      "5025",
      "5025",
    ]);
    for (const fact of facts) {
      expect([fact.rel_type_uid, fact.author, fact.author_uid]).toEqual([
        fact.rel_type_uid,
        "benson",
        "1000006983",
      ]);
    }
  });

  it("a caller with no person UID writes author_uid null", async () => {
    const facts = await run({ username: "benson", personUid: null });
    expect(facts.length).toBe(4);
    for (const fact of facts) {
      expect([fact.author, fact.author_uid]).toEqual(["benson", null]);
    }
  });

  it("with no caller every fact says system and has no person UID", async () => {
    const facts = await run();
    expect(facts.length).toBe(4);
    for (const fact of facts) {
      expect([fact.author, fact.author_uid]).toEqual(["system", null]);
    }
  });
});
