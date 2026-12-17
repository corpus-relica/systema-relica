import { SubmissionService } from "../submission.service";
import { ThingChangeBus } from "../../events/thing-change-bus.service";

/**
 * #951: collections are written with SubmissionService's own INSERT, not
 * through FactService, so nothing else announces them. A new collection is a
 * new thing to embed: it must reach ThingChangeBus once it is written.
 */
describe("SubmissionService announces new collections (#951)", () => {
  const KIND = "970179";
  const UID = 1_900_000_001;

  function build(write: () => Promise<unknown> = async () => []) {
    const graph = {
      execQuery: jest.fn(async () => [{ lh_object_uid: String(KIND) }]),
      execWriteQuery: jest.fn(write),
    };
    const uids = {
      reserveEntityUID: jest.fn(async () => [UID]),
      reserveFactUID: jest.fn(async () => [2_900_000_001]),
    };
    const bus = { thingChanged: jest.fn() };
    const service = new SubmissionService(
      {} as any,
      graph as any,
      uids as any,
      bus as unknown as ThingChangeBus,
    );
    return { service, graph, bus };
  }

  it("announces a collection someone will own", async () => {
    const { service, bus } = build();
    const result = await service.createCollection(
      "Kitchen",
      "my kitchen",
      "benson",
    );
    expect(result.success).toBe(true);
    expect(bus.thingChanged).toHaveBeenCalledTimes(1);
    expect(bus.thingChanged).toHaveBeenCalledWith(UID);
  });

  it("announces a user's default collection", async () => {
    const { service, bus } = build();
    const result = await service.createPersonalCollection("benson's Facts");
    expect(result.success).toBe(true);
    expect(bus.thingChanged).toHaveBeenCalledWith(UID);
  });

  it("announces nothing when the write fails", async () => {
    const { service, bus } = build(async () => {
      throw new Error("insert refused");
    });
    const result = await service.createCollection("Kitchen");
    expect(result.success).toBe(false);
    expect(bus.thingChanged).not.toHaveBeenCalled();
  });
});
