import { uidOrderSql } from "@relica/types";

/**
 * `ORDER BY` terms for UID columns (#30). A UID column is text, so a plain
 * `ORDER BY fact_uid` puts '1000' before '999' with no error; "the lowest
 * fact UID wins" must order by these terms instead.
 */

/** Lowest fact UID first (`descending`: highest first). Fact UIDs are digits only. */
export const byFactUid = (col = "fact_uid", descending = false): string =>
  uidOrderSql(col, { digitsOnly: true, descending });

/** Lowest UID first for a column that may hold `#` numbers (they come last). */
export const byUid = (col: string, descending = false): string =>
  uidOrderSql(col, { descending });
