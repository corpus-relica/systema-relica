import { GellishBaseService } from "../gellish-base.service";
import { EntityHandlers } from "../../websocket/handlers/entity.handlers";
import { ArchivistGateway } from "../../websocket/archivist.gateway";
import { EntityActions } from "@relica/websocket-contracts";
import {
  ENTITY_METADATA_DEPTH_QUERY,
  ENTITY_METADATA_QUERY,
} from "../entity-metadata.query";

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
    expect(await service.getEntitiesMetadata(["1", "2", "1"], ["10"])).toEqual({
      entities: [
        { uid: "1", nature: "individual", category: "anything" },
        { uid: "2", nature: "kind", category: "physical-object" },
      ],
    });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][1].slice(0, 2)).toEqual([["1", "2"], ["10"]]);
    expect(cache.allDescendantsOf).not.toHaveBeenCalled();
  });
  it("answers depth only when asked, from the counting query (#1401)", async () => {
    query.mockResolvedValue([
      { uid: "2", nature: "kind", category_index: 1, depth: "3" },
      { uid: "1", nature: "kind", category_index: 1, depth: null },
    ]);
    expect(
      await service.getEntitiesMetadata(["1", "2"], ["10"], { depth: true }),
    ).toEqual({
      entities: [
        { uid: "1", nature: "kind", category: "physical-object" },
        { uid: "2", nature: "kind", category: "physical-object", depth: 3 },
      ],
    });
    expect(query.mock.calls[0][0]).toBe(ENTITY_METADATA_DEPTH_QUERY);
    await service.getEntitiesMetadata(["1", "2"], ["10"]);
    expect(query.mock.calls[1][0]).toBe(ENTITY_METADATA_QUERY);
  });
  it("returns nothing without input or access, rejecting malformed scope", async () => {
    expect(await service.getEntitiesMetadata([], ["10"])).toEqual({
      entities: [],
    });
    expect(await service.getEntitiesMetadata(["730000", "1"], [])).toEqual({
      entities: [],
    });
    await expect(
      service.getEntitiesMetadata(["1"], null as any),
    ).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });
  it("does not convert DB errors into anything", async () => {
    query.mockRejectedValue(new Error("database failed"));
    await expect(service.getEntitiesMetadata(["1"], ["10"])).rejects.toThrow(
      "database failed",
    );
  });
  it("registers the new route and carries successful and failed acknowledgements", async () => {
    const handlers = new EntityHandlers(
      service,
      {} as any,
      {} as any,
      {} as any,
    );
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
      {} as any, // StatsHandlers (#1043)
      {} as any, // ReconcileHandlers (#1397)
      {} as any, // LibraryHandlers (#1340)
    );
    expect(Reflect.getMetadata("message", gateway.handleEntitiesMetadata)).toBe(
      EntityActions.METADATA_GET,
    );
    query.mockResolvedValue([{ uid: "1", nature: "kind", category_index: 1 }]);
    const response = await gateway.handleEntitiesMetadata({} as any, {
      id: "test",
      payload: { uids: ["1"], visibleCollections: ["10"] },
    });
    expect(response).toMatchObject({
      success: true,
      data: { entities: [{ uid: "1", category: "physical-object" }] },
    });
    const failure = await gateway.handleEntitiesMetadata({} as any, {
      id: "bad",
      payload: { uids: ["1"] },
    });
    expect(failure.success).toBe(false);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).toBe(ENTITY_METADATA_QUERY);
    query.mockResolvedValue([
      { uid: "1", nature: "kind", category_index: 1, depth: 2 },
    ]);
    const deep = await gateway.handleEntitiesMetadata({} as any, {
      id: "deep",
      payload: { uids: ["1"], visibleCollections: ["10"], withDepth: true },
    });
    expect(deep).toMatchObject({
      success: true,
      data: { entities: [{ uid: "1", depth: 2 }] },
    });
    expect(query.mock.calls[1][0]).toBe(ENTITY_METADATA_DEPTH_QUERY);
  });
});
