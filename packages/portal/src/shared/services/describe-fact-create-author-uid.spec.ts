import { describeFactCreate } from "./collection-scope.service";

/**
 * #1453: Portal stamps author_uid (Gellish column 6, the UID half of the
 * author pair) from the session's person, as it stamps author from the
 * session's username; creator_uid (column 13) is the client's to state.
 */
describe("describeFactCreate author_uid (#1453)", () => {
  const session = {
    username: "benson",
    defaultCollectionId: "1000000500",
    personUid: "1000006983",
  };

  it("sets author_uid from the session's person", () => {
    const fact: Record<string, any> = {
      lh_object_uid: "1",
      rh_object_uid: "2",
    };
    describeFactCreate(fact, session);
    expect(fact.author).toBe("benson");
    expect(fact.author_uid).toBe("1000006983");
  });

  it("replaces a client's author_uid and removes it when the session has no person", () => {
    const claimed: Record<string, any> = { author_uid: "1000000081" };
    describeFactCreate(claimed, session);
    expect(claimed.author_uid).toBe("1000006983");

    for (const personUid of [null, undefined]) {
      const fact: Record<string, any> = { author_uid: "1000000081" };
      describeFactCreate(fact, { ...session, personUid });
      expect(fact).not.toHaveProperty("author_uid");
      expect(fact.author).toBe("benson");
    }
  });

  it("leaves creator_uid as the client stated it", () => {
    const stated: Record<string, any> = { creator_uid: "1000000081" };
    describeFactCreate(stated, session);
    expect(stated.creator_uid).toBe("1000000081");

    const unstated: Record<string, any> = {};
    describeFactCreate(unstated, session);
    expect(unstated).not.toHaveProperty("creator_uid");
  });
});
