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
  | { type: "BOOT_FOUND_UNFINISHED"; errorMessage: string }
  | { type: "DB_CHECK_COMPLETE_EMPTY" }
  | { type: "DB_CHECK_COMPLETE_NOT_EMPTY" }
  | {
      type: "SUBMIT_CREDENTIALS";
      data: { username: string; email: string; password: string };
    }
  | { type: "USER_CREATION_SUCCESS" }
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
        // A setup that started and never finished (#1382): reported, and
        // finished only when someone presses Try again (START_SETUP).
        BOOT_FOUND_UNFINISHED: {
          target: "error",
          actions: assign({
            errorMessage: ({ event }) => event.errorMessage,
          }),
        },
      },
    },

    // Prism empties what an unfinished setup wrote before it answers empty
    // (#1382). Credentials still held from an earlier try are used again;
    // after a restart there are none, so the wizard asks for them.
    checking_db: {
      entry: assign({
        statusMessage: "Checking database state...",
      }),
      on: {
        DB_CHECK_COMPLETE_EMPTY: [
          {
            guard: ({ context }) => context.userCredentials != null,
            target: "seeding_db",
            actions: assign({
              dbCheckResult: "empty",
            }),
          },
          {
            target: "awaiting_user_credentials",
            actions: assign({
              dbCheckResult: "empty",
            }),
          },
        ],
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

    // The credentials are asked for first but the admin is made last
    // (#1382): an account needs the library's kinds, so Prism holds them
    // (in memory only) until the caches are built.
    awaiting_user_credentials: {
      entry: assign({
        statusMessage: "Awaiting admin user credentials...",
        errorMessage: undefined, // Clear any previous error message
      }),
      on: {
        SUBMIT_CREDENTIALS: {
          target: "seeding_db",
          actions: assign({
            userCredentials: ({ event }) => event.data,
            errorMessage: undefined, // Clear error when resubmitting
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
              target: "#prism-setup.creating_admin_user",
              actions: assign({
                statusMessage: "...finished building caches.",
              }),
            },
          },
        },
      },
    },

    // Shutter makes the admin like any other account (#1382). The held
    // password is dropped once the admin exists.
    creating_admin_user: {
      entry: assign({
        statusMessage: "Creating admin user...",
        errorMessage: undefined, // Clear any previous error
      }),
      on: {
        USER_CREATION_SUCCESS: {
          target: "setup_complete",
          actions: assign({
            masterUser: ({ context }) => context.userCredentials?.username,
            userCredentials: undefined,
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

    setup_complete: {
      entry: assign({
        statusMessage: "Setup complete.",
      }),
      type: "final",
    },

    // Try again (START_SETUP) checks the database straight away (#1382);
    // it used to go back to idle and need a second START_SETUP.
    error: {
      entry: assign({
        statusMessage: ({ context }) => `Error: ${context.errorMessage}`,
      }),
      on: {
        START_SETUP: {
          target: "checking_db",
          actions: assign({
            errorMessage: undefined,
          }),
        },
      },
    },
  },
});

export function createSetupActor() {
  return createActor(setupMachine);
}
