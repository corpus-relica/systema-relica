/**
 * Runs in each E2E spec file's module registry before the spec (#1048).
 *
 * The clone is dropped WITH (FORCE) after the file, and Postgres terminates
 * any connection still open on it. Pools the spec (or GraphServicePg) left
 * open then emit 'error' from an idle client, and an 'error' event with no
 * listener crashes the runner. Every pool created in the file gets a
 * listener that ignores exactly that termination and reports anything else.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pg = require("pg");

const ADMIN_SHUTDOWN = "57P01";
const BasePool = pg.Pool;

class E2EPool extends BasePool {
  constructor(...args: unknown[]) {
    super(...args);
    this.on("error", (error: { code?: string }) => {
      if (error?.code !== ADMIN_SHUTDOWN) {
        console.error("[e2e] idle Postgres client error", error);
      }
    });
  }
}

pg.Pool = E2EPool;
