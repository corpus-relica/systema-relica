import type { Client } from "pg";
import { RUN_REDIS_DB, flushRedisDb, sweepClones } from "./template";

/** Runs once after the E2E set (#1048): nothing from the run is kept. */
export default async function globalTeardown(): Promise<void> {
  const lock: Client | undefined = (globalThis as any).__E2E_RUN_LOCK__;
  try {
    await sweepClones();
    await flushRedisDb(RUN_REDIS_DB);
  } finally {
    // Ending the session releases the advisory lock.
    await lock?.end();
  }
}
