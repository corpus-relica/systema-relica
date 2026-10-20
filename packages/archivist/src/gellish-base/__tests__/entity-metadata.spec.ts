import { GellishBaseService } from "../gellish-base.service";
import { EntityHandlers } from "../../websocket/handlers/entity.handlers";
import { ArchivistGateway } from "../../websocket/archivist.gateway";
import { EntityActions } from "@relica/websocket-contracts";

describe("entity metadata service and WebSocket route", () => {
  const query = jest.fn();
  const cache = { allDescendantsOf: jest.fn() };
  const service = new GellishBaseService(
    { execQuery: query } as any,
    cache as any,
  );
  beforeEach(() => jest.clearAllMocks());
  it("deduplicates input, normalizes bigint output and preserves input order in one query", async () => {
    query.mockResolvedValue([
      { uid: "2", nature: "kind", category_index: 1 },
      { uid: "1", nature: "individual", category_index: null },
    ]);
    expect(await service.getEntitiesMetadata([1, 2, 1], [10])).toEqual({
      entities: [
        { uid: 1, nature: "individual", category: "anything" },
        { uid: 2, nature: "kind", category: "physical-object" },
      ],
    });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][1].slice(0, 2)).toEqual([[1, 2], [10]]);
    expect(cache.allDescendantsOf).not.toHaveBeenCalled();
  });
  it("returns nothing without input or access, rejecting malformed scope", async () => {
    expect(await service.getEntitiesMetadata([], [10])).toEqual({
      entities: [],
    });
    expect(await service.getEntitiesMetadata([730000, 1], [])).toEqual({
      entities: [],
    });
    await expect(
      service.getEntitiesMetadata([1], null as any),
    ).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });
  it("does not convert DB errors into anything", async () => {
    query.mockRejectedValue(new Error("database failed"));
    await expect(service.getEntitiesMetadata([1], [10])).rejects.toThrow(
      "database failed",
    );
  });
  it("registers the new route and carries successful and failed acknowledgements", async () => {
    const handlers = new EntityHandlers(service, {} as any, {} as any);
    const gateway = new ArchivistGateway(
      handlers,
      ...(Array(14).fill({}) as [
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
      ]),
    );
    expect(Reflect.getMetadata("message", gateway.handleEntitiesMetadata)).toBe(
      EntityActions.METADATA_GET,
    );
    query.mockResolvedValue([{ uid: 1, nature: "kind", category_index: 1 }]);
    const response = await gateway.handleEntitiesMetadata({} as any, {
      id: "test",
      payload: { uids: [1], visibleCollections: [10] },
    });
    expect(response).toMatchObject({
      success: true,
      data: { entities: [{ uid: 1, category: "physical-object" }] },
    });
    const failure = await gateway.handleEntitiesMetadata({} as any, {
      id: "bad",
      payload: { uids: [1] },
    });
    expect(failure.success).toBe(false);
    expect(query).toHaveBeenCalledTimes(1);
  });
});
