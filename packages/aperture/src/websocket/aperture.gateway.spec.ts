import { ApertureGateway } from "./aperture.gateway";

describe("ApertureGateway", () => {
  describe("clearEnvironment", () => {
    it("broadcasts facts unloaded with the UUID environment id", async () => {
      const environmentService = {
        findOne: jest.fn(),
        clearFacts: jest.fn(),
      };
      const archivistClient = {
        on: jest.fn(),
      };

      const gateway = new ApertureGateway(
        environmentService as any,
        archivistClient as any,
      );
      const serverEmit = jest.fn();
      (gateway as any).server = { emit: serverEmit };

      const environmentId = "2f6fc924-6e6c-4b0c-bf83-c298b2e5cf41";
      const userId = "42";
      environmentService.findOne.mockResolvedValue({
        id: environmentId,
        facts: [{ fact_uid: "10" }, { fact_uid: "11" }],
      });
      environmentService.clearFacts.mockResolvedValue(undefined);

      const response = await gateway.clearEnvironment({} as any, {
        id: "req-1",
        type: "aperture.environment/clear",
        payload: { userId, environmentId },
      });

      expect(environmentService.findOne).toHaveBeenCalledWith(
        environmentId,
        userId,
      );
      expect(environmentService.clearFacts).toHaveBeenCalledWith(
        environmentId,
        userId,
      );
      expect(serverEmit).toHaveBeenCalledWith(
        "aperture.facts/unloaded",
        expect.objectContaining({
          factUids: ["10", "11"],
          modelUids: [],
          userId: Number(userId),
          environmentId,
        }),
      );
      expect(response).toEqual(
        expect.objectContaining({
          success: true,
          data: expect.objectContaining({ factUids: ["10", "11"] }),
        }),
      );
    });
  });

  describe("change origin (#995)", () => {
    // Origin is pure pass-through: the payload declares it, the broadcast
    // repeats it, Aperture never decides it. That makes it exactly the kind of
    // wiring that regresses without a single error — a dropped argument leaves
    // every agent change looking unattributed, so nothing anywhere reads as
    // obviously wrong.
    const makeGateway = () => {
      const environmentService = {
        findOne: jest.fn(),
        clearFacts: jest.fn(),
        selectEntity: jest.fn(),
      };
      const archivistClient = { on: jest.fn() };
      const gateway = new ApertureGateway(
        environmentService as any,
        archivistClient as any,
      );
      const serverEmit = jest.fn();
      (gateway as any).server = { emit: serverEmit };
      return { gateway, environmentService, serverEmit };
    };

    const environmentId = "2f6fc924-6e6c-4b0c-bf83-c298b2e5cf41";

    it("carries an agent origin through to the unloaded broadcast", async () => {
      const { gateway, environmentService, serverEmit } = makeGateway();
      environmentService.findOne.mockResolvedValue({
        id: environmentId,
        facts: [{ fact_uid: "10" }],
      });
      environmentService.clearFacts.mockResolvedValue(undefined);

      await gateway.clearEnvironment(
        {} as any,
        {
          id: "req-1",
          type: "aperture.environment/clear",
          payload: { userId: "42", environmentId, origin: "agent" },
        } as any,
      );

      expect(serverEmit).toHaveBeenCalledWith(
        "aperture.facts/unloaded",
        expect.objectContaining({ origin: "agent" }),
      );
    });

    it("leaves origin undefined when the caller declares none", async () => {
      const { gateway, environmentService, serverEmit } = makeGateway();
      environmentService.findOne.mockResolvedValue({
        id: environmentId,
        facts: [{ fact_uid: "10" }],
      });
      environmentService.clearFacts.mockResolvedValue(undefined);

      await gateway.clearEnvironment(
        {} as any,
        {
          id: "req-2",
          type: "aperture.environment/clear",
          payload: { userId: "42", environmentId },
        } as any,
      );

      // Absent, not 'user' — Aperture reports what it was told and nothing
      // more. Consumers must treat absence as unknown/legacy.
      expect(serverEmit).toHaveBeenCalledWith(
        "aperture.facts/unloaded",
        expect.objectContaining({ origin: undefined }),
      );
    });

    it("carries an agent origin through to the entity-selected broadcast", async () => {
      const { gateway, environmentService, serverEmit } = makeGateway();
      environmentService.selectEntity.mockResolvedValue(undefined);

      await gateway.selectEntity(
        {} as any,
        {
          id: "req-3",
          type: "aperture.entity/select",
          payload: {
            userId: 42,
            environmentId,
            uid: "1000000081",
            origin: "agent",
          },
        } as any,
      );

      expect(serverEmit).toHaveBeenCalledWith(
        "aperture.entity/selected",
        expect.objectContaining({ uid: "1000000081", origin: "agent" }),
      );
    });

    it("carries agent origin into every nested bulk-load request", async () => {
      const { gateway, environmentService } = makeGateway();
      environmentService.findOne.mockResolvedValue({
        id: environmentId,
        facts: [],
      });
      const entityLoad = jest
        .spyOn(gateway, "entityLoad")
        .mockResolvedValue({ success: true, data: { facts: [] } } as any);

      await gateway.entityLoadMultiple(
        {} as any,
        {
          id: "req-4",
          type: "aperture.entity/load-multiple",
          payload: {
            userId: 42,
            environmentId,
            entityUids: ["1000000081", "1000000082"],
            visibleCollections: ["500001"],
            origin: "agent",
          },
        } as any,
      );

      expect(entityLoad).toHaveBeenCalledTimes(2);
      expect(entityLoad).toHaveBeenNthCalledWith(
        1,
        expect.anything(),
        expect.objectContaining({
          payload: expect.objectContaining({
            entityUid: "1000000081",
            origin: "agent",
          }),
        }),
      );
      expect(entityLoad).toHaveBeenNthCalledWith(
        2,
        expect.anything(),
        expect.objectContaining({
          payload: expect.objectContaining({
            entityUid: "1000000082",
            origin: "agent",
          }),
        }),
      );
    });
  });

  describe("entityLoad (#32)", () => {
    it("relates the entity to a selected # number by its UID text", async () => {
      // parseInt("#34E-1") is NaN, which found no relating facts.
      const environmentService = {
        findOne: jest.fn().mockResolvedValue({
          id: "env-a",
          selectedEntityId: "#34E-1",
          facts: [],
        }),
        addFacts: jest.fn(),
      };
      const archivistClient = {
        on: jest.fn(),
        getDefinitiveFacts: jest.fn().mockResolvedValue([]),
        getFactsRelatingEntities: jest.fn().mockResolvedValue({ facts: [] }),
      };
      const gateway = new ApertureGateway(
        environmentService as any,
        archivistClient as any,
      );
      (gateway as any).server = { emit: jest.fn() };

      await gateway.entityLoad(
        {} as any,
        {
          id: "req-9",
          type: "aperture.entity/load",
          payload: {
            userId: 42,
            environmentId: "env-a",
            entityUid: "1000000081",
            visibleCollections: ["500001"],
          },
        } as any,
      );

      expect(archivistClient.getFactsRelatingEntities).toHaveBeenCalledWith(
        "1000000081",
        "#34E-1",
        ["500001"],
      );
    });
  });

  describe("relationInstanceLoad (#948)", () => {
    const fact = {
      fact_uid: "2000000001",
      lh_object_uid: "100",
      rel_type_uid: "1190",
      rh_object_uid: "200",
    };

    const makeGateway = (archivistClientOverrides = {}) => {
      const environmentService = {
        findOne: jest.fn(),
        findDefaultForUser: jest.fn(),
        addFacts: jest.fn(),
      };
      const archivistClient = {
        on: jest.fn(),
        getFact: jest.fn().mockResolvedValue(fact),
        ...archivistClientOverrides,
      };
      const gateway = new ApertureGateway(
        environmentService as any,
        archivistClient as any,
      );
      const serverEmit = jest.fn();
      (gateway as any).server = { emit: serverEmit };
      return { gateway, environmentService, archivistClient, serverEmit };
    };

    it("re-fetches the fact scoped, adds it to the environment, and broadcasts", async () => {
      const { gateway, environmentService, archivistClient, serverEmit } =
        makeGateway();
      const environmentId = "2f6fc924-6e6c-4b0c-bf83-c298b2e5cf41";
      environmentService.findOne.mockResolvedValue({ id: environmentId });
      environmentService.addFacts.mockResolvedValue({
        id: environmentId,
        facts: [fact],
      });

      const response = await gateway.relationInstanceLoad(
        {} as any,
        {
          id: "req-1",
          type: "aperture.relation/instance-load",
          payload: {
            userId: 42,
            environmentId,
            factUid: fact.fact_uid,
            visibleCollections: ["500001"],
          },
        } as any,
      );

      expect(archivistClient.getFact).toHaveBeenCalledWith(fact.fact_uid, [
        "500001",
      ]);
      expect(environmentService.addFacts).toHaveBeenCalledWith(
        environmentId,
        "42",
        [fact],
      );
      expect(serverEmit).toHaveBeenCalledWith(
        "aperture.facts/loaded",
        expect.objectContaining({ facts: [fact], environmentId }),
      );
      expect(response).toEqual(
        expect.objectContaining({
          success: true,
          data: expect.objectContaining({ facts: [fact] }),
        }),
      );
    });

    it("falls back to the default environment when environmentId is absent", async () => {
      const { gateway, environmentService } = makeGateway();
      environmentService.findDefaultForUser.mockResolvedValue({ id: "env-1" });
      environmentService.addFacts.mockResolvedValue({ id: "env-1" });

      await gateway.relationInstanceLoad(
        {} as any,
        {
          id: "req-2",
          type: "aperture.relation/instance-load",
          payload: {
            userId: 42,
            factUid: fact.fact_uid,
            visibleCollections: [],
          },
        } as any,
      );

      expect(environmentService.findDefaultForUser).toHaveBeenCalledWith("42");
      expect(environmentService.findOne).not.toHaveBeenCalled();
    });

    it("errors without touching the environment when the fact is not visible (truthy miss-envelope)", async () => {
      const { gateway, environmentService, serverEmit } = makeGateway({
        // #937: socket client resolves {success, data: null} on misses
        getFact: jest.fn().mockResolvedValue({ success: true, data: null }),
      });

      const response = await gateway.relationInstanceLoad(
        {} as any,
        {
          id: "req-3",
          type: "aperture.relation/instance-load",
          payload: { userId: 42, factUid: 999, visibleCollections: [500001] },
        } as any,
      );

      expect(response.success).toBe(false);
      expect(environmentService.addFacts).not.toHaveBeenCalled();
      expect(serverEmit).not.toHaveBeenCalled();
    });
  });

  describe("deletion events (#1050)", () => {
    // Archivist announces every committed deletion; Aperture evicts the facts
    // from every environment holding them. These are cascade evictions: no
    // actor asked for them, so they carry no origin (#995).
    let listeners: Record<string, (event: any) => Promise<void>>;
    let environmentService: { evictDeleted: jest.Mock };
    let serverEmit: jest.Mock;
    let gateway: ApertureGateway;

    beforeEach(() => {
      listeners = {};
      environmentService = { evictDeleted: jest.fn().mockResolvedValue([]) };
      const archivistClient = {
        on: jest.fn((event, listener) => (listeners[event] = listener)),
      };
      gateway = new ApertureGateway(
        environmentService as any,
        archivistClient as any,
      );
      serverEmit = jest.fn();
      (gateway as any).server = { emit: serverEmit };
      (gateway as any).onGatewayInit({});
    });

    const evicted = (id: string, removed: string[], orphaned: string[]) => ({
      environment: { id, userId: "42" },
      removedFactUids: removed,
      orphanedEntityUids: orphaned,
    });

    it("evicts the deleted facts of a fact event and broadcasts once per environment", async () => {
      environmentService.evictDeleted.mockResolvedValue([
        evicted("env-a", ["10", "11"], ["3"]),
        evicted("env-b", ["11"], []),
      ]);

      await listeners["fact:deleted"]({
        fact_uids: ["10", "11"],
        deletedFacts: [],
      });

      expect(environmentService.evictDeleted).toHaveBeenCalledWith(
        ["10", "11"],
        [],
      );
      expect(serverEmit).toHaveBeenCalledTimes(2);
      expect(serverEmit).toHaveBeenNthCalledWith(1, "aperture.facts/unloaded", {
        factUids: ["10", "11"],
        modelUids: ["3"],
        userId: "42",
        environmentId: "env-a",
        origin: undefined,
      });
      expect(serverEmit).toHaveBeenNthCalledWith(
        2,
        "aperture.facts/unloaded",
        expect.objectContaining({ factUids: ["11"], environmentId: "env-b" }),
      );
    });

    it("evicts a deleted entity and the facts deleted with it", async () => {
      await listeners["entity:deleted"]({
        uids: ["7"],
        deletedFacts: [
          {
            fact_uid: "20",
            lh_object_uid: "7",
            rel_type_uid: "1225",
            rh_object_uid: "1",
          },
        ],
      });

      expect(environmentService.evictDeleted).toHaveBeenCalledWith(
        ["20"],
        ["7"],
      );
    });

    it("does nothing for an event with nothing in it", async () => {
      await listeners["fact:deleted"]({ fact_uids: [], deletedFacts: [] });
      await listeners["entity:deleted"]({});

      expect(environmentService.evictDeleted).not.toHaveBeenCalled();
      expect(serverEmit).not.toHaveBeenCalled();
    });

    it("runs one eviction at a time", async () => {
      const order: string[] = [];
      let release: () => void;
      environmentService.evictDeleted
        .mockImplementationOnce(async () => {
          order.push("first start");
          await new Promise<void>((resolve) => (release = resolve));
          order.push("first end");
          return [];
        })
        .mockImplementationOnce(async () => {
          order.push("second start");
          return [];
        });

      const first = listeners["fact:deleted"]({
        fact_uids: ["1"],
        deletedFacts: [],
      });
      const second = listeners["fact:deleted"]({
        fact_uids: ["2"],
        deletedFacts: [],
      });
      await new Promise((resolve) => setImmediate(resolve));
      release!();
      await Promise.all([first, second]);

      expect(order).toEqual(["first start", "first end", "second start"]);
    });

    it("keeps going after an eviction fails", async () => {
      (gateway as any).logger = { error: jest.fn() };
      environmentService.evictDeleted
        .mockRejectedValueOnce(new Error("db down"))
        .mockResolvedValueOnce([evicted("env-a", ["2"], [])]);

      await listeners["fact:deleted"]({ fact_uids: ["1"], deletedFacts: [] });
      await listeners["fact:deleted"]({ fact_uids: ["2"], deletedFacts: [] });

      expect(serverEmit).toHaveBeenCalledTimes(1);
    });
  });

  describe("change events (#1377)", () => {
    // Archivist announces every committed rewrite of existing facts; Aperture
    // updates every environment holding them, on the same one-at-a-time queue
    // as evictions. Cascades: no origin (#995).
    let listeners: Record<string, (event: any) => Promise<void>>;
    let environmentService: {
      evictDeleted: jest.Mock;
      applyChanges: jest.Mock;
    };
    let serverEmit: jest.Mock;
    let gateway: ApertureGateway;

    beforeEach(() => {
      listeners = {};
      environmentService = {
        evictDeleted: jest.fn().mockResolvedValue([]),
        applyChanges: jest.fn().mockResolvedValue([]),
      };
      const archivistClient = {
        on: jest.fn((event, listener) => (listeners[event] = listener)),
      };
      gateway = new ApertureGateway(
        environmentService as any,
        archivistClient as any,
      );
      serverEmit = jest.fn();
      (gateway as any).server = { emit: serverEmit };
      (gateway as any).logger = { error: jest.fn(), warn: jest.fn() };
      (gateway as any).onGatewayInit({});
    });

    const row = {
      fact_uid: "11",
      lh_object_uid: "1",
      rel_type_uid: "5138",
      rh_object_uid: "2",
      lh_object_name: "Richard Jones",
    };

    it("applies a fact edit and broadcasts the facts that changed, per environment", async () => {
      environmentService.applyChanges.mockResolvedValue([
        { environment: { id: "env-a", userId: "42" }, facts: [row] },
        { environment: { id: "env-b", userId: "7" }, facts: [row] },
      ]);

      await listeners["fact:updated"]({ fact: { ...row, fact_uid: "11" } });

      expect(environmentService.applyChanges).toHaveBeenCalledWith(
        [{ fact_uid: "11", set: row }],
        undefined,
      );
      expect(serverEmit.mock.calls).toEqual([
        [
          "aperture.facts/updated",
          { facts: [row], userId: "42", environmentId: "env-a" },
        ],
        [
          "aperture.facts/updated",
          { facts: [row], userId: "7", environmentId: "env-b" },
        ],
      ]);
    });

    it("applies a rename's per-fact changes", async () => {
      const changes = [
        { fact_uid: "11", set: { lh_object_name: "Richard Jones" } },
        { fact_uid: "12", set: { rh_object_name: "Richard Jones" } },
      ];

      await listeners["entity:renamed"]({
        entity_uid: "1",
        new_name: "Richard Jones",
        changes,
      });

      expect(environmentService.applyChanges).toHaveBeenCalledWith(
        changes,
        undefined,
      );
    });

    it("applies a collection update: its classification, and its name on every fact in it", async () => {
      const classification = {
        fact_uid: "13",
        lh_object_uid: "600",
        rel_type_uid: "1225",
        rh_object_uid: "970178",
      };

      await listeners["entity:collection-updated"]({
        collection_uid: "600",
        collection_name: "Field notes",
        facts: [classification],
      });

      expect(environmentService.applyChanges).toHaveBeenCalledWith(
        [{ fact_uid: "13", set: classification }],
        { uid: "600", name: "Field notes" },
      );
    });

    it("applies facts announced after direct SQL, then drops the missing ones, in one run (#951)", async () => {
      const order: string[] = [];
      environmentService.applyChanges.mockImplementationOnce(async () => {
        order.push("apply");
        return [];
      });
      environmentService.evictDeleted.mockImplementationOnce(async () => {
        order.push("evict");
        return [];
      });

      await listeners["fact:resynced"]({
        facts: [{ ...row, fact_uid: "11" }],
        missing: ["12"],
      });

      expect(environmentService.applyChanges).toHaveBeenCalledWith(
        [{ fact_uid: "11", set: row }],
        undefined,
      );
      expect(environmentService.evictDeleted).toHaveBeenCalledWith(["12"], []);
      expect(order).toEqual(["apply", "evict"]);
    });

    it("skips the part of a resync that is empty", async () => {
      await listeners["fact:resynced"]({ facts: [row], missing: [] });
      await listeners["fact:resynced"]({ facts: [], missing: ["12"] });
      await listeners["fact:resynced"]({ facts: [], missing: [] });

      expect(environmentService.applyChanges).toHaveBeenCalledTimes(1);
      expect(environmentService.evictDeleted).toHaveBeenCalledTimes(1);
    });

    it("ignores a malformed event", async () => {
      await listeners["fact:updated"]({ updatedFact: row });
      await listeners["entity:renamed"]({ entity_uid: "1" });
      await listeners["entity:collection-updated"]({});
      await listeners["fact:resynced"]({ facts: [row] });

      expect(environmentService.applyChanges).not.toHaveBeenCalled();
      expect((gateway as any).logger.warn).toHaveBeenCalledTimes(4);
    });

    it("runs changes and evictions one at a time, in the order they came", async () => {
      const order: string[] = [];
      let release: () => void;
      environmentService.evictDeleted.mockImplementationOnce(async () => {
        order.push("evict start");
        await new Promise<void>((resolve) => (release = resolve));
        order.push("evict end");
        return [];
      });
      environmentService.applyChanges.mockImplementationOnce(async () => {
        order.push("rename");
        return [];
      });

      const evicting = listeners["fact:deleted"]({
        fact_uids: ["11"],
        deletedFacts: [],
      });
      const renaming = listeners["entity:renamed"]({
        entity_uid: "1",
        new_name: "Richard Jones",
        changes: [{ fact_uid: "11", set: { lh_object_name: "Richard Jones" } }],
      });
      await new Promise((resolve) => setImmediate(resolve));
      release!();
      await Promise.all([evicting, renaming]);

      expect(order).toEqual(["evict start", "evict end", "rename"]);
    });

    it("keeps going after a change fails", async () => {
      environmentService.applyChanges
        .mockRejectedValueOnce(new Error("db down"))
        .mockResolvedValueOnce([
          { environment: { id: "env-a", userId: "42" }, facts: [row] },
        ]);

      await listeners["fact:updated"]({ fact: row });
      await listeners["fact:updated"]({ fact: row });

      expect(serverEmit).toHaveBeenCalledTimes(1);
    });
  });
});
