import { GellishBaseService } from "../gellish-base.service";

const SUPERTYPE = "1146";
const CLASSIFICATION = "1225";
const QUALIFICATION = "1726";

const factOf = (uid: string, relation: string) => ({
  fact_uid: `${uid}-${relation}`,
  lh_object_uid: uid,
  rel_type_uid: relation,
  rh_object_uid: "730000",
});

describe("definitive facts", () => {
  it("a thing's definitive facts are its supertypes, else its kinds, else what it is a value of", async () => {
    const stored: Record<string, string[]> = {
      "101": [QUALIFICATION, CLASSIFICATION, SUPERTYPE],
      "102": [QUALIFICATION, CLASSIFICATION],
      "103": [QUALIFICATION],
      "104": [],
    };
    const execQuery = jest.fn(async (sql: string, [asked]: [any]) => {
      const uids: string[] = [].concat(asked);
      return uids
        .flatMap((uid) => stored[uid].map((relation) => factOf(uid, relation)))
        .filter(({ rel_type_uid }) => sql.includes(`'${rel_type_uid}'`));
    });
    const service = new GellishBaseService({ execQuery } as any, {} as any);
    const uids = Object.keys(stored);
    const expected = [["101-1146"], ["102-1225"], ["103-1726"], []];

    const batch = await service.getDefinitiveFactsBatch(uids, ["10"]);
    expect(batch.map(({ facts }) => facts.map((f) => f.fact_uid))).toEqual(
      expected,
    );

    for (const [index, uid] of uids.entries()) {
      const facts = await service.getDefinitiveFacts(uid, ["10"]);
      expect(facts.map((f) => f.fact_uid)).toEqual(expected[index]);
    }
  });
});
