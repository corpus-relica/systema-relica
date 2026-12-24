import {
  Injectable,
  OnApplicationBootstrap,
  OnModuleInit,
  Inject,
  forwardRef,
} from "@nestjs/common";
import { isEmail } from "class-validator";
import { createSetupActor, SetupEvent, SetupContext } from "./setup.machine";
import { PostgresService } from "../database/postgres.service";
import { BatchService } from "../batch/batch.service";
import { CacheService } from "../cache/cache.service";
import { UsersService } from "../database/users/users.service";
import { AdminCredentials, ShutterClient } from "./shutter.client";
import {
  ApertureSocketClient,
  ArchivistSocketClient,
} from "@relica/websocket-clients";
import type { DeleteScope } from "@relica/websocket-contracts";
import { CLASSIFICATION, isUid, SPECIALIZATION, type Uid } from "@relica/types";
import { Actor } from "xstate";

const COLLECTION_OF_FACTS: Uid = "970178";
const COLLECTION_OF_INDIVIDUAL_THINGS: Uid = "1330";
const ELEMENT_OF: Uid = "1227";

/** Answers the value if it is a UID as text, else null. */
const uidOrNull = (value: unknown): Uid | null => (isUid(value) ? value : null);

const BOOT_CHECK_WAIT_MS = 5000;

export const UNFINISHED_SETUP_MESSAGE =
  "Setup didn't finish. Press Try again to load the library again and finish it.";

export const NOT_AWAITING_CREDENTIALS_MESSAGE =
  "Setup isn't waiting for the admin's details";

/** Answers the setup state's context without the admin's password. */
function loggable(context: SetupContext) {
  return context.userCredentials
    ? {
        ...context,
        userCredentials: { ...context.userCredentials, password: "[redacted]" },
      }
    : context;
}

@Injectable()
export class SetupService implements OnModuleInit, OnApplicationBootstrap {
  private actor: Actor<any>;
  private webSocketGateway: any;
  private bootCheck: Promise<void> = Promise.resolve();

  constructor(
    private postgresService: PostgresService,
    @Inject(forwardRef(() => BatchService)) private batchService: BatchService,
    @Inject(forwardRef(() => CacheService)) private cacheService: CacheService,
    private usersService: UsersService,
    private apertureClient: ApertureSocketClient,
    private archivistClient: ArchivistSocketClient,
    private shutterClient: ShutterClient,
  ) {}

  onModuleInit() {
    this.startActor();
  }

  /**
   * Answers a new, idle setup machine whose changes are broadcast and acted on.
   */
  private startActor() {
    this.actor = createSetupActor();

    this.actor.subscribe((state) => {
      console.log(
        "Setup state changed:",
        JSON.stringify(state.value),
        loggable(state.context),
      );
      this.broadcastStateUpdate(state.context, state.value);

      this.processState(state.value, state.context);
    });

    this.actor.start();
  }

  /**
   * Finds out, once the database is connected, how far an earlier setup got.
   */
  onApplicationBootstrap() {
    this.bootCheck = this.checkForExistingSetup(this.actor);
  }

  /**
   * Reports a finished setup as complete and an unfinished one as an error to
   * try again. An empty database, or one that can't be read, leaves setup idle.
   */
  private async checkForExistingSetup(actor: Actor<any>): Promise<void> {
    try {
      const progress = await this.postgresService.inspectSetup();
      if (progress === "complete") {
        actor.send({ type: "BOOT_FOUND_DATA" });
      } else if (progress === "unfinished") {
        const unfinished: SetupEvent = {
          type: "BOOT_FOUND_UNFINISHED",
          errorMessage: UNFINISHED_SETUP_MESSAGE,
        };
        actor.send(unfinished);
      }
    } catch (error) {
      console.warn("Boot setup check failed, staying idle:", error);
    }
  }

  private broadcastStateUpdate(context: SetupContext, state: any) {
    const formattedState = this.formatStateForClient(context, state);
    if (this.webSocketGateway) {
      this.webSocketGateway.broadcastSetupStatus(formattedState);
    } else {
      console.warn("WebSocketGateway not set, cannot broadcast state update");
    }
  }

  public setWebSocketGateway(gateway: any) {
    this.webSocketGateway = gateway;
  }

  private formatStateForClient(context: SetupContext, state: any) {
    let stateId: string;
    let substate: string | null = null;

    if (typeof state === "string") {
      stateId = state;
    } else if (Array.isArray(state)) {
      stateId = state[0] || "unknown";
      substate = state[1] || null;
    } else if (typeof state === "object" && state !== null) {
      const keys = Object.keys(state);
      if (keys.length > 0) {
        stateId = keys[0];
        substate = state[keys[0]];
      } else {
        stateId = "unknown";
      }
    } else {
      stateId = "unknown";
    }

    return {
      status: stateId,
      stage: substate,
      message:
        context.statusMessage ||
        this.getDefaultStatusMessage(stateId, substate),
      progress: this.calculateProgress(state),
      error: context.errorMessage,
      timestamp: new Date().toISOString(),
    };
  }

  private getDefaultStatusMessage(
    stateId: string,
    substate?: string | null,
  ): string {
    if (substate) {
      switch (substate) {
        case "building_taxonomy_cache":
          return "Building taxonomy caches...";
        case "building_embeddings":
          return "Building entity embeddings...";
        case "building_caches_complete":
          return "Cache building complete";
        default:
          return `Processing ${substate}...`;
      }
    }

    switch (stateId) {
      case "idle":
        return "System is ready for setup";
      case "checking_db":
        return "Checking database connection...";
      case "awaiting_user_credentials":
        return "Waiting for admin user credentials";
      case "creating_admin_user":
        return "Creating admin user...";
      case "seeding_db":
        return "Seeding database with initial data...";
      case "building_caches":
        return "Building system caches...";
      case "setup_complete":
        return "Setup completed successfully";
      case "error":
        return "Setup encountered an error";
      default:
        return "Unknown status";
    }
  }

  private calculateProgress(state: any): number {
    let stateStr: string;
    let substate: string | null = null;

    if (typeof state === "string") {
      stateStr = state;
    } else if (Array.isArray(state)) {
      stateStr = state[0];
      substate = state[1] || null;
    } else if (typeof state === "object" && state !== null) {
      const keys = Object.keys(state);
      if (keys.length > 0) {
        stateStr = keys[0];
        substate = state[keys[0]];
      } else {
        stateStr = "unknown";
      }
    } else {
      stateStr = "unknown";
    }

    switch (stateStr) {
      case "idle":
        return 0;
      case "checking_db":
        return 5;
      case "awaiting_user_credentials":
        return 10;
      case "seeding_db":
        return 20;
      case "building_caches": {
        if (substate) {
          switch (substate) {
            case "building_taxonomy_cache":
              return 40;
            case "building_embeddings":
              return 65;
            case "building_caches_complete":
              return 85;
          }
        }
        return 40;
      }
      case "creating_admin_user":
        return 95;
      case "setup_complete":
        return 100;
      case "error":
        return 0;
      default:
        return 0;
    }
  }

  private async processState(state: any, context: SetupContext) {
    let stateStr: string;
    let substate: string | null = null;

    if (typeof state === "string") {
      stateStr = state;
    } else if (Array.isArray(state)) {
      stateStr = state[0];
      substate = state[1] || null;
    } else if (typeof state === "object" && state !== null) {
      const keys = Object.keys(state);
      if (keys.length > 0) {
        stateStr = keys[0];
        substate = state[keys[0]];
      } else {
        stateStr = "unknown";
      }
    } else {
      stateStr = "unknown";
    }

    console.log(`Processing state: ${stateStr}, substate: ${substate}`);

    try {
      switch (stateStr) {
        case "checking_db":
          await this.checkDatabaseActivity();
          break;
        case "seeding_db":
          await this.seedDatabaseActivity();
          break;
        case "building_caches":
          if (substate) {
            await this.handleCacheBuildingActivity(substate);
          }
          break;
        case "awaiting_user_credentials":
          break;
        case "creating_admin_user":
          await this.createAdminUserActivity(context.userCredentials);
          break;

        default:
      }
    } catch (error) {
      console.error("Error in setup activity:", error);
      this.sendEvent({ type: "ERROR", errorMessage: error.message });
    }
  }

  /**
   * Tells setup whether the database is empty. What an unfinished setup left
   * behind is emptied first.
   */
  private async checkDatabaseActivity() {
    console.log("[Activity] Checking PostgreSQL database...");
    try {
      const progress = await this.postgresService.inspectSetup();
      if (progress === "unfinished") {
        console.log("[Setup] Emptying what the unfinished setup wrote...");
        const errors = await this.emptySystem();
        if (errors.length > 0) {
          throw new Error(
            `couldn't empty the unfinished setup: ${errors.join("; ")}`,
          );
        }
      }
      if (progress === "complete") {
        this.sendEvent({ type: "DB_CHECK_COMPLETE_NOT_EMPTY" });
      } else {
        this.sendEvent({ type: "DB_CHECK_COMPLETE_EMPTY" });
      }
    } catch (error) {
      console.error("Error checking database state:", error);
      this.sendEvent({
        type: "ERROR",
        errorMessage: `Database check failed: ${error.message}`,
      });
    }
  }

  /** Makes the first admin account and marks setup complete. */
  private async createAdminUserActivity(
    userCredentials: AdminCredentials | undefined,
  ) {
    if (!userCredentials) {
      this.sendEvent({
        type: "ERROR",
        errorMessage:
          "No admin details are held (Prism restarted?). Press Try again.",
      });
      return;
    }
    console.log("[Activity] Creating admin user:", userCredentials.username);
    try {
      const user = await this.shutterClient.createFirstAdmin(userCredentials);
      await this.postgresService.markSetupComplete();
      console.log("Created admin user through Shutter:", {
        id: user.id,
        username: user.username,
      });
      this.sendEvent({ type: "USER_CREATION_SUCCESS" });
    } catch (error) {
      console.error("Error creating admin user:", error);
      this.sendEvent({
        type: "ERROR",
        errorMessage: `Failed to create admin user: ${error.message}`,
      });
    }
  }

  /** Answers what is wrong with the admin's credentials, or nothing. */
  private validateCredentials(credentials: AdminCredentials) {
    const { username, password, email } = credentials;

    if (!username || username.trim().length === 0) {
      return { valid: false, message: "Username cannot be blank" };
    }

    if (username.length < 4) {
      return {
        valid: false,
        message: "Username must be at least 4 characters",
      };
    }

    if (!email || email.trim().length === 0) {
      return { valid: false, message: "Email cannot be blank" };
    }

    if (!isEmail(email)) {
      return { valid: false, message: "Email isn't a valid address" };
    }

    if (!password || password.trim().length === 0) {
      return { valid: false, message: "Password cannot be blank" };
    }

    if (password.length < 8) {
      return {
        valid: false,
        message: "Password must be at least 8 characters",
      };
    }

    return { valid: true };
  }

  private async seedDatabaseActivity() {
    console.log("[Activity] Starting DB seed...");
    try {
      await this.postgresService.markSetupStarted();
      const result = await this.batchService.seedDatabase();

      if (!result.success) {
        throw new Error(result.error ?? "the seed run failed");
      }

      if (result.statistics) {
        const { totals } = result.statistics;
        console.log(
          `[Setup] Seeded ${totals.facts.loaded} facts from ${totals.files} files (${totals.rowsRead} rows read, ${totals.refused} refused, ${totals.blankRows} blank rows skipped)`,
        );
      }

      await this.createFoundationEntities();

      this.sendEvent({ type: "SEEDING_COMPLETE" });
    } catch (error) {
      console.error("Error during database seeding:", error);
      this.sendEvent({
        type: "ERROR",
        errorMessage: `Database seeding failed: ${error.message}`,
      });
    }
  }

  /**
   * Makes the kind of personal collections and the group of public ones, and
   * makes the seeded collections public. Safe to run again.
   */
  private async createFoundationEntities() {
    console.log("[Setup] Creating multi-tenancy foundation entities...");
    if (!this.archivistClient.isConnected()) {
      console.log(
        "[Setup] Archivist client not connected; attempting connection...",
      );
      await this.archivistClient.connect();
    }

    console.log("[Setup] Calibrating Archivist UID counters after seeding...");
    const uidResult = await this.archivistClient.calibrateTempUIDCounters();
    console.log(
      `[Setup] UID counters calibrated — fact: ${uidResult?.factUidHighest}, entity: ${uidResult?.entityUidHighest}`,
    );

    const personalTypeUid = await this.ensurePersonalCollectionType();
    if (!personalTypeUid) {
      throw new Error('Failed to ensure "personal collection of facts" type');
    }

    const publicCollUid = await this.ensurePublicFactCollections();
    if (!publicCollUid) {
      throw new Error('Failed to ensure "public fact collections" entity');
    }

    await this.populatePublicCollectionElements(publicCollUid);

    console.log("[Setup] ✅ Foundation entities created successfully");
  }

  /**
   * Answers how setup describes itself to Archivist: an administrator who sees
   * every collection it loaded.
   */
  private async setupScope(): Promise<DeleteScope> {
    const loaded = await this.postgresService.query(
      `SELECT DISTINCT f.collection_uid
       FROM facts f
       WHERE f.collection_uid IS NOT NULL`,
    );
    return {
      visibleCollections: loaded.rows.map(
        (row: { collection_uid: Uid }) => row.collection_uid,
      ),
      writableCollections: [],
      isAdmin: true,
    };
  }

  /**
   * Answers the kind "personal collection of facts", made if it is missing;
   * null when it could not be made.
   */
  private async ensurePersonalCollectionType(): Promise<Uid | null> {
    const existing = await this.postgresService.query(
      `SELECT lh_object_uid FROM facts
       WHERE lh_object_name = 'personal collection of facts'
         AND rel_type_uid = $1
         AND rh_object_uid = $2
       LIMIT 1`,
      [SPECIALIZATION, COLLECTION_OF_FACTS],
    );

    if (existing.rows.length > 0) {
      const uid = existing.rows[0].lh_object_uid;
      console.log(
        `[Setup] "personal collection of facts" already exists (UID: ${uid})`,
      );
      return uidOrNull(uid);
    }

    console.log(
      '[Setup] Creating "personal collection of facts" specialization...',
    );
    const result = await this.archivistClient.createKind(
      COLLECTION_OF_FACTS,
      "collection of ideas",
      "personal collection of facts",
      "A specialization of collection of facts for personal user collections",
      await this.setupScope(),
    );

    const uid = result?.lh_object_uid ?? result?.fact?.lh_object_uid;
    if (uid) {
      console.log(
        `[Setup] ✅ Created "personal collection of facts" (UID: ${uid})`,
      );
      return uidOrNull(uid);
    }

    console.error("[Setup] Failed to create personal collection type:", result);
    return null;
  }

  /**
   * Answers the group "public fact collections", made if it is missing; null
   * when it could not be made.
   */
  private async ensurePublicFactCollections(): Promise<Uid | null> {
    const existing = await this.postgresService.query(
      `SELECT lh_object_uid FROM facts
       WHERE lh_object_name = 'public fact collections'
         AND rel_type_uid = $1
         AND rh_object_uid = $2
       LIMIT 1`,
      [CLASSIFICATION, COLLECTION_OF_INDIVIDUAL_THINGS],
    );

    if (existing.rows.length > 0) {
      const uid = existing.rows[0].lh_object_uid;
      console.log(
        `[Setup] "public fact collections" already exists (UID: ${uid})`,
      );
      return uidOrNull(uid);
    }

    console.log('[Setup] Creating "public fact collections" entity...');
    const result = await this.archivistClient.createIndividual(
      COLLECTION_OF_INDIVIDUAL_THINGS,
      "collection of individual things",
      "public fact collections",
      "The collection-of-collections containing all publicly visible ontology fact collections",
      null,
      await this.setupScope(),
    );

    const uid = result?.lh_object_uid ?? result?.fact?.lh_object_uid;
    if (uid) {
      console.log(`[Setup] ✅ Created "public fact collections" (UID: ${uid})`);
      return uidOrNull(uid);
    }

    console.error(
      "[Setup] Failed to create public fact collections entity:",
      result,
    );
    return null;
  }

  /**
   * Makes every seeded collection public.
   * @throws if one of them can't be made public
   */
  private async populatePublicCollectionElements(publicCollUid: Uid) {
    console.log(
      "[Setup] Populating public collection element-of relationships...",
    );

    const collections = await this.postgresService.query(
      `SELECT DISTINCT f.collection_uid
       FROM facts f
       JOIN facts c
         ON c.lh_object_uid = f.collection_uid
        AND c.rel_type_uid = $1
        AND c.rh_object_uid = $2
       WHERE f.collection_uid IS NOT NULL`,
      [CLASSIFICATION, COLLECTION_OF_FACTS],
    );

    if (collections.rows.length === 0) {
      console.log("[Setup] No collections found to register as public");
      return;
    }

    const existingElements = await this.postgresService.query(
      `SELECT lh_object_uid FROM facts
       WHERE rel_type_uid = $1
         AND rh_object_uid = $2`,
      [ELEMENT_OF, publicCollUid],
    );
    const existingUids = new Set<Uid>(
      existingElements.rows.map((r: { lh_object_uid: Uid }) => r.lh_object_uid),
    );

    const callerScope = await this.setupScope();
    let created = 0;
    let skipped = 0;
    let failed = 0;

    for (const row of collections.rows) {
      const collUid: Uid = row.collection_uid;

      if (existingUids.has(collUid)) {
        skipped++;
        continue;
      }

      try {
        const nameResult = await this.postgresService.query(
          `SELECT lh_object_name FROM facts
           WHERE lh_object_uid = $1 AND rel_type_uid = $2
           LIMIT 1`,
          [collUid, CLASSIFICATION],
        );
        const collName =
          nameResult.rows[0]?.lh_object_name || `collection ${collUid}`;

        await this.archivistClient.createFact({
          lh_object_uid: collUid,
          lh_object_name: collName,
          rel_type_uid: ELEMENT_OF,
          rel_type_name: "is an element of",
          rh_object_uid: publicCollUid,
          rh_object_name: "public fact collections",
          collection_uid: null,
          collection_name: null,
          partial_definition: `${collName} is a publicly visible fact collection`,
          full_definition: `${collName} is a publicly visible fact collection`,
          callerScope,
        });
        created++;
      } catch (error) {
        console.error(
          `[Setup] Failed to register collection ${collUid} as public:`,
          error,
        );
        failed++;
      }
    }

    console.log(
      `[Setup] Public collections: ${created} registered, ${skipped} already registered, ${failed} failed (${collections.rows.length} total)`,
    );

    if (failed > 0) {
      throw new Error(
        `Failed to register ${failed} public collection membership facts`,
      );
    }
  }

  private async handleCacheBuildingActivity(cacheState: string) {
    switch (cacheState) {
      case "building_taxonomy_cache":
        await this.buildTaxonomyCacheActivity();
        break;
      case "building_embeddings":
        await this.buildEmbeddingsActivity();
        break;
      case "building_caches_complete":
        this.sendEvent({ type: "CACHE_BUILD_COMPLETE" });
        break;
    }
  }

  private async buildTaxonomyCacheActivity() {
    console.log("[Activity] Building taxonomy caches...");
    try {
      await this.cacheService.buildTaxonomyCache();
      this.sendEvent({ type: "TAXONOMY_CACHE_COMPLETE" });
    } catch (error) {
      console.error("Error building taxonomy caches:", error);
      this.sendEvent({
        type: "ERROR",
        errorMessage: `Taxonomy cache build failed: ${error.message}`,
      });
    }
  }

  /**
   * Builds the search embeddings and waits for them. Never fails setup: without
   * NOUS or its key, search finds by name only.
   */
  private async buildEmbeddingsActivity() {
    console.log("[Activity] Building entity embeddings...");
    try {
      await this.cacheService.buildEmbeddings();
      this.sendEvent({ type: "EMBEDDINGS_COMPLETE" });
    } catch (error) {
      console.warn(`Entity embeddings skipped: ${error.message}`);
      this.sendEvent({ type: "EMBEDDINGS_SKIPPED", reason: error.message });
    }
  }

  public sendEvent(event: SetupEvent) {
    console.log(
      "Sending event to state machine:",
      event.type === "SUBMIT_CREDENTIALS"
        ? { ...event, data: { ...event.data, password: "[redacted]" } }
        : event,
    );
    this.actor.send(event);
  }

  public async getSetupState() {
    let timer: NodeJS.Timeout;
    await Promise.race([
      this.bootCheck,
      new Promise((resolve) => {
        timer = setTimeout(resolve, BOOT_CHECK_WAIT_MS);
      }),
    ]);
    clearTimeout(timer);
    const snapshot = this.actor.getSnapshot();
    return this.formatStateForClient(snapshot.context, snapshot.value);
  }

  public startSetup() {
    this.sendEvent({ type: "START_SETUP" });
  }

  /**
   * Takes the admin's credentials.
   * @throws if setup isn't asking for them, or if Shutter would refuse them
   */
  public submitCredentials(username: string, email: string, password: string) {
    if (!this.actor.getSnapshot().matches("awaiting_user_credentials")) {
      throw new Error(NOT_AWAITING_CREDENTIALS_MESSAGE);
    }
    const validation = this.validateCredentials({ username, email, password });
    if (!validation.valid) {
      throw new Error(validation.message);
    }
    this.sendEvent({
      type: "SUBMIT_CREDENTIALS",
      data: { username, email, password },
    });
  }

  /**
   * Empties everything a setup writes: facts, things, caches, environments and
   * accounts. Answers what couldn't be emptied.
   */
  private async emptySystem(): Promise<string[]> {
    const errors: string[] = [];

    console.log("Clearing PostgreSQL database...");
    try {
      await this.postgresService.clearDatabase();
      console.log("✅ PostgreSQL database cleared successfully");
    } catch (dbError) {
      console.error("Error clearing PostgreSQL database:", dbError);
      errors.push(`PostgreSQL: ${dbError.message}`);
    }

    console.log("Clearing Redis cache...");
    const redisResult = await this.cacheService.clearCache();
    if (!redisResult.success) {
      errors.push(`Redis: ${redisResult.error}`);
    }

    console.log("Clearing environments...");
    try {
      await this.apertureClient.clearAllEnvironments();
      console.log("✅ Environments cleared successfully");
    } catch (envError) {
      errors.push(`Environments: ${envError.message}`);
    }

    console.log("Clearing PostgreSQL users...");
    try {
      await this.usersService.clearAllUsers();
      console.log("✅ PostgreSQL users cleared successfully");
    } catch (pgError) {
      errors.push(`PostgreSQL users: ${pgError.message}`);
    }

    return errors;
  }

  public async resetSystem(): Promise<{
    success: boolean;
    message: string;
    errors?: string[];
  }> {
    console.log("🚨 Starting system reset...");

    try {
      console.log("Resetting setup state machine...");
      if (this.actor) {
        this.actor.stop();
        this.startActor();
      }

      const errors = await this.emptySystem();

      const success = errors.length === 0;
      const message = success
        ? "✅ System reset completed successfully"
        : `⚠️ System reset completed with ${errors.length} error(s)`;

      console.log(message);
      if (errors.length > 0) {
        console.error("Reset errors:", errors);
      }

      return {
        success,
        message,
        errors: errors.length > 0 ? errors : undefined,
      };
    } catch (error) {
      console.error("❌ System reset failed:", error);
      return {
        success: false,
        message: `System reset failed: ${error.message}`,
        errors: [error.message],
      };
    }
  }
}
