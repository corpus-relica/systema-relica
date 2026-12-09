/**
 * The SQL twins (#27) use the TypeScript predicates' own patterns, kept to
 * what JavaScript and Postgres read alike. Whether Postgres answers like
 * TypeScript on the edge table is checked against a real database by
 * `scripts/uid-predicates.check.js`.
 */
import {
  UID_SQL_PATTERNS,
  isDateUidSql,
  isLibraryCollectionSql,
  isTempUidSql,
  uidAfterSql,
  uidOrderSql,
} from "../uid-sql";
import { TEMP_UID, DATE_UID } from "../uid-predicates";

describe("the patterns", () => {
  it.each(Object.entries(UID_SQL_PATTERNS))(
    "%s stays in the subset both read alike",
    (_name, pattern) => {
      const source = pattern.source;
      expect(source.startsWith("^")).toBe(true);
      expect(source.endsWith("$")).toBe(true);
      expect(pattern.flags).toBe("");
      // Class escapes, lookaround, named groups and backreferences differ
      // between JavaScript and Postgres's regular expressions.
      expect(source).not.toMatch(/\\[dDwWsSbB0-9]|\(\?[=!<]|\(\?<|\\k/);
      // A quote would end the SQL literal.
      expect(source).not.toContain("'");
    },
  );

  it("are the predicates' own", () => {
    expect(isTempUidSql("f.uid")).toBe(`(f.uid ~ '${TEMP_UID.source}')`);
    expect(isDateUidSql("$1")).toBe(`($1 ~ '${DATE_UID.source}')`);
  });
});

describe("the fragments", () => {
  it("treat null as a library (global) collection", () => {
    expect(isLibraryCollectionSql("collection_uid")).toMatch(
      /^\(collection_uid IS NULL OR /,
    );
  });

  it("order digit UIDs by length, then by character, # numbers last", () => {
    expect(uidOrderSql("f.fact_uid", { digitsOnly: true })).toBe(
      'length(f.fact_uid), f.fact_uid COLLATE "C"',
    );
    expect(uidOrderSql("lh_object_uid")).toBe(
      `(left(lh_object_uid, 1) = '#'), length(lh_object_uid), lh_object_uid COLLATE "C"`,
    );
    expect(uidOrderSql("u", { descending: true })).toBe(
      `(left(u, 1) = '#') DESC, length(u) DESC, u COLLATE "C" DESC`,
    );
  });

  it("page after a key in the same order", () => {
    expect(uidAfterSql("fact_uid", "$2")).toBe(
      '(length(fact_uid), fact_uid COLLATE "C") > (length($2), $2 COLLATE "C")',
    );
  });

  it.each(["", "uid'; DROP TABLE facts", "uid -- x", "uid /* x */", 'a"b'])(
    "refuse a column like %p",
    (col) => {
      expect(() => isTempUidSql(col)).toThrow();
      expect(() => uidOrderSql(col)).toThrow();
    },
  );
});
