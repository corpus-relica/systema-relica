import { DeleteScope } from "@relica/websocket-contracts";
import { EntityService } from "../entity.service";
import { allFactsInvolvingEntity } from "../../graph/queries.pg";
import { Uid } from "@relica/types";

/**
 * #1315: removeAspect deletes an aspect's number only when nothing but the
 * aspect uses it and the caller may delete all of it. The answer is a
 * boolean over the same unscoped enumeration as the delete pre-check, so a
 * hidden use means "keep the number", never a denial.
 */
const OWN = "500";
const PUBLIC = "600";
const HIDDEN = "700";
const NUMBER = "1000000267";
const ASPECT = "1000000500";
const OTHER_ASPECT = "1000000501";

const userScope: DeleteScope = {
  visibleCollections: [OWN, PUBLIC],
  writableCollections: [OWN],
  isAdmin: false,
};

const fact = (lh: Uid, rel: number, rh: Uid, collection_uid: any) => ({
  lh_object_uid: String(lh), // pg answers bigints as text
  rel_type_uid: rel,
  rh_object_uid: String(rh),
  collection_uid,
});

const qualification = fact(NUMBER, 1726, "928234", OWN);
const ownValue = fact(ASPECT, 5025, NUMBER, OWN);

describe("EntityService.onlyUsedBy (#1315)", () => {
  let facts: any[];
  let service: EntityService;

  beforeEach(() => {
    facts = [];
    const graphService = {
      execQuery: jest.fn(async (sql, [uid, scope]) => {
        expect(sql).toBe(allFactsInvolvingEntity);
        expect(scope).toBeNull(); // hidden uses must count
        expect(uid).toBe(NUMBER);
        return facts;
      }),
    };
    service = new EntityService(graphService as any, {} as any, {} as any);
  });

  it("is true when only the aspect and the number's own qualification use it", async () => {
    facts = [qualification, ownValue];
    await expect(service.onlyUsedBy(NUMBER, ASPECT, userScope)).resolves.toBe(
      true,
    );
  });

  it("is false when another aspect uses the number too", async () => {
    facts = [qualification, ownValue, fact(OTHER_ASPECT, 5025, NUMBER, OWN)];
    await expect(service.onlyUsedBy(NUMBER, ASPECT, userScope)).resolves.toBe(
      false,
    );
  });

  it("is false, revealing nothing, when the other use is in a hidden collection", async () => {
    facts = [qualification, ownValue, fact(OTHER_ASPECT, 5025, NUMBER, HIDDEN)];
    await expect(service.onlyUsedBy(NUMBER, ASPECT, userScope)).resolves.toBe(
      false,
    );
  });

  it("is false when the caller may not delete the number (its qualification is public)", async () => {
    facts = [fact(NUMBER, 1726, "928234", PUBLIC), ownValue];
    await expect(service.onlyUsedBy(NUMBER, ASPECT, userScope)).resolves.toBe(
      false,
    );
  });

  it("counts a name of the number as a use", async () => {
    facts = [qualification, ownValue, fact(NUMBER, 1981, NUMBER, OWN)];
    await expect(service.onlyUsedBy(NUMBER, ASPECT, userScope)).resolves.toBe(
      false,
    );
  });
});
