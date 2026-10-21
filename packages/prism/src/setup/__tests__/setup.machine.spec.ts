import { createActor, InterpreterFrom } from "xstate";
import { setupMachine } from "../setup.machine";

describe("Setup State Machine", () => {
  let service: InterpreterFrom<typeof setupMachine>;

  beforeEach(() => {
    service = createActor(setupMachine);
    service.start();
  });

  afterEach(() => {
    service?.stop();
  });

  describe("Initial State", () => {
    it("should start in idle state", () => {
      expect(service.getSnapshot().value).toBe("idle");
      expect(service.getSnapshot().context.statusMessage).toBe("Idle");
    });

    it("should have initial context values", () => {
      const context = service.getSnapshot().context;
      expect(context.masterUser).toBeUndefined();
      expect(context.errorMessage).toBeUndefined();
      expect(context.dbCheckResult).toBeUndefined();
      expect(context.userCredentials).toBeUndefined();
      expect(context.seedFiles).toEqual([]);
      expect(context.processedCsvFiles).toEqual([]);
      expect(context.cacheResults).toEqual({});
    });
  });

  describe("Database Check Flow", () => {
    it("should transition from idle to checking_db on START_SETUP", () => {
      service.send({ type: "START_SETUP" });

      expect(service.getSnapshot().value).toBe("checking_db");
      expect(service.getSnapshot().context.statusMessage).toBe(
        "Checking database state...",
      );
    });

    it("should transition to awaiting_user_credentials when database is empty", () => {
      service.send({ type: "START_SETUP" });
      service.send({ type: "DB_CHECK_COMPLETE_EMPTY" });

      expect(service.getSnapshot().value).toBe("awaiting_user_credentials");
      expect(service.getSnapshot().context.dbCheckResult).toBe("empty");
      expect(service.getSnapshot().context.statusMessage).toBe(
        "Awaiting admin user credentials...",
      );
    });

    it("should transition directly to setup_complete when database is not empty", () => {
      service.send({ type: "START_SETUP" });
      service.send({ type: "DB_CHECK_COMPLETE_NOT_EMPTY" });

      expect(service.getSnapshot().value).toBe("setup_complete");
      expect(service.getSnapshot().context.dbCheckResult).toBe("not-empty");
      expect(service.getSnapshot().context.statusMessage).toBe(
        "Setup complete.",
      );
    });

    it("should handle database check errors", () => {
      service.send({ type: "START_SETUP" });
      service.send({
        type: "ERROR",
        errorMessage: "Database connection failed",
      });

      expect(service.getSnapshot().value).toBe("error");
      expect(service.getSnapshot().context.dbCheckResult).toBe("error");
      expect(service.getSnapshot().context.errorMessage).toBe(
        "Database connection failed",
      );
      expect(service.getSnapshot().context.statusMessage).toBe(
        "Error: Database connection failed",
      );
    });

    it("should handle database check errors with default message", () => {
      service.send({ type: "START_SETUP" });
      service.send({ type: "ERROR" });

      expect(service.getSnapshot().value).toBe("error");
      expect(service.getSnapshot().context.errorMessage).toBe(
        "Database check failed",
      );
    });
  });

  describe("Boot Check (#1367)", () => {
    it("goes from idle to setup_complete when the boot check finds data", () => {
      service.send({ type: "BOOT_FOUND_DATA" });

      expect(service.getSnapshot().value).toBe("setup_complete");
      expect(service.getSnapshot().context.dbCheckResult).toBe("not-empty");
    });

    it("reports a setup that never finished as an error (#1382)", () => {
      service.send({
        type: "BOOT_FOUND_UNFINISHED",
        errorMessage: "Setup didn't finish.",
      });

      expect(service.getSnapshot().value).toBe("error");
      expect(service.getSnapshot().context.errorMessage).toBe(
        "Setup didn't finish.",
      );
    });

    it("ignores a late boot check once setup has started", () => {
      service.send({ type: "START_SETUP" });
      service.send({ type: "DB_CHECK_COMPLETE_EMPTY" });
      service.send({ type: "BOOT_FOUND_DATA" });

      expect(service.getSnapshot().value).toBe("awaiting_user_credentials");
    });
  });

  describe("User Credentials Flow", () => {
    beforeEach(() => {
      // Navigate to awaiting_user_credentials state
      service.send({ type: "START_SETUP" });
      service.send({ type: "DB_CHECK_COMPLETE_EMPTY" });
    });

    it("should hold the credentials and start loading the library (#1382)", () => {
      const credentials = { username: "admin", password: "secure123" };
      service.send({ type: "SUBMIT_CREDENTIALS", data: credentials });

      expect(service.getSnapshot().value).toBe("seeding_db");
      expect(service.getSnapshot().context.userCredentials).toEqual(
        credentials,
      );
      expect(service.getSnapshot().context.masterUser).toBeUndefined();
      expect(service.getSnapshot().context.statusMessage).toBe(
        "Starting database seed...",
      );
    });
  });

  describe("Database Seeding Flow", () => {
    beforeEach(() => {
      // Navigate to seeding_db state
      service.send({ type: "START_SETUP" });
      service.send({ type: "DB_CHECK_COMPLETE_EMPTY" });
      service.send({
        type: "SUBMIT_CREDENTIALS",
        data: { username: "admin", password: "secure123" },
      });
    });

    it("should be in seeding_db state with correct message", () => {
      expect(service.getSnapshot().value).toBe("seeding_db");
      expect(service.getSnapshot().context.statusMessage).toBe(
        "Starting database seed...",
      );
    });

    it("should transition to building_caches after seeding complete", () => {
      service.send({ type: "SEEDING_COMPLETE" });

      expect(service.getSnapshot().value).toEqual({
        building_caches: "building_taxonomy_cache",
      });
      expect(service.getSnapshot().context.statusMessage).toBe(
        "Building taxonomy caches...",
      );
    });

    it("should transition to building_caches when seeding is skipped", () => {
      service.send({ type: "SEEDING_SKIPPED" });

      expect(service.getSnapshot().value).toEqual({
        building_caches: "building_taxonomy_cache",
      });
      expect(service.getSnapshot().context.statusMessage).toBe(
        "Building taxonomy caches...",
      );
    });

    it("should handle seeding errors", () => {
      service.send({ type: "ERROR", errorMessage: "Invalid seed data" });

      expect(service.getSnapshot().value).toBe("error");
      expect(service.getSnapshot().context.errorMessage).toBe(
        "Invalid seed data",
      );
    });

    it("should handle seeding errors with default message", () => {
      service.send({ type: "ERROR" });

      expect(service.getSnapshot().value).toBe("error");
      expect(service.getSnapshot().context.errorMessage).toBe("Seeding failed");
    });
  });

  describe("Cache Building Flow", () => {
    beforeEach(() => {
      // Navigate to building_caches state
      service.send({ type: "START_SETUP" });
      service.send({ type: "DB_CHECK_COMPLETE_EMPTY" });
      service.send({
        type: "SUBMIT_CREDENTIALS",
        data: { username: "admin", password: "secure123" },
      });
      service.send({ type: "SEEDING_COMPLETE" });
    });

    it("should start with building_taxonomy_cache substate", () => {
      expect(service.getSnapshot().value).toEqual({
        building_caches: "building_taxonomy_cache",
      });
      expect(service.getSnapshot().context.statusMessage).toBe(
        "Building taxonomy caches...",
      );
    });

    it("should build the entity embeddings once the taxonomy caches are built (#963)", () => {
      service.send({ type: "TAXONOMY_CACHE_COMPLETE" });

      expect(service.getSnapshot().value).toEqual({
        building_caches: "building_embeddings",
      });
      expect(service.getSnapshot().context.statusMessage).toBe(
        "Building entity embeddings...",
      );
      expect(service.getSnapshot().context.cacheResults.taxonomy).toBe(
        "success",
      );
    });

    it("should reach building_caches_complete once the embeddings are built", () => {
      service.send({ type: "TAXONOMY_CACHE_COMPLETE" });
      service.send({ type: "EMBEDDINGS_COMPLETE" });

      expect(service.getSnapshot().value).toEqual({
        building_caches: "building_caches_complete",
      });
      expect(service.getSnapshot().context.statusMessage).toBe(
        "...finished building entity embeddings.",
      );
      expect(service.getSnapshot().context.cacheResults.embeddings).toBe(
        "success",
      );
    });

    it("should carry on, not fail, when the embeddings are skipped", () => {
      service.send({ type: "TAXONOMY_CACHE_COMPLETE" });
      service.send({
        type: "EMBEDDINGS_SKIPPED",
        reason: "not_configured: no OPENAI_API_KEY",
      });

      expect(service.getSnapshot().value).toEqual({
        building_caches: "building_caches_complete",
      });
      expect(service.getSnapshot().context.statusMessage).toContain(
        "not_configured: no OPENAI_API_KEY",
      );
      expect(service.getSnapshot().context.cacheResults.embeddings).toBe(
        "skipped",
      );
      expect(service.getSnapshot().context.errorMessage).toBeUndefined();
    });

    it("should make the admin once all caches are built (#1382)", () => {
      service.send({ type: "TAXONOMY_CACHE_COMPLETE" });
      service.send({ type: "EMBEDDINGS_COMPLETE" });
      service.send({ type: "CACHE_BUILD_COMPLETE" });

      expect(service.getSnapshot().value).toBe("creating_admin_user");
      expect(service.getSnapshot().context.statusMessage).toBe(
        "Creating admin user...",
      );
    });

    it("should handle taxonomy cache build errors", () => {
      service.send({ type: "ERROR", errorMessage: "Taxonomy cache error" });

      expect(service.getSnapshot().value).toBe("error");
      expect(service.getSnapshot().context.errorMessage).toBe(
        "Taxonomy cache error",
      );
      expect(service.getSnapshot().context.cacheResults.taxonomy).toBe(
        "failed",
      );
    });

    it("should use default error messages for cache errors", () => {
      service.send({ type: "ERROR" });

      expect(service.getSnapshot().value).toBe("error");
      expect(service.getSnapshot().context.errorMessage).toBe(
        "Taxonomy cache build failed",
      );
      expect(service.getSnapshot().context.cacheResults.taxonomy).toBe(
        "failed",
      );
    });
  });

  describe("Admin User Flow (#1382)", () => {
    beforeEach(() => {
      service.send({ type: "START_SETUP" });
      service.send({ type: "DB_CHECK_COMPLETE_EMPTY" });
      service.send({
        type: "SUBMIT_CREDENTIALS",
        data: { username: "admin", password: "secure123" },
      });
      service.send({ type: "SEEDING_COMPLETE" });
      service.send({ type: "TAXONOMY_CACHE_COMPLETE" });
      service.send({ type: "EMBEDDINGS_COMPLETE" });
      service.send({ type: "CACHE_BUILD_COMPLETE" });
    });

    it("finishes setup once the admin exists, and drops the held password", () => {
      service.send({ type: "USER_CREATION_SUCCESS" });

      expect(service.getSnapshot().value).toBe("setup_complete");
      expect(service.getSnapshot().context.masterUser).toBe("admin");
      expect(service.getSnapshot().context.userCredentials).toBeUndefined();
    });

    it("should handle user creation errors", () => {
      service.send({ type: "ERROR", errorMessage: "User already exists" });

      expect(service.getSnapshot().value).toBe("error");
      expect(service.getSnapshot().context.errorMessage).toBe(
        "User already exists",
      );
    });

    it("should handle user creation errors with default message", () => {
      service.send({ type: "ERROR" });

      expect(service.getSnapshot().value).toBe("error");
      expect(service.getSnapshot().context.errorMessage).toBe(
        "User creation failed",
      );
    });
  });

  describe("Error Recovery (#1382)", () => {
    it("checks the database straight away on Try again", () => {
      service.send({ type: "START_SETUP" });
      service.send({ type: "ERROR", errorMessage: "Test error" });

      expect(service.getSnapshot().value).toBe("error");
      expect(service.getSnapshot().context.errorMessage).toBe("Test error");

      service.send({ type: "START_SETUP" });

      expect(service.getSnapshot().value).toBe("checking_db");
      expect(service.getSnapshot().context.errorMessage).toBeUndefined();
    });

    it("loads the library again with the credentials still held", () => {
      service.send({ type: "START_SETUP" });
      service.send({ type: "DB_CHECK_COMPLETE_EMPTY" });
      service.send({
        type: "SUBMIT_CREDENTIALS",
        data: { username: "admin", password: "secure123" },
      });
      service.send({ type: "ERROR", errorMessage: "Seeding failed" });

      service.send({ type: "START_SETUP" });
      service.send({ type: "DB_CHECK_COMPLETE_EMPTY" });

      expect(service.getSnapshot().value).toBe("seeding_db");
      expect(service.getSnapshot().context.userCredentials).toEqual({
        username: "admin",
        password: "secure123",
      });
    });

    it("asks for credentials again when none are held", () => {
      service.send({ type: "START_SETUP" });
      service.send({ type: "ERROR", errorMessage: "Database check failed" });

      service.send({ type: "START_SETUP" });
      service.send({ type: "DB_CHECK_COMPLETE_EMPTY" });

      expect(service.getSnapshot().value).toBe("awaiting_user_credentials");
    });
  });

  describe("Final State", () => {
    it("should mark setup_complete as final state", () => {
      // Navigate to setup_complete through database not empty path
      service.send({ type: "START_SETUP" });
      service.send({ type: "DB_CHECK_COMPLETE_NOT_EMPTY" });

      expect(service.getSnapshot().value).toBe("setup_complete");
      expect(service.getSnapshot().context.statusMessage).toBe(
        "Setup complete.",
      );
      expect(service.getSnapshot().status).toBe("done");
    });

    it("should complete through full flow", () => {
      // Complete full setup flow
      service.send({ type: "START_SETUP" });
      service.send({ type: "DB_CHECK_COMPLETE_EMPTY" });
      service.send({
        type: "SUBMIT_CREDENTIALS",
        data: { username: "admin", password: "secure123" },
      });
      service.send({ type: "SEEDING_COMPLETE" });
      service.send({ type: "TAXONOMY_CACHE_COMPLETE" });
      service.send({ type: "EMBEDDINGS_COMPLETE" });
      service.send({ type: "CACHE_BUILD_COMPLETE" });
      service.send({ type: "USER_CREATION_SUCCESS" });

      expect(service.getSnapshot().value).toBe("setup_complete");
      expect(service.getSnapshot().status).toBe("done");
      expect(service.getSnapshot().context.masterUser).toBe("admin");
      expect(service.getSnapshot().context.cacheResults).toEqual({
        taxonomy: "success",
        embeddings: "success",
      });
    });
  });

  describe("Context Updates", () => {
    it("should preserve context data through state transitions", () => {
      const credentials = { username: "testuser", password: "testpass" };

      service.send({ type: "START_SETUP" });
      service.send({ type: "DB_CHECK_COMPLETE_EMPTY" });
      service.send({ type: "SUBMIT_CREDENTIALS", data: credentials });
      service.send({ type: "SEEDING_COMPLETE" });

      const context = service.getSnapshot().context;
      expect(context.userCredentials).toEqual(credentials);
      expect(context.dbCheckResult).toBe("empty");
    });

    it("should accumulate cache results correctly", () => {
      // Navigate to cache building
      service.send({ type: "START_SETUP" });
      service.send({ type: "DB_CHECK_COMPLETE_EMPTY" });
      service.send({
        type: "SUBMIT_CREDENTIALS",
        data: { username: "admin", password: "secure123" },
      });
      service.send({ type: "SEEDING_COMPLETE" });

      expect(service.getSnapshot().context.cacheResults).toEqual({});

      service.send({ type: "TAXONOMY_CACHE_COMPLETE" });
      expect(service.getSnapshot().context.cacheResults).toEqual({
        taxonomy: "success",
      });

      service.send({ type: "EMBEDDINGS_SKIPPED", reason: "NOUS away" });
      expect(service.getSnapshot().context.cacheResults).toEqual({
        taxonomy: "success",
        embeddings: "skipped",
      });
    });
  });
});
