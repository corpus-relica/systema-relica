import { NotFoundException } from "@nestjs/common";
import { EnvironmentManagementService } from "./environment-management.service";

describe("EnvironmentManagementService (#995)", () => {
  const ENV_ID = "2f6fc924-6e6c-4b0c-bf83-c298b2e5cf41";
  const USER_ID = "42";
  const SCOPE = ["500001", "500002"];

  const makeService = (
    overrides: {
      aperture?: Record<string, unknown>;
      archivist?: Record<string, unknown>;
    } = {},
  ) => {
    const apertureClient = {
      getEnvironment: jest.fn().mockResolvedValue({ id: ENV_ID }),
      loadEntity: jest.fn().mockResolvedValue({}),
      loadMultipleEntities: jest.fn().mockResolvedValue({}),
      loadAllRelatedFacts: jest.fn().mockResolvedValue({}),
      loadSubtypesCone: jest.fn().mockResolvedValue({}),
      unloadEntity: jest.fn().mockResolvedValue({}),
      unloadMultipleEntities: jest.fn().mockResolvedValue({}),
      selectEntity: jest.fn().mockResolvedValue({}),
      selectFact: jest.fn().mockResolvedValue({}),
      clearEnvironmentEntities: jest.fn().mockResolvedValue({}),
      ...overrides.aperture,
    };
    const archivistClient = {
      getDefinitiveFacts: jest.fn().mockResolvedValue([{ fact_uid: "1" }]),
      getFact: jest.fn().mockResolvedValue({ fact_uid: "2000000001" }),
      ...overrides.archivist,
    };
    const service = new EnvironmentManagementService(
      apertureClient as any,
      archivistClient as any,
    );
    return { service, apertureClient, archivistClient };
  };

  describe("origin", () => {
    // Hardcoded rather than caller-supplied: these routes are the agent's
    // surface and nothing else's, so a caller cannot mislabel itself.
    it("stamps every mutation as the agent's", async () => {
      const { service, apertureClient } = makeService();

      await service.loadEntity(USER_ID, "1000000081", SCOPE);
      await service.unloadEntity(USER_ID, "1000000081");
      await service.unloadEntities(USER_ID, ["1000000081"]);
      await service.clearEnvironment(USER_ID);

      expect(apertureClient.loadEntity).toHaveBeenCalledWith(
        42,
        "1000000081",
        ENV_ID,
        SCOPE,
        "agent",
      );
      expect(apertureClient.unloadEntity).toHaveBeenCalledWith(
        42,
        "1000000081",
        ENV_ID,
        "agent",
      );
      expect(apertureClient.unloadMultipleEntities).toHaveBeenCalledWith(
        42,
        ["1000000081"],
        ENV_ID,
        "agent",
      );
      expect(apertureClient.clearEnvironmentEntities).toHaveBeenCalledWith(
        USER_ID,
        ENV_ID,
        "agent",
      );
    });
  });

  describe("collection scoping", () => {
    it("threads the caller's scope into loads", async () => {
      const { service, apertureClient } = makeService();

      await service.loadSubtypesCone(USER_ID, "730044", SCOPE);

      expect(apertureClient.loadSubtypesCone).toHaveBeenCalledWith(
        42,
        "730044",
        ENV_ID,
        SCOPE,
        "agent",
      );
    });

    it("passes an empty scope through rather than widening it", async () => {
      // Default-deny: empty means nothing is visible, never everything. The
      // inverse — treating [] as "no filter" — is a documented fail-open in
      // this codebase, so it must not be reintroduced here.
      const { service, apertureClient } = makeService();

      await service.loadEntity(USER_ID, "1000000081", []);

      expect(apertureClient.loadEntity).toHaveBeenCalledWith(
        42,
        "1000000081",
        ENV_ID,
        [],
        "agent",
      );
    });
  });

  describe("select_entity visibility check (ADR-027 §8)", () => {
    it("selects an entity the caller can see", async () => {
      const { service, apertureClient, archivistClient } = makeService();

      await service.selectEntity(USER_ID, "1000000081", SCOPE);

      expect(archivistClient.getDefinitiveFacts).toHaveBeenCalledWith(
        "1000000081",
        SCOPE,
      );
      expect(apertureClient.selectEntity).toHaveBeenCalledWith(
        42,
        ENV_ID,
        "1000000081",
        "agent",
      );
    });

    it("refuses an entity outside the caller's collections, without selecting", async () => {
      // The failure this exists to prevent: select succeeds, then every read
      // about the selection comes back empty, and an empty read under
      // default-deny is indistinguishable from "there is nothing there".
      const { service, apertureClient } = makeService({
        archivist: { getDefinitiveFacts: jest.fn().mockResolvedValue([]) },
      });

      await expect(
        service.selectEntity(USER_ID, "1000000081", SCOPE),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(apertureClient.selectEntity).not.toHaveBeenCalled();
    });

    it("refuses on the truthy miss-envelope, not just on a bare empty array", async () => {
      // Socket clients resolve `{success, data: null}` for a miss (#937), and
      // that envelope is itself truthy — so presence must key on the rows.
      const { service, apertureClient } = makeService({
        archivist: {
          getDefinitiveFacts: jest
            .fn()
            .mockResolvedValue({ success: true, data: null }),
        },
      });

      await expect(
        service.selectEntity(USER_ID, "1000000081", SCOPE),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(apertureClient.selectEntity).not.toHaveBeenCalled();
    });

    it("selects a fact visible in the caller's collections", async () => {
      const { service, apertureClient, archivistClient } = makeService();

      await service.selectFact(USER_ID, "2000000001", SCOPE);

      expect(archivistClient.getDefinitiveFacts).not.toHaveBeenCalled();
      expect(archivistClient.getFact).toHaveBeenCalledWith("2000000001", SCOPE);
      expect(apertureClient.selectFact).toHaveBeenCalledWith(
        42,
        ENV_ID,
        "2000000001",
        "agent",
      );
    });

    it("refuses a fact outside the caller's collections, without selecting", async () => {
      const { service, apertureClient } = makeService({
        archivist: { getFact: jest.fn().mockResolvedValue(null) },
      });

      await expect(
        service.selectFact(USER_ID, "2000000001", SCOPE),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(apertureClient.selectFact).not.toHaveBeenCalled();
    });

    it("refuses a fact returned in a truthy miss envelope", async () => {
      const { service, apertureClient } = makeService({
        archivist: {
          getFact: jest.fn().mockResolvedValue({ success: true, data: null }),
        },
      });

      await expect(
        service.selectFact(USER_ID, "2000000001", SCOPE),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(apertureClient.selectFact).not.toHaveBeenCalled();
    });
  });

  describe("environment resolution", () => {
    it("resolves the user's default environment", async () => {
      const { service, apertureClient } = makeService();

      await expect(service.resolveEnvironmentId(USER_ID)).resolves.toBe(ENV_ID);
      expect(apertureClient.getEnvironment).toHaveBeenCalledWith(42);
    });

    it("tolerates the nested envelope", async () => {
      // Portal has answered this both ways historically.
      const { service } = makeService({
        aperture: {
          getEnvironment: jest
            .fn()
            .mockResolvedValue({ environment: { id: ENV_ID } }),
        },
      });

      await expect(service.resolveEnvironmentId(USER_ID)).resolves.toBe(ENV_ID);
    });

    it("throws rather than acting on an undefined environment", async () => {
      const { service, apertureClient } = makeService({
        aperture: { getEnvironment: jest.fn().mockResolvedValue({}) },
      });

      await expect(
        service.resolveEnvironmentId(USER_ID),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(apertureClient.loadEntity).not.toHaveBeenCalled();
    });
  });
});
