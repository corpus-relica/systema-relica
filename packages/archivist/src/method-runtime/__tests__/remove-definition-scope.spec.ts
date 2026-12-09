import {
  DELETE_DENIED_MESSAGE,
  DeleteScope,
} from "@relica/websocket-contracts";
import { MethodAuthorService } from "../method-author.service";

/**
 * #1045: removing a method definition deletes its 1225 and 2069/1727 wiring
 * facts, so it follows the same delete rule: all-or-nothing, own collection
 * or admin, never an unseen collection.
 */
const OWN = "500";
const PUBLIC = "600";
const HIDDEN = "700";

const userScope: DeleteScope = {
  visibleCollections: [OWN, PUBLIC],
  writableCollections: [OWN],
  isAdmin: false,
};
const adminScope: DeleteScope = { ...userScope, isAdmin: true };

describe("MethodAuthorService.removeDefinition — caller scope (#1045)", () => {
  let service: MethodAuthorService;
  let execQuery: jest.Mock;
  let deleteFacts: jest.Mock;

  const withFacts = (...collections: any[]) =>
    execQuery.mockResolvedValue(
      collections.map((collection_uid, i) => ({
        fact_uid: String(100 + i),
        collection_uid,
      })),
    );

  beforeEach(() => {
    execQuery = jest.fn();
    deleteFacts = jest.fn().mockResolvedValue([]);
    service = new MethodAuthorService(
      {
        lookupByEntityUid: jest.fn().mockResolvedValue({ name: "myMethod" }),
        isSystemMethod: jest.fn().mockResolvedValue(false),
      } as any,
      { deleteFacts } as any,
      {} as any,
      { execQuery } as any,
    );
  });

  it("removes a method whose facts are all in the caller’s collection", async () => {
    withFacts(OWN, OWN, OWN);

    await expect(service.removeDefinition("9", userScope)).resolves.toEqual({
      methodEntityUid: "9",
      removed: true,
    });
    expect(deleteFacts).toHaveBeenCalledWith(["100", "101", "102"], userScope);
  });

  it("denies a method in a public collection to a non-admin, deleting nothing", async () => {
    withFacts(PUBLIC, PUBLIC);

    await expect(service.removeDefinition("9", userScope)).rejects.toThrow(
      DELETE_DENIED_MESSAGE,
    );
    expect(deleteFacts).not.toHaveBeenCalled();
  });

  it("denies when one wiring fact is unseen, even for an admin", async () => {
    withFacts(OWN, HIDDEN);

    await expect(service.removeDefinition("9", adminScope)).rejects.toThrow(
      DELETE_DENIED_MESSAGE,
    );
    expect(deleteFacts).not.toHaveBeenCalled();
  });

  it("lets an admin remove a method in a public collection", async () => {
    withFacts(PUBLIC, OWN);

    await expect(
      service.removeDefinition("9", adminScope),
    ).resolves.toBeDefined();
    expect(deleteFacts).toHaveBeenCalled();
  });

  it("skips the check for internal (null) callers", async () => {
    withFacts(HIDDEN);

    await expect(service.removeDefinition("9", null)).resolves.toBeDefined();
    expect(deleteFacts).toHaveBeenCalledWith(["100"], null);
  });
});
