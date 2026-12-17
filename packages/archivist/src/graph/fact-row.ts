import type { Fact } from "@relica/types";

/**
 * A row of `facts` as `SELECT *` or `RETURNING *` answers it: the Fact
 * columns, and every other column the table holds, by name. UID columns are
 * text, as Postgres holds them.
 */
export type StoredFactRow = Fact & Record<string, unknown>;
