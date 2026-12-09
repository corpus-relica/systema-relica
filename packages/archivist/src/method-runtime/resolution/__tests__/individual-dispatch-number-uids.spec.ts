import { individualDispatchOf } from "../individual-dispatch";

/**
 * #28, MDR-003: a number takes no methods, like any value that isn't a piece
 * of information. It is refused from its UID alone: a new number has no fact
 * to read, and its text UID is nothing to look up by.
 */
describe("individualDispatchOf: # numbers (#28)", () => {
  it("refuses a number, naming it as written, with nothing looked up", async () => {
    const graphService = { execQuery: jest.fn() };
    const cacheService = { lineageOf: jest.fn() };

    expect(
      await individualDispatchOf(
        graphService as any,
        cacheService as any,
        "#340E-2",
      ),
    ).toEqual({
      refusal:
        'Entity "3.40" (#340E-2) is a number, so it takes no methods: of the values, only pieces of information do',
    });
    expect(graphService.execQuery).not.toHaveBeenCalled();
    expect(cacheService.lineageOf).not.toHaveBeenCalled();
  });

  it("still reads every other thing from its facts", async () => {
    const graphService = {
      execQuery: jest
        .fn()
        .mockResolvedValueOnce([{ rh_object_uid: "1000000500" }]),
    };
    const cacheService = {
      lineageOf: jest.fn().mockResolvedValue(["1000000500", "730044"]),
    };

    expect(
      await individualDispatchOf(
        graphService as any,
        cacheService as any,
        "1000000600",
      ),
    ).toEqual({ kindUid: "1000000500", chain: ["1000000500", "730044"] });
  });
});
