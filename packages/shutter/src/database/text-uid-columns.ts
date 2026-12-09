import { Client } from "pg";

/**
 * Shutter keeps three graph UIDs in `user_settings`, as text since #29.
 * TypeORM's `synchronize` (Shutter's only schema mechanism) changes a
 * column's type by DROPPING the column and adding it again, empty. Started on
 * a database that still holds them as whole numbers, it would take every
 * user's default collection, person and owned collections with no error.
 * So Shutter looks first, and refuses to start there.
 */
export const UID_COLUMNS = [
  "default_collection_id",
  "person_uid",
  "owned_collection_ids",
] as const;

export interface StoredColumn {
  column: string;
  /** As Postgres writes it: "integer", "text", "integer[]", "text[]" */
  type: string;
}

export interface DatabaseAddress {
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
}

/** Thrown when a UID column isn't text. Never worth retrying. */
export class UidColumnsNotTextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UidColumnsNotTextError";
  }
}

/** The UID columns among `stored` that aren't text (or a list of text). */
export function uidColumnsNotText(stored: StoredColumn[]): StoredColumn[] {
  const names: readonly string[] = UID_COLUMNS;
  return stored.filter(
    ({ column, type }) =>
      names.includes(column) && type !== "text" && type !== "text[]",
  );
}

export function uidColumnsNotTextMessage(
  database: string,
  wrong: StoredColumn[],
): string {
  const listed = wrong.map(({ column, type }) => `${column} ${type}`);
  return (
    `Shutter won't start on database "${database}": user_settings holds ` +
    `UIDs that aren't text (${listed.join(", ")}). This version stores UIDs ` +
    `as text (#29), and starting here would drop those columns and add ` +
    `them again empty, so every user would lose their default collection, ` +
    `person and owned collections. Nothing was changed. Use a database ` +
    `installed from this version's db/init.sql.`
  );
}

/**
 * Throws `UidColumnsNotTextError` when `user_settings` exists and one of its
 * UID columns isn't text. A database with no `user_settings` yet passes:
 * `synchronize` then makes the table, with text columns. A database that
 * can't be reached throws the connection's own error.
 */
export async function assertUidColumnsAreText(
  address: DatabaseAddress,
): Promise<void> {
  const client = new Client({
    host: address.host,
    port: address.port,
    user: address.username,
    password: address.password,
    database: address.database,
  });
  await client.connect();
  let stored: StoredColumn[];
  try {
    const { rows } = await client.query(
      `SELECT a.attname AS column, format_type(a.atttypid, a.atttypmod) AS type
         FROM pg_attribute a
        WHERE a.attrelid = to_regclass('public.user_settings')
          AND a.attnum > 0
          AND NOT a.attisdropped`,
    );
    stored = rows;
  } finally {
    await client.end();
  }
  const wrong = uidColumnsNotText(stored);
  if (wrong.length > 0) {
    throw new UidColumnsNotTextError(
      uidColumnsNotTextMessage(address.database, wrong),
    );
  }
}
