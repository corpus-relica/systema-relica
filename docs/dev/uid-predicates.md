# UID predicates, their SQL twins, and the UID lint rule

Since #26 a UID is text: digits (`"730000"`) or a Gellish 2020 number (`"#34E-1"`, the
number 3.4). Before that, several rules read meaning off a UID's size: temporary UIDs
were 1 to 99, library collections were below 1,000,000,000, dates were 15,000,000 to
30,000,000, "lowest UID wins" was `ORDER BY uid`. On text such a rule doesn't fail. It
quietly answers wrong:

- `"1000000000" < "730000"` is true, so "library first" flips;
- `Number("#34E-1")` is NaN, and NaN compares false either way round;
- `isNaN("#34E-1")` is true;
- the database's default collation ignores `#` when it sorts.

So every such rule goes through one named predicate in `@relica/types`, or its SQL twin,
and nothing else compares UIDs by size (#27). A lint rule keeps it that way.

## The predicates (`packages/types/src/uid-predicates.ts`)

Each tests the UID's shape first. Each takes text only (`Uid | null | undefined`), so a
caller still holding a number gets a compile error, and a number at run time answers
false.

| predicate | true for | replaces |
|---|---|---|
| `isTempUid(uid)` | `"1"` to `"99"` | `n >= 1 && n <= 99`, `isTempUid(5)` |
| `isStoredUid(uid)` | a UID that isn't temporary | `uid > MAX_TEMP_UID` |
| `tempUid(n)` | the text of counter value `n` (1–99); throws outside | `String(next++)` |
| `isNumberUid(uid)` | a `#` number in its canonical form (`"#34E-1"`; not `"#007"`, `"#-0"` or `"#1E+6"`) | — |
| `isDateUid(uid)` | `15000000` to `29999999`: a day, or a library month or year | `uid >= 15000000 && uid <= 30000000` |
| `isDayUid(uid)`, `dayOfUid(uid)` | a real calendar day; `{year, month, day}` or null | the calendar half of `dateOf`, `dayDate` |
| `dayUidOf(y, m, d)` | the UID of a day, `YYYYMMDD`, or null | `year * 10000 + month * 100 + day` |
| `isLibraryCollection(uid)` | null (a global fact), or a digit UID under ten digits; anything that isn't a digit UID too, which refuses more, never less | `Number(uid) < 1e9` |
| `isMintedEntityUid(uid)` | `1000000000` to `1999999999` (Relica's entity sequence) | `uid >= 1e9 && uid < 2e9` |
| `isMintedFactUid(uid)` | `2000000000` to `2999999999` (Relica's fact sequence) | `uid >= 2e9 && uid < 3e9` |
| `uidClassOf(uid)` | `"temp"`, `"number"`, `"minted-fact"`, `"minted-entity"`, `"other"`, or null (not a UID) | TypeDetector's range ladder |
| `compareUids(a, b)`, `lowestUid(uids)` | "lowest UID first": digit UIDs in numeric order, then `#` numbers | `a.uid - b.uid`, `Math.min(...uids)` |

The "minted" names say which sequence handed a UID out. A library thing such as
`730000` is an entity too.

`"#5"` (the number 5) is not temporary UID 5. It isn't a date or a minted thing either.
`30000000` is not a date: the three old copies of the rule disagreed there, and dev has
no fact at that UID.

The edge cases every predicate is pinned on are in one table,
`packages/types/src/uid-edge-cases.ts`. It is used by both the jest test and the
Postgres check below.

## Numbers (`packages/types/src/number-uids.ts`)

A number's UID is its written value (#28,
[MDR-003](MDR/MDR-003-gellish-number-uids.md)): `#`, a `-` when negative, the digits as
written with the point removed and leading zeros dropped, then `E-n` when it is written
with n decimals. "3.4" is `#34E-1` and "3.40" is `#340E-2`: two things, of different
kinds. Text and UID map one to one, so a number is never looked up by name.

`uidSchema` accepts that form only, so each number has one UID. Gellish 2020 writes seven
powers of ten another way (`#1E+6`); those are read by the helper, but they aren't UIDs.

| function | answers |
|---|---|
| `numberUidOf(text)` | `"3.40"` → `"#340E-2"`, or null. Strict: the text must be its own canonical writing. `"+3"`, `".5"`, `"5."`, `"007"`, `"1,000"`, `"1e6"`, `"-0"` and padded text are refused, never tidied; at most 40 digits and 99 decimals |
| `writtenTextOf(uid)` | `"#340E-2"` → `"3.40"`; reads Gellish's `"#1E+6"` too |
| `numberKindOf(uid)` | the number's kind, from the UID alone (`NUMBER_KINDS`): a positive integer is 920245 natural number, zero or a negative integer 920005 integer number, one to four decimals 928233 to 928236, more 920008 rational number |
| `canonicalNumberUid(written)` | the one UID of a number however Gellish wrote it: `"#1E+6"` → `"#1000000"` |
| `numberPartsOf(written)`, `decimalsOf(written)` | sign, digits and power of ten; the decimals written |
| `compareNumberUids(a, b)` | by value, exactly (no floats); equal values by fewer decimals first. Throws on anything that isn't a number UID |

`compareNumberUids` is not `compareUids`: see "Lowest UID wins" below. There is no SQL
value order yet; nothing needs one.

## The SQL twins (`packages/types/src/uid-sql.ts`)

Each twin takes a column expression or a parameter and returns a boolean fragment built
from the predicate's own regular expression, so TypeScript and SQL can't drift. They live
in `@relica/types` so Prism, which doesn't depend on Archivist, can use them too.
`db/init.sql` gets no functions. They need text columns: `~` and `length()` don't
apply to `bigint`. Since #29 every UID column is `text COLLATE "C"` (see "The columns"
below), so they apply to a fresh install as it is.

```ts
import { isTempUidSql, isLibraryCollectionSql, uidOrderSql, uidAfterSql } from "@relica/types";

`... WHERE ${isLibraryCollectionSql("f.collection_uid")}`
// (f.collection_uid IS NULL OR NOT (<digit UID> AND f.collection_uid ~ '^[1-9][0-9]{9,15}$'))

`... ORDER BY ${uidOrderSql("fact_uid", { digitsOnly: true })} LIMIT 1`
// length(fact_uid), fact_uid COLLATE "C"

`... WHERE ${uidAfterSql("fact_uid", "$1")} ORDER BY ${uidOrderSql("fact_uid", { digitsOnly: true })} LIMIT 500`
```

There are twins for every predicate except the calendar check: `isTempUidSql`,
`isStoredUidSql`, `isNumberUidSql`, `isDateUidSql`, `isLibraryCollectionSql`,
`isMintedEntityUidSql`, `isMintedFactUidSql`, `isDigitUidSql` and `isUidSql`. `isDayUid`
is TypeScript only.

The column argument is code, never user input. A value goes in a parameter, and a column
containing a quote, `;` or a comment marker is refused.

To check that Postgres answers like TypeScript on the edge table, including the order,
run the following. No output means they agree. The query reads no table, so it works
whatever the columns' types.

```bash
yarn workspace @relica/types build
node scripts/uid-predicates.check.js | docker exec -i postgres psql -U postgres -d postgres -At
```

## "Lowest UID wins"

`uidOrderSql(col)` is `(left(col, 1) = '#'), length(col), col COLLATE "C"`. Its
TypeScript twin is `compareUids`. It sorts:

- digit UIDs shorter first, then character by character, which is numeric order since a
  digit UID has no leading zero;
- `#` numbers after every digit UID, so a library or minted thing always wins "lowest".
  `#` numbers are never fact, collection or relation UIDs.

Among themselves, `#` numbers sort in the same length-then-character order. That order is
stable but not numeric: for value order use `compareNumberUids` (TypeScript only). For columns that never hold a `#` number
(fact, collection, relation UIDs), `{ digitsOnly: true }` drops the first term.

**Why this option** (measured in #27 on dev's facts, bigint against text; details in ctx
`27-uid-predicates-and-lint-rule/ordering-measurement/`):

- **Speed.** The three options cost about the same: 0.04–0.14 ms for one thing's lowest
  fact, 3–7 ms for the lowest per individual over all 1225 facts.
- **`::bigint` casts** fail on `#5`, so every entity column would need a shape guard.
- **An ICU numeric collation** puts `#` numbers first. It needs a `CREATE COLLATION` and
  a matching `Intl.Collator`, and costs ~3 ms the first time each connection uses it.
- **`COLLATE "C"`** is required: the default `en_US.utf8` sorts `#5` beside `5`.
- **Paging needs an index.** Paging through a column in this order (`ORDER BY fact_uid
  LIMIT 500` after a key) sorts the whole table without an index: 5–9 ms at 57k facts,
  growing with the table. It is index-only with `(length(fact_uid), fact_uid COLLATE
  "C")`, about 0.3 ms. `db/init.sql` has that index since #29
  (`idx_facts_fact_uid_order`).

## The columns (`db/init.sql`, #29)

Every graph UID column is `text COLLATE "C"`: the 14 on `facts` (and so on
`fact_history`, which is made `LIKE facts`, and the `fact_rows` view), `entities.uid` and
`type_uid`, `entity_embeddings.uid`, `modelling_session.uid`, and Shutter's
`user_settings.default_collection_id`, `person_uid` and `owned_collection_ids`
(`text[]`). The collation is on the column, so a comparison, a join or an `ORDER BY`
between two UID columns needs no `COLLATE` of its own, and two UID columns always compare
the same way. The sequences (`fact_uid_seq`, `entity_uid_seq`) stay `bigint`; a writer
takes `nextval(...)::text`.

- **A UID literal in SQL is quoted**: `rel_type_uid = '1146'`. An unquoted one fails on a
  text column (`operator does not exist: text = integer`), which is the loud case. The
  quiet one is an **expression index**: Postgres uses it only for the same expression, and
  `rel_type_uid = '5523'` and `rel_type_uid = 5523` are not the same. The name-search
  index is built with `'5523'`, as Archivist's `nameTextOf` writes it; on a `bigint`
  database the old index (built with `5523`) is not used by the new query, which then
  scans every fact with no error. So this code runs on a text install only.
- **`MAX(fact_uid)` is the wrong highest**: on text it answers `'999'` over `'1000'`.
  Order by `uidOrderSql` and take the last row.
- **A recursive query's seed needs the column's collation** when it is a literal or a
  parameter: `SELECT '730000' COLLATE "C"`, `SELECT $1::text COLLATE "C"`. Without it
  Postgres refuses the query (`recursive query "x" column 1 has collation "default" in
  non-recursive term but collation "C" overall`). A seed read from a UID column needs
  nothing.
- **A keyset page over a UID column starts from `''`**, which sorts before every UID in
  the column's own order. Over fact UIDs in number order it is `uidAfterSql`.
- **`count(*)` comes back as text** from `pg`, like every `bigint`. A query whose count
  is used as a number casts it (`count(*)::int`); Archivist's rows are not converted
  after the query (#30).
- **The check**: `docs/dev/text-uid-schema.check.sql` lists every whole-number column that
  isn't a known row id, every UID column that isn't text with collation "C", any
  difference between `facts` and `fact_history`, and the two indexes when missing or
  built on another expression. It prints only problems, so 0 rows is a pass:

  ```bash
  docker exec -i postgres psql -U postgres -d postgres < docs/dev/text-uid-schema.check.sql
  ```

  A new whole-number column that isn't a UID (a row id, a count) is added to the check's
  `not_a_uid` list, or the check reports it.
- **No migration turns a database to text.** A text database is installed from
  `db/init.sql` and loaded from the seeds; migrations 001–039 were written for `bigint`
  and are never run on one (`db/migrations/README.md`, "A text install"). Shutter refuses
  to start on a database whose `user_settings` UID columns are still whole numbers.

## At the HTTP edge (Portal, #32)

A UID that arrives over HTTP is checked where it arrives, with `isUid`, and refused with
a 400 that names the field. It is never converted: `"007"`, `"0"`, a JSON number and
padded text are all refused. Portal's helpers live in `packages/portal/src/shared/pipes/`
and `src/shared/uids.ts`:

- `@Param("uid", UidPipe)`, `@Query("x", OptionalUidPipe)` (absent is `undefined`),
  `@Query("uids", UidListPipe)` (a comma list or a repeated param, at least one);
- `readUid(name, value, required?)` and `readUidList(name, value)` for a field of a body;
- `@IsUid()` / `@IsUid({ each: true })` on a DTO field, under the global `ValidationPipe`;
- `uidRefusalMessage(name)`: `x must be a UID: digits ("730000") or # and a number
  ("#34E-1")`, the one wording;
- `uidsOf(values)` keeps the text UIDs of a list (a session's scope, a token's claims) and
  drops the rest, `uidOrNull(value)` the same for one value. They are for values Portal
  holds, never for what a client sent, which is refused instead.

A pipe runs before the handler, so a malformed UID is a real 400 even on routes that catch
their own errors and answer 200 `{success: false}`. A `#` in a path is sent encoded
(`/model/%2334E-1`): Express decodes the param, and nginx's `proxy_pass` with no URI part
passes `%23` through untouched.

## In the UI (Viewfinder and its packages, #33)

Viewfinder, 3d-graph-ui, fact-search-ui and binary-fact-ui hold every UID as text, as
Portal sends it, and send it back as text. The rules that kept them right:

- **Nothing picked is `null`**, never `0` or `""`. A form field, a picker's kind filter, a
  collection choice and a row's empty pick start as `null`; a list with an empty row
  holds `(Uid | null)[]`. `"0"` is no UID, so `uid || x` and `filter(Boolean)` aren't
  enough to tell "picked" from "not".
- **Shape, not size.** A value is a UID when `isUid(value)`; a modelling-session draft
  is `isDraftId(uid)` ("-1"), never `uid > 0`. A check written as
  `typeof uid === "number"` refuses every text UID and compiles; Portal's events
  (`entity:renamed`, `fact:updated`) went unheard that way until #33.
- **The defining relations are constants.** `[SPECIALIZATION, CLASSIFICATION,
  QUALIFICATION].includes(rel)`, never `[1146, 1225, 1726]`, which matches no text UID.
- **A UID in a URL path goes through `pathUid(uid)`** (`viewfinder/src/utils/pathUid.ts`,
  `encodeURIComponent`): a bare `#` starts the fragment and the request leaves with the
  UID cut off. A test (`utils/__tests__/pathUidSites.test.ts`) fails on a path template
  that interpolates anything else. A chat entity link is written encoded,
  `[3.4](entity:%2334E-1)`; Viewfinder accepts it raw too.
- **Stored state from before is dropped, not converted.** react-admin keeps the
  selection in localStorage, so an old session can hand back a number:
  `selectedUids` (`useSelectionState.ts`) keeps only UIDs.
- **A method form sends every param as the text typed.** Archivist refuses a UID sent as
  a JSON number and reads a number from its text, so the form converts nothing.
- **A number is written, not typed in.** The Individual Aspect form's number field says
  how to write a text `numberUidOf` refuses (`howToWriteNumber`): "5" and "5.0" are two
  numbers, and nothing tidies them.
- **Layouts**: see `packages/3d-graph-ui/docs/entity-metadata.md` (`uidSeed`,
  `compareUids`).

## In the seed loader (Prism, #34)

Prism's loader reads a seed file's UID cells before any UID exists, so it has its own
numbering, and its own rule (`classifySeedUidCell`, `packages/prism/src/batch/seed-uid.ts`).
Every UID cell is read by its **shape, as text**, before any arithmetic:

- **empty** stays empty. In the collection column (50) that is no collection, so the
  fact is global: Gellish's column 50 is "optional, default null".
- **a temp**: 1 to `PRISM_MAX_TEMP_UID` - 1 (1000), or any negative number
  (`-(issue×1000+n)`, #939). Only a temp-shaped cell is ever read as a number. Mapped to
  a minted UID per file; the counters run across the corpus.
- **a UID**: other digits, or a `#` number in its one form (MDR-003), passed through as
  written. `#5` is the number five, never temp 5.
- **anything else refuses the whole run**, naming file, row and column: `0` (Gellish gives
  it no meaning, and no collection is an empty cell), `-0`, a leading zero, a `#` number
  not in its one form (the message gives the form, `canonicalNumberUid`), other text.
  Columns 19, 69 and 71 are checked the same way, without mapping.

A row is named by the spreadsheet's own row number (the first data row is row 4, #15). A
row whose fact, left object, relation or right object cell is empty, and a fact UID that
two rows of the run share, refuse the run too (#15), after every file is read, together
with the run's other problems.

Seed temps are **not** `isTempUid` (the 1–99 of the modelling forms): they are cell values
in a spreadsheet, and stay that scheme. `@{N}` tokens in method bodies are looked up by
their text, and a body that names a `#` number keeps it as written.

The library seeds are written by `gellish:import` (#18, [`gellish-import.md`](gellish-import.md))
from Gellish's CSV release, which writes UIDs its own way: it removes the thousands dots
(`862.162`), writes each `#` number in its one form (`canonicalNumberUid`), and refuses a
UID below 1000 (a temp to the loader) or any other text, so its files hold only UIDs the
loader passes through, and no temps.

## The lint rule (`eslint/uid-rules.cjs`)

ESLint's built-in `no-restricted-syntax`, with the selectors in `eslint/uid-selectors.cjs`.
It flags these on a UID:

- `Number()`, `parseInt()`, `parseFloat()`, `isNaN()`, `isFinite()`, `BigInt()`;
- `Number.isInteger()` and the like;
- unary `+` and `-`;
- `<`, `>`, `<=`, `>=`, `-`, `*`, `/`, `%`;
- `===` or `==` with a number literal;
- `Math.min` / `Math.max`;
- `sort()` with no comparator.

Each message starts `UID:` and names what to use instead.

`Uid` is a plain string, so the rule recognises a UID **by its name**:

- `uid`, `uids`, or a name ending in `_uid`, `_UID`, `Uid` or `UID` (`fact_uid`,
  `kindUid`, `collectionUID`, `METHOD_KIND_UID`; not `fluid`);
- the properties `members`, `ends`, `definedOn`, `via`, `found`, `excluded` and `under`,
  which hold UIDs under other names.

A UID under any other name is missed: add the name in `uid-selectors.cjs`. A number with a
UID-like name (a counter called `nextUid`) is flagged: rename it, or excuse the line.
Comparing two UIDs (`uidA < uidB`) compiles, so this rule is the only guard there.

**Excusing a site.** A line that is right as it is says why:

```ts
// eslint-disable-next-line no-restricted-syntax -- uid: n is a counter (a number), checked against the counter's bounds
```

Each package reports unused disable directives, so a stale excuse shows up.

**Where it runs.** Every package extends one of two shared files:

- **`uid-rules.cjs` (error):** types, contracts, clients, constants, shutter,
  binary-fact-ui, archivist (since #30), clarity2 (since #31), portal and aperture
  (since #32), viewfinder, fact-search-ui and 3d-graph-ui (#33), prism (#34).
- **`uid-rules-warn.cjs` (warn):** for a package whose sites are still to convert; none
  uses it since #34.

Test files are exempt for now, through an override inside the shared files. A package
must not set the rule's severity in its own `rules`: in eslintrc that comes after the
override and switches the rule back on in tests.
