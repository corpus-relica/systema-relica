import {
  Injectable,
  OnApplicationBootstrap,
  OnModuleInit,
  Inject,
  forwardRef,
} from "@nestjs/common";
import { createSetupActor, SetupEvent, SetupContext } from "./setup.machine";
import { PostgresService } from "../database/postgres.service";
import { BatchService } from "../batch/batch.service";
import { CacheService } from "../cache/cache.service";
import { UsersService } from "../database/users/users.service";
import {
  ApertureSocketClient,
  ArchivistSocketClient,
} from "@relica/websocket-clients";
import type { DeleteScope } from "@relica/websocket-contracts";
import { Actor } from "xstate";

/**
 * System setup writes the global system entities (the personal-collection
 * kind, "public fact collections" and the public-membership facts). It
 * describes itself to Archivist as an admin that sees no collection, so the
 * create rule (#1102) lets it write global facts and nothing else.
 */
const SYSTEM_SETUP_SCOPE: DeleteScope = {
  visibleCollections: [],
  writableCollections: [],
  isAdmin: true,
};

/** How long a status request waits for the boot check before answering. */
const BOOT_CHECK_WAIT_MS = 5000;

@Injectable()
export class SetupService implements OnModuleInit, OnApplicationBootstrap {
  private actor: Actor<any>;
  private webSocketGateway: any; // Will be injected via setter to avoid circular dependency
  private bootCheck: Promise<void> = Promise.resolve();

  constructor(
    private postgresService: PostgresService,
    @Inject(forwardRef(() => BatchService)) private batchService: BatchService,
    @Inject(forwardRef(() => CacheService)) private cacheService: CacheService,
    private usersService: UsersService,
    private apertureClient: ApertureSocketClient,
    private archivistClient: ArchivistSocketClient,
  ) {}

  onModuleInit() {
    this.actor = createSetupActor();

    // Subscribe to state changes and broadcast updates
    this.actor.subscribe((state) => {
      console.log(
        "Setup state changed:",
        JSON.stringify(state.value),
        state.context,
      );
      this.broadcastStateUpdate(state.context, state.value);

      // Handle activities based on current state
      this.processState(state.value, state.context);
    });

    this.actor.start();
  }

  /**
   * Runs after every module's onModuleInit, so PostgresService has
   * connected: from onModuleInit the check ran first, read "not connected"
   * as an empty database and left the machine idle.
   */
  onApplicationBootstrap() {
    this.bootCheck = this.checkForExistingSetup(this.actor);
  }

  /**
   * The setup machine lives in memory and starts idle, so after a restart
   * it would report setup as not done until someone started it again
   * (#1367). A database that already holds data means setup is done.
   * An empty database, or a check that fails (isDatabaseEmpty throws, #1374),
   * leaves the machine idle, as before; the wizard's own check reports it.
   *
   * The event goes to the actor the check started with: a reset during the
   * check replaces the actor, and the new one must stay idle.
   */
  private async checkForExistingSetup(actor: Actor<any>): Promise<void> {
    try {
      const isEmpty = await this.postgresService.isDatabaseEmpty();
      if (!isEmpty) {
        actor.send({ type: "BOOT_FOUND_DATA" });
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

    // Handle different state formats from XState
    if (typeof state === "string") {
      stateId = state;
    } else if (Array.isArray(state)) {
      stateId = state[0] || "unknown";
      substate = state[1] || null;
    } else if (typeof state === "object" && state !== null) {
      // Handle compound state objects like { building_caches: 'building_taxonomy_cache' }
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

    // Use canonical contract format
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

    // Extract state info based on format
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
      case "creating_admin_user":
        return 20;
      case "seeding_db":
        return 30;
      case "building_caches": {
        if (substate) {
          switch (substate) {
            case "building_taxonomy_cache":
              return 40;
            case "building_embeddings":
              return 65;
            case "building_caches_complete":
              return 90;
          }
        }
        return 40;
      }
      case "setup_complete":
        return 100;
      case "error":
        return -1;
      default:
        return 0;
    }
  }

  private async processState(state: any, context: SetupContext) {
    let stateStr: string;
    let substate: string | null = null;

    // Extract state info based on format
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
          // This state is handled by the client submitting credentials
          break;
        case "creating_admin_user":
          // This state is handled by the client submitting user creation data
          console.log("Awaiting user credentials submission...");
          console.log(context);
          console.log(
            "_________________________________________________________",
          );

          // Create admin user if credentials are available
          if (context.userCredentials) {
            this.createAdminUserActivity(context.userCredentials);
          }
          break;

        default:
      }
    } catch (error) {
      console.error("Error in setup activity:", error);
      this.sendEvent({ type: "ERROR", errorMessage: error.message });
    }
  }

  private async checkDatabaseActivity() {
    console.log("[Activity] Checking PostgreSQL database...");
    try {
      // Check PostgreSQL as primary database
      const isEmpty = await this.postgresService.isDatabaseEmpty();
      if (isEmpty) {
        this.sendEvent({ type: "DB_CHECK_COMPLETE_EMPTY" });
      } else {
        this.sendEvent({ type: "DB_CHECK_COMPLETE_NOT_EMPTY" });
      }
    } catch (error) {
      console.error("Error checking database state:", error);
      this.sendEvent({
        type: "ERROR",
        errorMessage: `Database check failed: ${error.message}`,
      });
    }
  }

  private async createAdminUserActivity(userCredentials: {
    username: string;
    email: string;
    password: string;
  }) {
    console.log("[Activity] Creating admin user:", userCredentials.username);
    try {
      // Validate credentials
      const validation = this.validateCredentials(userCredentials);
      if (!validation.valid) {
        this.sendEvent({
          type: "USER_CREATION_ERROR",
          errorMessage: validation.message,
        });
        return;
      }

      // Check for existing users
      const existingUserByEmail = await this.usersService.findByEmail(
        userCredentials.email,
      );
      if (existingUserByEmail) {
        this.sendEvent({
          type: "USER_CREATION_ERROR",
          errorMessage:
            "A user with this email address already exists. Please use a different email.",
        });
        return;
      }

      const existingUserByUsername = await this.usersService.findOne(
        userCredentials.username,
      );
      if (existingUserByUsername) {
        this.sendEvent({
          type: "USER_CREATION_ERROR",
          errorMessage:
            "This username is already taken. Please choose a different username.",
        });
        return;
      }

      // Create the admin user
      const user = await this.usersService.create({
        email: userCredentials.email,
        username: userCredentials.username,
        password: userCredentials.password,
        first_name: "Admin",
        last_name: "User",
        is_admin: true,
      });

      // Create user settings entry for the admin user with required active environment
      const activeEnvironmentId = await this.ensureActiveEnvironmentForUser(
        user.id,
      );
      await this.usersService.createUserSettings(user.id, activeEnvironmentId);

      console.log("Created admin user in PostgreSQL:", {
        id: user.id,
        username: user.username,
        email: user.email,
      });
      console.log(
        `Created user settings entry for admin user with active environment ${activeEnvironmentId}`,
      );
      this.sendEvent({ type: "USER_CREATION_SUCCESS" });
    } catch (error) {
      console.error("Error creating admin user:", error);

      // Handle database constraint errors
      if (
        error.message?.includes("duplicate key") ||
        error.message?.includes("unique constraint")
      ) {
        let errorMessage = "User creation failed due to duplicate information.";
        if (error.message.includes("email")) {
          errorMessage = "A user with this email address already exists.";
        } else if (error.message.includes("username")) {
          errorMessage = "This username is already taken.";
        }
        this.sendEvent({ type: "USER_CREATION_ERROR", errorMessage });
      } else {
        // For other errors, use the generic ERROR event that goes to error state
        this.sendEvent({
          type: "ERROR",
          errorMessage: `Failed to create admin user: ${error.message}`,
        });
      }
    }
  }

  private validateCredentials(credentials: {
    username: string;
    email: string;
    password: string;
  }) {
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
      const result = await this.batchService.seedDatabase();

      if (result.success) {
        // Log seeding statistics if available
        if (result.statistics) {
          const stats = result.statistics;
          console.log("[Setup] Database seeding statistics:");
          console.log(
            `  Files processed: ${stats.processedFiles}/${stats.totalFiles}`,
          );
          console.log(
            `  Entities: ${stats.entities.loaded} loaded, ${stats.entities.skipped} skipped`,
          );
          console.log(
            `  Facts: ${stats.facts.loaded} loaded, ${stats.facts.skipped} skipped`,
          );

          // Check if we had significant data skipping
          const totalSkipped = stats.entities.skipped + stats.facts.skipped;
          const totalLoaded = stats.entities.loaded + stats.facts.loaded;

          if (totalSkipped > 0 && totalLoaded > 0) {
            console.log(
              `[Setup] ⚠️  Warning: Database seeding completed with ${totalSkipped} items skipped due to data quality issues`,
            );
          }
        }

        // Create multi-tenancy foundation entities after seeding
        await this.createFoundationEntities();

        this.sendEvent({ type: "SEEDING_COMPLETE" });
      } else {
        console.error("[Setup] Database seeding failed:", result.error);

        // Check if this was a partial failure (some data loaded)
        if (
          result.statistics?.entities?.loaded > 0 ||
          result.statistics?.facts?.loaded > 0
        ) {
          console.log(
            "[Setup] Some data was loaded despite errors. Running foundation provisioning before continuing...",
          );
          await this.createFoundationEntities();
          this.sendEvent({ type: "SEEDING_COMPLETE" });
        } else {
          throw new Error(
            "No data was loaded during seed; cannot continue setup safely",
          );
        }
      }
    } catch (error) {
      console.error("Error during database seeding:", error);
      this.sendEvent({
        type: "ERROR",
        errorMessage: `Database seeding failed: ${error.message}`,
      });
    }
  }

  /**
   * Creates the multi-tenancy foundation entities after initial seeding:
   * 1. "personal collection of facts" — specialization of "collection of facts" (970178)
   * 2. "public fact collections" — collection-of-collections classified as "collection of individual things" (1330)
   * 3. Element-of (1227) facts linking each seeded collection to "public fact collections"
   * 4. Migrates collection_uid = 0 to NULL
   *
   * All operations are idempotent — safe to re-run.
   */
  private async createFoundationEntities() {
    console.log("[Setup] Creating multi-tenancy foundation entities...");
    // Ensure Archivist client is ready before provisioning.
    if (!this.archivistClient.isConnected()) {
      console.log(
        "[Setup] Archivist client not connected; attempting connection...",
      );
      await this.archivistClient.connect();
    }

    // Step 0: Recalibrate Archivist's in-memory UID counters after seeding
    // (Seeding writes directly to PostgreSQL, bypassing Archivist's UIDService)
    console.log("[Setup] Calibrating Archivist UID counters after seeding...");
    const uidResult = await this.archivistClient.calibrateTempUIDCounters();
    console.log(
      `[Setup] UID counters calibrated — fact: ${uidResult?.factUidHighest}, entity: ${uidResult?.entityUidHighest}`,
    );

    // Step 1: Migrate collection_uid = 0 to NULL
    await this.migrateCollectionUidZeroToNull();

    // Step 2: Create "personal collection of facts" specialization (if not exists)
    const personalTypeUid = await this.ensurePersonalCollectionType();
    if (!personalTypeUid) {
      throw new Error('Failed to ensure "personal collection of facts" type');
    }

    // Step 3: Create "public fact collections" entity (if not exists)
    const publicCollUid = await this.ensurePublicFactCollections();
    if (!publicCollUid) {
      throw new Error('Failed to ensure "public fact collections" entity');
    }

    // Step 4: Populate element-of relationships for seeded collections
    await this.populatePublicCollectionElements(publicCollUid);

    // Step 5: Provision personal collections for any existing users (e.g., admin created before seeding)
    await this.provisionExistingUsersCollections();

    console.log("[Setup] ✅ Foundation entities created successfully");
  }

  private async migrateCollectionUidZeroToNull() {
    console.log("[Setup] Migrating collection_uid = 0 to NULL...");
    const result = await this.postgresService.query(
      `UPDATE facts SET collection_uid = NULL, collection_name = NULL WHERE collection_uid = 0`,
    );
    const count = result.rowCount || 0;
    if (count > 0) {
      console.log(
        `[Setup] Migrated ${count} facts from collection_uid=0 to NULL`,
      );
    } else {
      console.log(
        "[Setup] No facts with collection_uid=0 found (already clean)",
      );
    }
  }

  private async ensurePersonalCollectionType(): Promise<number | null> {
    // Check if it already exists
    const existing = await this.postgresService.query(
      `SELECT lh_object_uid FROM facts
       WHERE lh_object_name = 'personal collection of facts'
         AND rel_type_uid = 1146
         AND rh_object_uid = 970178
       LIMIT 1`,
    );

    if (existing.rows.length > 0) {
      const uid = existing.rows[0].lh_object_uid;
      console.log(
        `[Setup] "personal collection of facts" already exists (UID: ${uid})`,
      );
      return typeof uid === "string" ? parseInt(uid, 10) : uid;
    }

    // Create via Archivist
    console.log(
      '[Setup] Creating "personal collection of facts" specialization...',
    );
    const result = await this.archivistClient.createKind(
      970178,
      "collection of facts",
      "personal collection of facts",
      "A specialization of collection of facts for personal user collections",
      SYSTEM_SETUP_SCOPE,
    );

    const uid = result?.lh_object_uid ?? result?.fact?.lh_object_uid;
    if (uid) {
      console.log(
        `[Setup] ✅ Created "personal collection of facts" (UID: ${uid})`,
      );
      return typeof uid === "string" ? parseInt(uid, 10) : uid;
    }

    console.error("[Setup] Failed to create personal collection type:", result);
    return null;
  }

  private async ensurePublicFactCollections(): Promise<number | null> {
    // Check if it already exists
    const existing = await this.postgresService.query(
      `SELECT lh_object_uid FROM facts
       WHERE lh_object_name = 'public fact collections'
         AND rel_type_uid = 1225
         AND rh_object_uid = 1330
       LIMIT 1`,
    );

    if (existing.rows.length > 0) {
      const uid = existing.rows[0].lh_object_uid;
      console.log(
        `[Setup] "public fact collections" already exists (UID: ${uid})`,
      );
      return typeof uid === "string" ? parseInt(uid, 10) : uid;
    }

    // Create via Archivist
    console.log('[Setup] Creating "public fact collections" entity...');
    const result = await this.archivistClient.createIndividual(
      1330,
      "collection of individual things",
      "public fact collections",
      "The collection-of-collections containing all publicly visible ontology fact collections",
      null,
      SYSTEM_SETUP_SCOPE,
    );

    const uid = result?.lh_object_uid ?? result?.fact?.lh_object_uid;
    if (uid) {
      console.log(`[Setup] ✅ Created "public fact collections" (UID: ${uid})`);
      return typeof uid === "string" ? parseInt(uid, 10) : uid;
    }

    console.error(
      "[Setup] Failed to create public fact collections entity:",
      result,
    );
    return null;
  }

  private async populatePublicCollectionElements(publicCollUid: number) {
    console.log(
      "[Setup] Populating public collection element-of relationships...",
    );

    // Get all distinct collection_uid values for ontology/system fact collections.
    // Restrict to collections classified directly as "collection of facts" (970178)
    // to avoid accidentally marking personal collections as public on re-runs.
    const collections = await this.postgresService.query(
      `SELECT DISTINCT f.collection_uid
       FROM facts f
       JOIN facts c
         ON c.lh_object_uid = f.collection_uid
        AND c.rel_type_uid = 1225
        AND c.rh_object_uid = 970178
       WHERE f.collection_uid IS NOT NULL`,
    );

    if (collections.rows.length === 0) {
      console.log("[Setup] No collections found to register as public");
      return;
    }

    // Get existing element-of facts to avoid duplicates
    const existingElements = await this.postgresService.query(
      `SELECT lh_object_uid FROM facts
       WHERE rel_type_uid = 1227
         AND rh_object_uid = $1`,
      [publicCollUid],
    );
    const existingUids = new Set(
      existingElements.rows.map((r: any) => {
        const uid = r.lh_object_uid;
        return typeof uid === "string" ? parseInt(uid, 10) : uid;
      }),
    );

    let created = 0;
    let skipped = 0;
    let failed = 0;

    for (const row of collections.rows) {
      const collUid =
        typeof row.collection_uid === "string"
          ? parseInt(row.collection_uid, 10)
          : row.collection_uid;

      if (existingUids.has(collUid)) {
        skipped++;
        continue;
      }

      try {
        // Resolve collection name from its classification fact
        const nameResult = await this.postgresService.query(
          `SELECT lh_object_name FROM facts
           WHERE lh_object_uid = $1 AND rel_type_uid = 1225
           LIMIT 1`,
          [collUid],
        );
        const collName =
          nameResult.rows[0]?.lh_object_name || `collection ${collUid}`;

        // Submit element-of fact: [collection] --(1227: is an element of)--> [public fact collections]
        // Uses unvalidated create path during setup to avoid validation rejections on ontology bootstrap facts.
        await this.archivistClient.createFact({
          lh_object_uid: collUid,
          lh_object_name: collName,
          rel_type_uid: 1227,
          rel_type_name: "is an element of",
          rh_object_uid: publicCollUid,
          rh_object_name: "public fact collections",
          collection_uid: null,
          collection_name: null,
          partial_definition: `${collName} is a publicly visible fact collection`,
          full_definition: `${collName} is a publicly visible fact collection`,
          callerScope: SYSTEM_SETUP_SCOPE,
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

  private async provisionExistingUsersCollections() {
    console.log(
      "[Setup] Provisioning personal collections and active environments for existing users...",
    );

    // Find users missing default_collection_id and/or active_environment_id.
    const usersResult = await this.postgresService.query(
      `SELECT u.id, u.username, us.default_collection_id, us.active_environment_id
       FROM users u
       LEFT JOIN user_settings us ON u.id = us.user_id
       WHERE us.default_collection_id IS NULL
          OR us.active_environment_id IS NULL
          OR us.user_id IS NULL`,
    );

    if (usersResult.rows.length === 0) {
      console.log(
        "[Setup] All users already have personal collections and active environments",
      );
      return;
    }

    const personalTypeResult = await this.postgresService.query(
      `SELECT lh_object_uid FROM facts
       WHERE lh_object_name = 'personal collection of facts'
         AND rel_type_uid = 1146
         AND rh_object_uid = 970178
       LIMIT 1`,
    );
    const personalTypeUid =
      personalTypeResult.rows.length > 0
        ? Number(personalTypeResult.rows[0].lh_object_uid)
        : null;
    if (!personalTypeUid) {
      throw new Error(
        "Cannot provision user collections: personal collection type missing",
      );
    }

    const failedUsers: string[] = [];

    for (const row of usersResult.rows) {
      try {
        const existingCollection = await this.postgresService.query(
          `SELECT lh_object_uid FROM facts
           WHERE lh_object_name = $1
             AND rel_type_uid = 1225
             AND rh_object_uid = $2
           LIMIT 1`,
          [`${row.username}'s Facts`, personalTypeUid],
        );

        let collectionUid: number | null =
          existingCollection.rows.length > 0
            ? Number(existingCollection.rows[0].lh_object_uid)
            : null;

        if (!collectionUid) {
          const collResult =
            await this.archivistClient.createPersonalCollection({
              name: `${row.username}'s Facts`,
              description: `Personal fact collection for ${row.username}`,
            });
          collectionUid = collResult?.uid ? Number(collResult.uid) : null;
        }

        if (!collectionUid) {
          throw new Error("No collection UID returned");
        }

        const activeEnvironmentId =
          row.active_environment_id ||
          (await this.ensureActiveEnvironmentForUser(Number(row.id)));

        // Upsert user settings with required collection + active environment scope.
        await this.postgresService.query(
          `INSERT INTO user_settings (user_id, default_collection_id, active_environment_id)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id)
           DO UPDATE SET
             default_collection_id = EXCLUDED.default_collection_id,
             active_environment_id = EXCLUDED.active_environment_id,
             updated_at = NOW()`,
          [row.id, collectionUid, activeEnvironmentId],
        );

        console.log(
          `[Setup] ✅ Provisioned scope for ${row.username} (collection UID: ${collectionUid}, environment ID: ${activeEnvironmentId})`,
        );
      } catch (error) {
        console.error(
          `[Setup] Failed to provision scope for user ${row.username}:`,
          error,
        );
        failedUsers.push(row.username);
      }
    }

    if (failedUsers.length > 0) {
      throw new Error(
        `Failed to provision user scope defaults for users: ${failedUsers.join(", ")}`,
      );
    }
  }

  private async ensureActiveEnvironmentForUser(
    userId: number,
  ): Promise<string> {
    if (!this.apertureClient.isConnected()) {
      console.log(
        "[Setup] Aperture client not connected; attempting connection...",
      );
      await this.apertureClient.connect();
    }

    const environment = await this.apertureClient.getEnvironment(
      userId.toString(),
    );
    const activeEnvironmentId = environment?.id;
    if (!activeEnvironmentId) {
      throw new Error(
        `Aperture did not return a default environment for user ${userId}`,
      );
    }

    return activeEnvironmentId;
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
   * Entity embeddings (#963): runs Archivist's backfill and waits for it,
   * but never fails setup. Without NOUS or its key, search stays
   * trigram-only until `embeddings:backfill` is run.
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
    console.log("Sending event to state machine:", event);
    this.actor.send(event);
  }

  public async getSetupState() {
    // Right after a restart, answer from the boot check, not the idle start.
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

  public submitCredentials(username: string, email: string, password: string) {
    this.sendEvent({
      type: "SUBMIT_CREDENTIALS",
      data: { username, email, password },
    });
  }

  public async resetSystem(): Promise<{
    success: boolean;
    message?: string;
    errors?: string[];
  }> {
    console.log("🚨 Starting system reset...");
    const errors: string[] = [];

    try {
      // Step 1: Reset the state machine to idle
      console.log("Resetting setup state machine...");
      if (this.actor) {
        this.actor.stop();
        this.actor = createSetupActor();
        this.actor.subscribe((state) => {
          console.log("Setup state changed:", state.value, state.context);
          this.broadcastStateUpdate(state.context, state.value);
          this.processState(state.value, state.context);
        });
        this.actor.start();
      }

      // Step 2: Clear PostgreSQL database
      console.log("Clearing PostgreSQL database...");
      try {
        await this.postgresService.clearDatabase();
        console.log("✅ PostgreSQL database cleared successfully");
      } catch (dbError) {
        console.error("Error clearing PostgreSQL database:", dbError);
        errors.push(`PostgreSQL: ${dbError.message}`);
      }

      // Step 3: Clear Redis cache
      console.log("Clearing Redis cache...");
      const redisResult = await this.cacheService.clearCache();
      if (!redisResult.success) {
        errors.push(`Redis: ${redisResult.error}`);
      }

      // Step 4: Clear environments (to avoid foreign key constraints)
      console.log("Clearing environments...");
      try {
        await this.apertureClient.clearAllEnvironments();
        console.log("✅ Environments cleared successfully");
      } catch (envError) {
        errors.push(`Environments: ${envError.message}`);
      }

      // Step 5: Clear PostgreSQL users managed by Prism
      console.log("Clearing PostgreSQL users...");
      try {
        await this.usersService.clearAllUsers();
        console.log("✅ PostgreSQL users cleared successfully");
      } catch (pgError) {
        errors.push(`PostgreSQL users: ${pgError.message}`);
      }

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
