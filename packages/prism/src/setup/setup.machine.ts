import { createActor, createMachine, assign } from "xstate";

export interface SetupContext {
  masterUser?: string;
  errorMessage?: string;
  statusMessage: string;
  dbCheckResult?: "empty" | "not-empty" | "error";
  userCredentials?: {
    username: string;
    email: string;
    password: string;
  };
  seedFiles: string[];
  processedCsvFiles: string[];
  cacheResults: {
    taxonomy?: "success" | "failed";
    /** Entity embeddings (#963): never fail setup; "skipped" when NOUS can't embed. */
    embeddings?: "success" | "skipped";
  };
}

export type SetupEvent =
  | { type: "START_SETUP" }
  | { type: "BOOT_FOUND_DATA" }
  | { type: "DB_CHECK_COMPLETE_EMPTY" }
  | { type: "DB_CHECK_COMPLETE_NOT_EMPTY" }
  | {
      type: "SUBMIT_CREDENTIALS";
      data: { username: string; email: string; password: string };
    }
  | { type: "USER_CREATION_SUCCESS" }
  | { type: "USER_CREATION_ERROR"; errorMessage: string }
  | { type: "SEEDING_COMPLETE" }
  | { type: "SEEDING_SKIPPED" }
  | { type: "TAXONOMY_CACHE_COMPLETE" }
  | { type: "EMBEDDINGS_COMPLETE" }
  | { type: "EMBEDDINGS_SKIPPED"; reason?: string }
  | { type: "CACHE_BUILD_COMPLETE" }
  | { type: "ERROR"; errorMessage?: string };

export const setupMachine = createMachine({
  id: "prism-setup",
  initial: "idle",
  context: {
    masterUser: undefined,
    errorMessage: undefined,
    statusMessage: "Idle",
    dbCheckResult: undefined,
    userCredentials: undefined,
    seedFiles: [],
    processedCsvFiles: [],
    cacheResults: {},
  } as SetupContext,
  states: {
    idle: {
      entry: assign({
        statusMessage: "Idle",
      }),
      on: {
        START_SETUP: {
          target: "checking_db",
        },
        // Sent by Prism's own check on boot (#1367): the machine lives in
        // memory, so without it every restart reported setup as not done.
        BOOT_FOUND_DATA: {
          target: "setup_complete",
          actions: assign({
            dbCheckResult: "not-empty",
            statusMessage: "Database already contains data.",
          }),
        },
      },
    },

    checking_db: {
      entry: assign({
        statusMessage: "Checking database state...",
      }),
      on: {
        DB_CHECK_COMPLETE_EMPTY: {
          target: "awaiting_user_credentials",
          actions: assign({
            dbCheckResult: "empty",
          }),
        },
        DB_CHECK_COMPLETE_NOT_EMPTY: {
          target: "setup_complete",
          actions: assign({
            dbCheckResult: "not-empty",
            statusMessage: "Database already contains data.",
          }),
        },
        ERROR: {
          target: "error",
          actions: assign({
            dbCheckResult: "error",
            errorMessage: ({ event }) =>
              event.errorMessage || "Database check failed",
          }),
        },
      },
    },

    awaiting_user_credentials: {
      entry: assign({
        statusMessage: "Awaiting admin user credentials...",
        errorMessage: undefined, // Clear any previous error message
      }),
      on: {
        SUBMIT_CREDENTIALS: {
          target: "creating_admin_user",
          actions: assign({
            userCredentials: ({ event }) => event.data,
            errorMessage: undefined, // Clear error when resubmitting
          }),
        },
      },
    },

    creating_admin_user: {
      entry: assign({
        statusMessage: "Creating admin user...",
        errorMessage: undefined, // Clear any previous error
      }),
      on: {
        USER_CREATION_SUCCESS: {
          target: "seeding_db",
          actions: assign({
            masterUser: ({ context }) => context.userCredentials?.username,
          }),
        },
        USER_CREATION_ERROR: {
          target: "awaiting_user_credentials",
          actions: assign({
            statusMessage: ({ event }) => event.errorMessage,
            // Don't set errorMessage here - that's for the error state
          }),
        },
        ERROR: {
          target: "error",
          actions: assign({
            errorMessage: ({ event }) =>
              event.errorMessage || "User creation failed",
          }),
        },
      },
    },

    seeding_db: {
      entry: assign({
        statusMessage: "Starting database seed...",
      }),
      on: {
        SEEDING_COMPLETE: {
          target: "building_caches",
          actions: assign({
            statusMessage: "DB seeding complete.",
          }),
        },
        SEEDING_SKIPPED: {
          target: "building_caches",
          actions: assign({
            statusMessage: "Seeding skipped (no files?)",
          }),
        },
        ERROR: {
          target: "error",
          actions: assign({
            errorMessage: ({ event }) => event.errorMessage || "Seeding failed",
          }),
        },
      },
    },

    building_caches: {
      initial: "building_taxonomy_cache",
      states: {
        building_taxonomy_cache: {
          entry: assign({
            statusMessage: "Building taxonomy caches...",
          }),
          on: {
            TAXONOMY_CACHE_COMPLETE: {
              target: "building_embeddings",
              actions: assign({
                statusMessage: "...finished building taxonomy caches.",
                cacheResults: ({ context }) => ({
                  ...context.cacheResults,
                  taxonomy: "success" as const,
                }),
              }),
            },
            ERROR: {
              target: "#prism-setup.error",
              actions: assign({
                errorMessage: ({ event }) =>
                  event.errorMessage || "Taxonomy cache build failed",
                cacheResults: ({ context }) => ({
                  ...context.cacheResults,
                  taxonomy: "failed" as const,
                }),
              }),
            },
          },
        },

        // Entity embeddings (#963). Setup never fails here: without NOUS or
        // an OpenAI key search stays trigram-only, and the operator reruns
        // `yarn workspace @relica/archivist embeddings:backfill` later.
        building_embeddings: {
          entry: assign({
            statusMessage: "Building entity embeddings...",
          }),
          on: {
            EMBEDDINGS_COMPLETE: {
              target: "building_caches_complete",
              actions: assign({
                statusMessage: "...finished building entity embeddings.",
                cacheResults: ({ context }) => ({
                  ...context.cacheResults,
                  embeddings: "success" as const,
                }),
              }),
            },
            EMBEDDINGS_SKIPPED: {
              target: "building_caches_complete",
              actions: assign({
                statusMessage: ({ event }) =>
                  `...skipped entity embeddings (${event.reason || "NOUS could not embed"}); search stays trigram-only until embeddings:backfill runs.`,
                cacheResults: ({ context }) => ({
                  ...context.cacheResults,
                  embeddings: "skipped" as const,
                }),
              }),
            },
          },
        },

        building_caches_complete: {
          on: {
            CACHE_BUILD_COMPLETE: {
              target: "#prism-setup.setup_complete",
              actions: assign({
                statusMessage: "...finished building caches.",
              }),
            },
          },
        },
      },
    },

    setup_complete: {
      entry: assign({
        statusMessage: "Setup complete.",
      }),
      type: "final",
    },

    error: {
      entry: assign({
        statusMessage: ({ context }) => `Error: ${context.errorMessage}`,
      }),
      on: {
        START_SETUP: {
          target: "idle",
          actions: assign({
            errorMessage: undefined,
            statusMessage: "Idle",
          }),
        },
      },
    },
  },
});

export function createSetupActor() {
  return createActor(setupMachine);
}
