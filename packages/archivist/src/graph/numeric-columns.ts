/**
 * Bigint columns Postgres hands back as strings. Archivist's read paths answer
 * them as numbers (`GraphServicePg.execQuery`), and so do its change
 * announcements (#1377), so a copy of a fact compares UIDs with `===`.
 */
const NUMERIC_COLUMNS = [
  "fact_uid",
  "lh_object_uid",
  "rh_object_uid",
  "rel_type_uid",
  "collection_uid",
  "language_uid",
  "uom_uid",
  "successor_uid",
  "validity_context_uid",
  "lh_context_uid",
  "rh_role_uid",
  "lh_role_uid",
  // Gellish columns 13 and 6 (#1453)
  "creator_uid",
  "author_uid",
  "total",
  "count",
];

export function withNumericColumns(
  row: Record<string, any>,
): Record<string, any> {
  const normalized = { ...row };
  for (const column of NUMERIC_COLUMNS) {
    if (normalized[column] !== null && normalized[column] !== undefined) {
      normalized[column] = Number(normalized[column]);
    }
  }
  return normalized;
}
