import { EntityHandlers } from "../entity.handlers";

/**
 * #28: `entity:type-get` takes a number's UID, which is text ("#34E-1").
 * Before, the handler refused anything that wasn't a JS number, and Clarity2
 * then showed the number as a kind in "anything".
 */
describe("EntityHandlers.handleEntityTypeGet: # numbers (#28)", () => {
  let getEntityType: jest.Mock;
  let handlers: EntityHandlers;
  const client: any = {};

  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    getEntityType = jest.fn().mockResolvedValue("qualification");
    handlers = new EntityHandlers(
      {} as any, // gellishBaseService
      { getEntityType } as any,
      {} as any, // submissionService
      {} as any, // entityService
    );
  });
  afterEach(() => jest.restoreAllMocks());

  it("answers a number's type", async () => {
    expect(
      await handlers.handleEntityTypeGet({ uid: "#34E-1" }, client),
    ).toEqual({ type: "qualification" });
    expect(getEntityType).toHaveBeenCalledWith("#34E-1");
  });

  it.each(["#007", "#1E+6", "#", "#abc", ""])(
    "refuses %p: not a number's UID",
    async (uid) => {
      await expect(
        handlers.handleEntityTypeGet({ uid }, client),
      ).rejects.toThrow("Valid UID is required");
      expect(getEntityType).not.toHaveBeenCalled();
    },
  );

  it("takes a digit UID as text, and hands it on as text", async () => {
    await handlers.handleEntityTypeGet({ uid: "730044" }, client);
    expect(getEntityType).toHaveBeenCalledWith("730044");
  });

  it.each([730044, 0, "0", "0730044", null, undefined])(
    "refuses %p: a UID is text",
    async (uid) => {
      await expect(
        handlers.handleEntityTypeGet({ uid } as any, client),
      ).rejects.toThrow("Valid UID is required");
      expect(getEntityType).not.toHaveBeenCalled();
    },
  );
});
