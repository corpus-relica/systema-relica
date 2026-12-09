import { EntityRetrievalService } from "../entity-retrieval.service";

/**
 * #28, MDR-003: a `#` UID is a number, and a number is a value. Its type is
 * read off the UID, so it is the same before and after its first fact is
 * stored, and nothing is looked up.
 */
describe("EntityRetrievalService.getEntityType: # numbers (#28)", () => {
  let execQuery: jest.Mock;
  let service: EntityRetrievalService;

  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    execQuery = jest.fn().mockResolvedValue([]);
    service = new EntityRetrievalService(
      {} as any,
      { execQuery } as any,
      {} as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());

  it.each(["#34E-1", "#340E-2", "#12000", "#0", "#-101E-1"])(
    "%s is a qualification, with no query",
    async (uid) => {
      expect(await service.getEntityType(uid)).toBe("qualification");
      expect(execQuery).not.toHaveBeenCalled();
    },
  );

  it("a # UID that isn't in the canonical form is no number: it is looked up, and found nowhere", async () => {
    for (const uid of ["#007", "#1E+6", "#abc"]) {
      expect(await service.getEntityType(uid)).toBeUndefined();
    }
    expect(execQuery).toHaveBeenCalledTimes(3);
  });

  it("every other UID is read from its defining fact, as before", async () => {
    execQuery.mockResolvedValueOnce([{ rel_type_uid: "1726" }]);
    expect(await service.getEntityType("920245")).toBe("qualification");
    execQuery.mockResolvedValueOnce([{ rel_type_uid: "1225" }]);
    expect(await service.getEntityType("1000000081")).toBe("individual");
    expect(execQuery).toHaveBeenCalledTimes(2);
  });
});
