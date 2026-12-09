import { describe, it, expect, jest } from "@jest/globals";

import { asStoredBook, loadReadings } from "./readings-book";
import { Uid } from "@relica/types";

// #1248: one model read looks up the readings of the relations it meets
// once, in the caller's collections, then asks which end plays which role.

const SCOPE = ["1000006985"];
const PART_OF = "1190";
const LOCATED_IN = "5138";
const RESIDING_IN = "1000006595";
const CONCERNING = "5530";

const phraseFact = (fact_uid: Uid, relation: Uid, phrase: string) => ({
  fact_uid,
  lh_object_uid: relation,
  lh_object_name: phrase,
  rel_type_uid: "0",
  rh_object_uid: relation,
});

const PHRASES: Record<Uid, Record<Uid, any[]>> = {
  [PART_OF]: {
    "1981": [phraseFact("2", PART_OF, "is a part of")],
    "1986": [phraseFact("3", PART_OF, "has as part")],
  },
  [RESIDING_IN]: {
    "1981": [],
    "1986": [phraseFact("4", RESIDING_IN, "is residence of")],
  },
};

const archivist = () => ({
  getFactsWithExactRelation: jest.fn(
    async (uid: Uid, rel: Uid, _scope: Uid[]) => PHRASES[uid]?.[rel] ?? [],
  ),
  getDefinitiveFactsBatch: jest.fn(async (uids: Uid[], _scope: Uid[]) =>
    uids.map((uid) => ({
      uid,
      facts: [{ lh_object_name: uid === PART_OF ? "assembly relation" : "" }],
    })),
  ),
  getConeUids: jest.fn(
    async (_uid: Uid, _scope: Uid[]) => new Set([LOCATED_IN, RESIDING_IN]),
  ),
});

const fact = (lh: Uid, rel: Uid, phrase: string, rh: Uid) => ({
  fact_uid: "99",
  lh_object_uid: lh,
  rel_type_uid: rel,
  rel_type_name: phrase,
  rh_object_uid: rh,
});

describe("loadReadings (#1248)", () => {
  it("looks each relation up once, in the caller's collections", async () => {
    const a = archivist();
    await loadReadings(a as any, [PART_OF, PART_OF, "1190", 0], SCOPE);

    expect(a.getDefinitiveFactsBatch).toHaveBeenCalledWith([PART_OF], SCOPE);
    expect(a.getFactsWithExactRelation).toHaveBeenCalledTimes(2);
    expect(a.getFactsWithExactRelation).toHaveBeenCalledWith(
      PART_OF,
      "1981",
      SCOPE,
    );
  });

  it("reads a fact by its stored phrase, the relation's name included", async () => {
    const book = await loadReadings(archivist() as any, [PART_OF], SCOPE);

    expect(book.orientationOf(fact("1", PART_OF, "has as part", "2"))).toEqual({
      role1: "2",
      role2: "1",
      basis: "role-2-first-phrase",
    });
    expect(
      book.orientationOf(fact("1", PART_OF, "assembly relation", "2")).basis,
    ).toBe("role-1-first-phrase");
    expect(book.roleOf("1", fact("1", PART_OF, "has as part", "2"))).toBe(2);
  });

  it("treats a subtype of 5138 as 5138: role 2 on the left", async () => {
    const book = await loadReadings(
      archivist() as any,
      [RESIDING_IN, PART_OF],
      SCOPE,
    );

    expect(
      book.orientationOf(fact("1", RESIDING_IN, "is residence of", "2")),
    ).toMatchObject({ role1: "2", role2: "1", basis: "stored-role-2-first" });
    expect(book.readingsOf(PART_OF).stored).toBe(1);
  });

  it("knows the listed relations without asking for subtypes", async () => {
    const a = archivist();
    const book = await loadReadings(a as any, [LOCATED_IN, CONCERNING], SCOPE);

    expect(a.getConeUids).not.toHaveBeenCalled();
    expect(book.readingsOf(LOCATED_IN).stored).toBe(2);
  });

  it("reads as stored when the lookups fail", async () => {
    const failing = {
      getFactsWithExactRelation: jest.fn(async () => {
        throw new Error("Archivist down");
      }),
      getDefinitiveFactsBatch: jest.fn(async () => {
        throw new Error("Archivist down");
      }),
      getConeUids: jest.fn(async () => {
        throw new Error("Archivist down");
      }),
    };
    const book = await loadReadings(failing as any, [PART_OF], SCOPE);

    expect(
      book.orientationOf(fact("1", PART_OF, "has as part", "2")),
    ).toMatchObject({ role1: "1", role2: "2", basis: "unmatched" });
  });

  it("reads a relation it wasn't loaded with as stored, exceptions aside", () => {
    const book = asStoredBook();

    expect(
      book.orientationOf(fact("1", PART_OF, "has as part", "2")),
    ).toMatchObject({ role1: "1", role2: "2" });
    expect(
      book.orientationOf(
        fact("1", LOCATED_IN, "being located in a physical object", "2"),
      ),
    ).toMatchObject({ role1: "2", role2: "1" });
  });

  it("names a fact from either role, else the fallback", async () => {
    const book = await loadReadings(archivist() as any, [PART_OF], SCOPE);

    expect(book.phraseFrom(PART_OF, 1, "x")).toBe("is a part of");
    expect(book.phraseFrom(PART_OF, 2, "x")).toBe("has as part");
    expect(asStoredBook().phraseFrom(PART_OF, 2, "as stored")).toBe(
      "as stored",
    );
  });
});
