import { Client } from "pg";
import { ensureTemplate, pgServer, sweepClones, withAdmin } from "./template";

/** Advisory lock key: one E2E run at a time shares the run Redis index. */
export const RUN_LOCK_KEY = "1048";

/**
 * Runs once before the E2E set (#1048): makes sure the template is fresh,
 * takes the run lock, and drops clones left by interrupted runs. Each spec
 * file then gets its own clone from `clone-environment.ts`.
 */
export default async function globalSetup(): Promise<void> {
  // Create the admin database if needed before holding a connection to it.
  await withAdmin(async () => undefined);

  const lock = new Client({ ...pgServer(), database: "relica_e2e" });
  await lock.connect();
  const { rows } = await lock.query(
    "SELECT pg_try_advisory_lock($1) AS acquired",
    [RUN_LOCK_KEY],
  );
  if (!rows[0].acquired) {
    await lock.end();
    throw new Error(
      "Another E2E run holds the run lock (it shares Redis index 15). Wait for it to finish.",
    );
  }
  (globalThis as any).__E2E_RUN_LOCK__ = lock;

  const stale = await sweepClones();
  if (stale.length > 0) {
    console.log(
      `[e2e] dropped ${stale.length} clone(s) left by an interrupted run`,
    );
  }

  await ensureTemplate(process.env.E2E_REFRESH_TEMPLATE === "true");
  process.env.E2E_RUN_ID = Date.now().toString(36);
}
