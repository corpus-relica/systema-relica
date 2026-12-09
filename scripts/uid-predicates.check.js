#!/usr/bin/env node
'use strict';

// Prints a SQL query that runs every UID predicate's SQL twin (#27,
// packages/types/src/uid-sql.ts) over the edge table the TypeScript
// predicates are tested on (uid-edge-cases.ts), and returns a row only
// where Postgres and TypeScript disagree. It also checks that ORDER BY
// uidOrderSql gives compareUids' order. It reads no table, so it works on
// any database, whatever its columns' types:
//
//   yarn workspace @relica/types build
//   node scripts/uid-predicates.check.js \
//     | docker exec -i postgres psql -U postgres -d postgres -At
//
// No output means they agree.

const path = require('path');

const dist = path.resolve(__dirname, '..', 'packages', 'types', 'dist', 'cjs');
const sql = require(path.join(dist, 'uid-sql.js'));
const { compareUids, isUid } = require(path.join(dist, 'index.js'));
const { UID_EDGE_CASES } = require(path.join(dist, 'uid-edge-cases.js'));

const literal = (value) =>
  value === null ? 'NULL::text' : `'${String(value).replace(/'/g, "''")}'`;
const bool = (value) => (value ? 'true' : 'false');

// Each twin, and the edge table's column with what TypeScript answers.
const twins = [
  ['isTempUidSql', 'temp'],
  ['isStoredUidSql', 'stored'],
  ['isNumberUidSql', 'number'],
  ['isDateUidSql', 'date'],
  ['isLibraryCollectionSql', 'library'],
  ['isMintedEntityUidSql', 'mintedEntity'],
  ['isMintedFactUidSql', 'mintedFact'],
];

// The table, plus null: a global collection, and nothing else.
const rows = [
  ...UID_EDGE_CASES,
  {
    uid: null,
    temp: false,
    stored: false,
    number: false,
    date: false,
    library: true,
    mintedEntity: false,
    mintedFact: false,
  },
];

const columns = ['uid', ...twins.map(([, key]) => `"${key}"`)];
const values = rows
  .map(
    (row) =>
      `(${[literal(row.uid), ...twins.map(([, key]) => bool(row[key]))].join(', ')})`,
  )
  .join(',\n    ');

const checks = twins.map(
  ([twin, key]) =>
    `SELECT '${twin}' AS twin, uid, "${key}" AS typescript, coalesce(${sql[twin]('uid')}, false) AS postgres
  FROM cases WHERE coalesce(${sql[twin]('uid')}, false) IS DISTINCT FROM "${key}"`,
);

// The order: every UID in the table, sorted by Postgres and by TypeScript.
const uids = UID_EDGE_CASES.map((row) => row.uid).filter((uid) => isUid(uid));
const expected = [...uids].sort(compareUids).join(',');
const order = `SELECT 'uidOrderSql' AS twin, string_agg(uid, ',' ORDER BY ${sql.uidOrderSql('uid')}) AS uid,
    ${literal(expected)} AS typescript, NULL::boolean AS postgres
  FROM (VALUES ${uids.map((uid) => `(${literal(uid)})`).join(', ')}) AS u(uid)
  HAVING string_agg(uid, ',' ORDER BY ${sql.uidOrderSql('uid')}) IS DISTINCT FROM ${literal(expected)}`;

process.stdout.write(
  `WITH cases(${columns.join(', ')}) AS (\n  VALUES\n    ${values}\n)\n` +
    checks.map((check) => `SELECT twin, uid, typescript::text, postgres::text FROM (${check}) c`).join('\nUNION ALL\n') +
    `\nUNION ALL\nSELECT twin, uid, typescript, postgres::text FROM (${order}) o;\n`,
);
