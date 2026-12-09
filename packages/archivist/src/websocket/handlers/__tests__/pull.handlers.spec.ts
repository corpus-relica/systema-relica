import { PullHandlers } from "../pull.handlers";

describe("PullHandlers", () => {
  const mockPullService = {
    pull: jest.fn(),
  } as any;

  const mockPushService = {
    scaffold: jest.fn(),
    prepareDraftsForPersist: jest.fn(),
    persist: jest.fn(),
  } as any;

  const handlers = new PullHandlers(mockPullService, mockPushService);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("invokes pull service with provided payload", async () => {
    const payload = {
      rootUid: "42",
      spec: { name: "_self" },
      visibleCollections: ["11", "22"],
    };
    const expectedResult = { _uid: "42" };
    mockPullService.pull.mockResolvedValue(expectedResult);

    const result = await handlers.handlePullFetch(payload, {} as any);

    expect(mockPullService.pull).toHaveBeenCalledWith(
      "42",
      payload.spec,
      payload.visibleCollections,
    );
    expect(result).toEqual({ result: expectedResult });
  });

  it.each([undefined, null, 42, "0", "042", "car"])(
    "throws when rootUid is %p: not a UID",
    async (rootUid) => {
      await expect(
        handlers.handlePullFetch(
          { rootUid: rootUid as any, spec: {}, visibleCollections: ["1"] },
          {} as any,
        ),
      ).rejects.toThrow("A rootUid is required: a UID as text");
      expect(mockPullService.pull).not.toHaveBeenCalled();
    },
  );

  it("pulls a # number's UID, and keeps only UIDs in the scope", async () => {
    mockPullService.pull.mockResolvedValue({ _uid: "#34E-1" });
    await handlers.handlePullFetch(
      {
        rootUid: "#34E-1",
        spec: { name: "_self" },
        visibleCollections: ["11", 22 as any, "0"],
      },
      {} as any,
    );
    expect(mockPullService.pull).toHaveBeenCalledWith(
      "#34E-1",
      { name: "_self" },
      ["11"],
    );
  });

  it("throws when spec is missing", async () => {
    await expect(
      handlers.handlePullFetch(
        { rootUid: "1", spec: undefined as any, visibleCollections: ["1"] },
        {} as any,
      ),
    ).rejects.toThrow("Spec object is required");
  });

  it("throws when visibleCollections is missing", async () => {
    await expect(
      handlers.handlePullFetch({ rootUid: "1", spec: {} } as any, {} as any),
    ).rejects.toThrow("visibleCollections array is required");
  });
});
