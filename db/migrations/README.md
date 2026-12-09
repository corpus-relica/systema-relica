# Database Migrations

This directory contains SQL migration scripts for the Systema Relica database.

A migration that changes method definitions patches the seed too, so a reseed
matches: `seed_xls/099` (Prism loads `seed_xls/` only). `seed_xls_bak/` was
removed in #1356, since nothing loaded it. Earlier entries that also name
`seed_xls_bak/100` describe what those migrations did at the time.

## After applying a data migration (#951)

A migration writes `facts` with plain SQL, so nothing derived from them
follows by itself: not the Redis taxonomy caches, not the embeddings, not the
copies of facts that Aperture's environments hold. Archivist's own writes
announce every change; a migration has to name what it changed:

```bash
yarn workspace @relica/archivist facts:touched --facts <fact uid…> [--entities <uid…>]
```

- `--facts`: every fact the migration inserted, updated or deleted. Each is
  read again: a 1146/1726 fact reconciles the taxonomy caches, the facts are
  re-embedded where their text reads them, environments holding them get them
  as they now read, and a deleted one is dropped from environments.
- `--entities`: things whose facts were deleted, or moved off a 1146/1726
  fact. The fact rows no longer name them, so name them here; each is
  reconciled (with everything below it) and re-embedded.

Write the UIDs in the migration's header, as 003 and 034 do, so each
environment runs the same command. A migration that only changes columns no
derived store reads needs nothing, and its section says so.
`taxonomy:reconcile` and `embeddings:backfill` still work on their own (the
backfill is also the net for anything not named, and for NOUS being down).

The command talks to the running Archivist (`ARCHIVIST_URL`, default
`http://localhost:3000`). The release on a droplet has no `scripts/` (it ships
`package.json` and `dist`), so on stage and prod run it from a checkout,
through an SSH tunnel to the droplet's Archivist, e.g.
`ssh -N -L 3300:localhost:3000 <droplet>` and `ARCHIVIST_URL=http://localhost:3300`
(not yet tried on a droplet).

## Migration 001: API Access Tokens

**File:** `001_add_access_tokens_table.sql`  
**Issue:** RLC-78 - Implement Frontend API Token Management Interface  
**Date:** 2025-01-28

### What it does:
- Creates the `access_tokens` table for API token management
- Adds necessary indexes for performance
- Sets up proper foreign key relationships with the `users` table
- Configures permissions

### Table Schema:
```sql
CREATE TABLE public.access_tokens (
    id serial PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash varchar(255) NOT NULL UNIQUE,
    name varchar(255) NOT NULL,
    created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_active boolean NOT NULL DEFAULT true
);
```

## Migration 002: UID Allocation Sequences

**File:** `002_add_uid_sequences.sql`
**Issue:** #926 (RLC-552) - Archivist UIDService counter goes stale after out-of-band writers
**Date:** 2026-07-11

### What it does:
- Creates `fact_uid_seq` (2,000,000,001..2,999,999,999) and `entity_uid_seq`
  (1,000,000,001..1,999,999,999) — the single allocation authority for UIDs
- Seeds both sequences forward to the current DB max (never backward; idempotent)
- Fresh bootstraps get the sequences from `db/init.sql` instead

### Deploy ordering (IMPORTANT):
Apply this migration to an environment's database BEFORE deploying the Archivist
build that allocates via `nextval` (the sequences are inert to older code, so
migration-first is always safe). Applies to BOTH develop and prod environments.

```bash
psql -h localhost -p 5432 -U postgres -d postgres -f migrations/002_add_uid_sequences.sql
```

## Migration 003: Library Taxonomy Closure (data)

**File:** `003_library_taxonomy_closure.sql` (GENERATED; do not edit by hand)
**Issue:** #1049 (RLC-639) - Library taxonomy gaps: 101 kinds with no supertype
**Date:** 2026-09-24

### What it does:
- Roots every library taxonomy entity at 730000 "anything" (dev: 101 rootless
  parents and 445 unreached entities → 0 / 0):
  - 83 GELLISH NEW (Oct 2012) rows from domain files the seed never loaded,
    verbatim with their Gellish fact UIDs;
  - 60 curated rows (fact UIDs 1049000001..) for kinds no Gellish version defines
    (those UIDs are in the entity range; 005 renumbers them, #1096);
  - 14 Gellish collection classifications (1225 → 970178 collection of facts).
- Makes 17 library collections public (1227 → 'public fact collections', looked
  up by name), including 4 that already held hidden library facts.
- The same rows are in `seed_xls/033_library taxonomy closure (#1049) -
  Dictionary-Taxonomy.xlsx`, so a reseed produces the same library. Both files come
  from one generator in `systema-relica-ctx/1049-library-taxonomy-gaps/`. Since
  #1096 the 48 Relica-authored curated rows are in `seed_xls/900_…` instead (see 005).
- Idempotent: re-running adds nothing.

### After applying (IMPORTANT):
The rows are written with plain SQL, so the Redis taxonomy caches don't know about
them. With Archivist running, reconcile the UIDs listed in the file header:

```bash
psql -h localhost -p 5432 -U postgres -d postgres -f migrations/003_library_taxonomy_closure.sql
yarn workspace @relica/archivist taxonomy:reconcile <uids from the header>
```

Apply on each environment (dev, stage, prod). Stage auto-deploys on merge, but no
code depends on these rows, so ordering isn't critical. Check the result with the
taxonomy-cache-audit scripts (`kinds-not-reaching-730000-anything.sql`, formerly
`library-structure.sql`: every count 0).

## Migration 004: Library Taxonomy Closure, Kinds Classified Under But Never Defined (data)

**File:** `004_library_taxonomy_closure_classified_but_never_defined.sql` (GENERATED; do not edit by hand)
**Issue:** #1070 (RLC-651) - Library gap missed by #1049: seeded individuals classified as kinds nothing defines
**Date:** 2026-09-28

### What it does:
- Defines the two kinds that `seed_xls/099` classifies individuals as but that
  nothing defined (no supertype, so no lineage and no category): 670189
  automobile (Bianca) and 40153 road (Juniper St). #1049 only started from kinds
  that already had a supertype fact, so it never saw them.
  - 11 GELLISH NEW (Oct 2012) rows, verbatim with their Gellish fact UIDs:
    automobile → car → vehicle → conveyance → transport equipment item →
    equipment item; road → civil item → artefact; road → road traffic facility →
    traffic facility → transport facility → facility.
  - 2 Gellish collection classifications (1225 → 970178) for 132042 "facts about
    transport equipment" and 132040 "facts about rotating equipment", where the
    automobile rows live in the source.
- Makes those 2 collections public (1227 → 'public fact collections', looked up
  by name).
- Road ends up physical object + role (the library files facility under role);
  accepted, see `1049-library-taxonomy-gaps/crosscat-accepted.md`.
- The same rows are in `seed_xls/034_library taxonomy closure (#1070) -
  Dictionary-Taxonomy.xlsx`; same generator as 003 (`--run 1070`).
- Idempotent: re-running adds nothing.

### After applying (IMPORTANT):
Same as 003: with Archivist running, reconcile the UIDs listed in the file header,
then check `kinds-not-reaching-730000-anything.sql` (every count 0, including
`kinds_classified_under_but_never_defined`). Apply on each environment.

## Migration 005: Renumber #1049's Curated Fact UIDs (data)

**File:** `005_renumber_1049_curated_fact_uids.sql`
**Issue:** #1096 (RLC-667) - Move #1049's curated library facts out of the entity UID range
**Date:** 2026-09-28

### What it does:
- 003 gave its 60 curated rows invented fact UIDs 1049000001–1049000060, which
  is the **entity** range (1B–2B). Relica facts are 2B–3B and Gellish UIDs < 1B,
  kept apart only by convention; `TypeDetector` checks facts first, so an entity
  allocated there would resolve as the fact.
- Renumbers them in place (nothing references a fact UID; no FK):
  - 12 are the same fact as a Gellish row (2008 or 2020 version) whose UID is
    free in our DB: they take that Gellish fact UID;
  - 48 are Relica-authored: `nextval('fact_uid_seq')`.
- Refuses and rolls back if a target Gellish UID holds a different fact, if a
  band row holds an unexpected fact, or if an Aperture environment holds a band
  fact. Ends by checking that no fact UID is outside < 1B and 2B–3B.
- Seeds: `seed_xls/033_…` now carries the 12 with their Gellish UIDs, and the 48
  moved to `seed_xls/900_library taxonomy closure, Relica-authored (#1049) -
  Dictionary-Taxonomy.xlsx` as placeholders. It sorts after 199, so a reseed
  numbers them after every 099/199 mint and no seed-minted UID shifts. Seed and
  live UIDs for the 48 differ, as for any Relica-written fact.
- Idempotent: a second run finds no band rows and changes nothing.

### After applying:
No cache work: none of the 60 kinds has a second supertype, so no lineage order
changes. Check with `fact-uids-outside-gellish-and-relica-ranges.sql` (total 0)
and the drift audit. Apply on each environment.

## Migration 006: Trigram Name Search (schema)

**File:** `006_trigram_name_search.sql`
**Issue:** #959 - Hybrid search contract (phase 0) + pg_trgm trigram search (phase 1)
**Date:** 2026-10-02

### What it does:
- Installs `pg_trgm`. It ships with Postgres and is a trusted extension; check
  `SELECT * FROM pg_available_extensions WHERE name = 'pg_trgm'` on a droplet first.
- Adds `idx_facts_name_text_trgm`, a GIN trigram index on the name each fact row
  gives its left-hand thing: `lh_object_name`, except the library's symbols (5523
  "is symbolised by"), whose symbol is in `rh_object_name`. The expression is
  Archivist's `nameTextOf`; the planner uses the index only for that exact
  expression, so change both together.
- `db/init.sql` carries both, for fresh bootstraps. Idempotent.

### Deploy ordering:
Apply before the Archivist build that serves `search:hybrid`: without the
extension every hybrid search fails (`word_similarity` does not exist).
`search:general` doesn't need it. On dev, refresh the E2E template afterwards
(`yarn workspace @relica/archivist e2e:template --refresh`): the template is a copy
of dev, so a hybrid E2E spec needs 006 on dev first. Stage and prod get it with the
next dev snapshot, or by hand as below.

## Migration 007: Restore Seed File 030's Full Definitions (data)

**File:** `007_restore_030_full_definitions.sql` (GENERATED; do not edit by hand)
**Issue:** #1210 - Library: 3,330 facts from seed file 030 have "0" as their full definition
**Date:** 2026-10-03

### What it does:
- Sets `full_definition` on 3,330 library facts that hold the literal "0" to
  Gellish's text, e.g. location's 1146 fact 1790318 → "is a vector property that
  specifies where something is in a spatial frame…". They are 1146 (3,290),
  1981 (18), 1982 (10), 1225 (5), 1726 (4), 5343 (2) and 4736 (1).
- Why "0": the full definitions in `seed_xls/030_…` are Gellish's formulas.
  Commit 297cd5ec (#481) re-saved that file in LibreOffice, which writes a
  formula's text result as 0 in `.xls`, and the loader reads saved results.
  030 is now rebuilt from Gellish's original as `.xlsx`, and this migration
  gives a live database the same text a reseed would.
- Changes a fact only if its fact UID, lh, relation and rh match and it still
  holds "0". Copies of those facts stored in Aperture environments (`environments.facts`)
  get the same fix.
- Prints how many it changed and how many still hold "0" (0 expected).
  Idempotent.
- Generated, together with the seed file, by
  `systema-relica-ctx/1210-restore-030-full-definitions/scripts/`.

### After applying:
No cache work: no triple changes. Apply on each environment.

## Migration 008: Entity Embeddings

**File:** `008_entity_embeddings.sql`
**Issue:** #963 - Archivist: entity_embeddings table, embed-text builder, batch backfill + Prism post-seed hook
**Date:** 2026-10-04

### What it does:
- Creates `entity_embeddings(uid PK, embedding vector(1536), source_text_hash,
  model_id, updated_at)`: one embedding per thing, written by Archivist's
  embeddings backfill (`yarn workspace @relica/archivist embeddings:backfill`).
- Adds `idx_entity_embeddings_hnsw`, an HNSW cosine index (`vector_cosine_ops`),
  for the nearest-neighbour search of #965.
- Drops `vector_store`: unused, and at 4096 dimensions it can't be indexed.
- `db/init.sql` carries the same, for fresh bootstraps. Idempotent.
- Needs pgvector 0.5.0 or later (HNSW). Check on a droplet first:
  `SELECT default_version FROM pg_available_extensions WHERE name = 'vector'`
  (dev runs 0.8.2).

### Deploy ordering:
Apply before the Archivist build that runs the backfill: the table is inert to
older code, and without it the backfill fails. On dev, refresh the E2E template
afterwards (`yarn workspace @relica/archivist e2e:template --refresh`); the
template copies the table's structure but not its rows. After applying, fill it:
`yarn workspace @relica/archivist embeddings:backfill` (NOUS up, with
`OPENAI_API_KEY`).

## Migration 009: A State Can Be in Time (data)

**File:** `009_states_in_time_role_grants.sql`
**Issue:** #1266 - Method writes pass the same validation as Submit
**Date:** 2026-10-07

### What it does:
- Adds two library grants: `state (790123) > 4714 can have a role as a >
  occurring (4859)` and `> occurred (5210)`, the role-1 players of 4872
  "occurrence during period" and 4871 "occurrence within period". The library
  grants them to occurrence only (facts 1006968, 1006969, as in Gellish 2008 and
  2012), so Submit's check refused every `state > 4872 > period` and
  `state > 4871 > period`. Formal English (§7.5.3) puts states in time this way,
  Relica's state methods (enterStateAt, changeInto, transitionState,
  anchorBegin, anchorWithPeriod, recordWeather, recordPopulation, setDeadline)
  write them, and 38 of dev's 49 states have one. Occurrence is a state, so it
  stays covered.
- Relica-authored rows ("proposed", author "Relica (#1266)"): fact UIDs from
  `fact_uid_seq`, and a guard on the triple, so it is idempotent. The same rows
  are in `seed_xls/900_states in time, Relica-authored (#1266) - Dictionary-Taxonomy.xlsx`
  with placeholders -1266001/-1266002.

### After applying:
Nothing: 4714 is not a taxonomy fact, so no `taxonomy:reconcile`. Apply on each
environment, BEFORE the Archivist build with #1266 reaches it: since #1266 a
real invoke must pass Submit's check, so without 009 every method above is
refused there.

## Migration 010: Methods Write Definitions as the Library Does (data)

**File:** `010_method_definition_split.sql`
**Issue:** #1267 - Method DSL: separate partial and full definition keys
**Date:** 2026-10-07

### What it does:
- Replaces the bodies of three graph methods (the `full_definition` JSON of
  their 1225 fact into "Relica method definition") so they write a defining
  fact's definition split, as the library and the Modelling forms do:
  partial = the "that …" clause (or a value's text), full = "is a(n)
  <supertype or qualified kind> " + it. `createKind` and `defineRelationKind`
  go from `[definition=]` (the same text in both columns) to `[definedAs=]`;
  `addQualification` gets an optional `definition` param, written split on the
  newly linked value's 1726 fact.
- Each UPDATE applies only where the stored body is exactly the old one, so it
  is idempotent and leaves a body edited since alone; the closing report names
  each method's state ("new body" / "NOT UPDATED"). The same bodies are in
  `seed_xls/099` and `seed_xls_bak/100`.
- Existing definitions are not touched (#1144).

### Apply AFTER the code:
Apply it only once the Archivist build with #1267 is deployed on that
environment: older code ignores the unknown `definedAs` key, so the new bodies
would write no definition at all. Check the report reads "new body" for all
three. Nothing else (no taxonomy fact changes).

## Migration 011: Kind-Taking Methods Check the Kind's Category (data)

**File:** `011_method_kind_category_checks.sql`
**Issue:** #1268 - Kind-taking methods check the kind's category
**Date:** 2026-10-07

### What it does:
- Replaces the bodies of 14 graph methods (the `full_definition` JSON of their
  1225 fact into "Relica method definition"), adding an `assert:` before any
  write, so a method given the wrong kind stops with a message and writes
  nothing:
  - `create`, `reclassify`: `kindMayBeInstantiated` (a role or relation kind
    is refused: nothing can be classified as one);
  - `addQualifiedAspect`, `addQuantitativeAspect`: aspect;
    `createOccurrence`, and the "via" kind of `changeInto` and `endState`:
    occurrence; `enterState`: state (occurrences refused);
    `assertFinding`, `instantiateElement`, `newVersion`: information;
    `assertClaim`: occurrence (act) and information (claim);
    `defineRelationKind`: relation (supertype). All via
    `kindInCategoryOf(kind, root)`, exact category.
  - `recordWeather` writes its wind direction as an angle (550029): wind
    direction (553777) is a role in the library, under "direction angle".
- Reclassifies every individual classified as wind direction as angle (14 on
  dev and stage, from `recordWeather`).
- Each body UPDATE applies only where the stored body is exactly the old one
  (idempotent; a body edited since is left alone); the closing report names
  each method's state and counts any wind-direction individuals left.
  `addQuantitativeAspect` has a second UPDATE for the older body stage and prod
  still hold (before #1138, PR #1200), bringing it to the seed version too.
  The same bodies are in `seed_xls/099` and `seed_xls_bak/100`
  (`assertClaim`, `assertFinding` and `instantiateElement` have no seed row).

### Apply AFTER the code, and after 010:
Apply it only once the Archivist build with #1268 is deployed on that
environment: older code throws "Unknown assert validator" on the new bodies,
which would stop `create` and everything that mints through it.
`defineRelationKind`'s old body is the one 010 writes, so apply 010 first.
Check the report reads "new body" for all 14 and 0 wind-direction
individuals. Nothing else (no taxonomy fact changes).

## Migration 012: Graph Methods for Document Import (data)

**File:** `012_document_import_methods.sql`
**Issue:** #1269 - Graph methods for document import: place, date, relate, alias, say
**Date:** 2026-10-07

### What it does:
- Adds six graph methods (a 1225 fact into "Relica method definition" with
  the body, and its 2069/1727 wiring), global like every method
  `MethodAuthorService` writes, UIDs from the sequences:
  - `setPlace(placeUid)` on occurrence: `occurrence > 5083 > place`;
  - `findOrCreateDate(year, month, day)` on date (1727): the date whose UID
    is the date (19960219, "02/19/1996"), classified 550571 unless the caller
    already sees it classified;
  - `setDate(year, month, day)` on occurrence: `occurrence > 5198 > date`;
  - `relateTo(relationUid, targetUid)` on anything: one fact, checked as
    Submit checks it (`assert: factMayBeWritten`);
  - `addAlias(phrase, relationUid, languageUid?)` on anything: a name, Add
    Name's seven relations (`assert: nameMayBeGiven`), in a language;
  - `say(speakerUid, text, listenerUid?)` on communication: a spoken line
    (MDR-002 51), named from the speaker and its first words.
- Changes `addSynonym` to invoke `addAlias` with 1981, while it still has
  its old body.
- Idempotent: a method already there by name is reused (only a missing
  wiring is added). The report lists each method once with its mount, and
  "addSynonym: new body". The same bodies are in `seed_xls/099` and
  `seed_xls_bak/100`.

### Apply AFTER the code:
Apply it only once the Archivist build with #1269 is deployed on that
environment: the bodies use `dateOf()`, `firstWords()`, `[language=]` and two
new asserts. Older code can't parse the first two ("Invalid let
expression"), refuses the asserts ("Unknown assert validator") and silently
ignores `[language=]`; `addSynonym` invokes `addAlias`, so it would stop
working too. Independent of 009–011. Nothing else (no taxonomy facts).

## Migration 013: The show Method (data)

**File:** `013_show_method.sql`
**Issue:** #1274 - Score a document import against a hand-written reference script
**Date:** 2026-10-08

### What it does:
- Adds `show(text)` on physical object, called on the screen: text shown on
  a screen (MDR-002 55), a showing (194490 display, the screen a
  participant) whose output, the shown text (610425), presents a new content
  (a value of 910107 message, the text as its definition), named from the
  screen and its first words. Global like every method, UIDs from the
  sequences.
- Gives `createOccurrence` an optional `description`, passed to `create`, so
  an occurrence keeps the document's word (MDR-002 50); changed only while
  it still has its old body (the one 011 writes).
- Idempotent. The report lists `show` with its mount, and "createOccurrence:
  new body". The same bodies are in `seed_xls/099` and `seed_xls_bak/100`.

### Apply after 012:
`show` uses `firstWords()` (#1269) and `[definedAs=]` (#1267); no new code.
Apply it once the environment has #1269's Archivist and migrations 011 and
012. Nothing else (no taxonomy facts).

## Migration 014: Fact Names (data)

**File:** `014_fact_names.sql`
**Issue:** #1109 - Facts written by the method runtime leave name columns empty
**Date:** 2026-10-10

### What it does:
- Names each Relica fact's relation (fact UID ≥ 2,000,000,000) the way the
  forms and, since #1109, Archivist's writers do: a fact whose relation name
  is empty or one of the relation's formal (1146) names gets the relation's
  first forward phrase (1981, lowest fact UID) among the global and public
  phrases and those in the fact's own collection, else the relation's name.
  The 13 relations with swapped library tags keep the formal name (until
  #1146). Dev: 2,553 facts (2,440 formal names, 115 empty: the method
  definitions).
- Fills empty left- and right-hand names from the thing's defining names,
  else any name it carries (dev: the 57 method wirings with no kind name,
  4 old test facts). Name rows keep their left side, symbol rows (5523)
  their right side.
- Library facts are untouched. Idempotent. The report shows the empty names
  before and now (now 0); `docs/dev/fact-names.check.sql` then prints no rows.

### Apply AFTER the code:
Apply it once the Archivist build with #1109 is deployed on that environment,
so no new formal names follow. Names only: no taxonomy change, no reconcile.
Aperture environments show the new names after a reload.

## Migration 015: setOccurrencePoint Uses the Interned Point (data)

**File:** `015_set_occurrence_point_interned.sql`
**Issue:** #1139 - Graph methods: setOccurrencePoint mints a new point instead of the interned one
**Date:** 2026-10-10

### What it does:
- Replaces `setOccurrencePoint`'s body: it invokes `findOrCreatePoint`, as
  `reanchorPoint` does, then writes `entity > 4800 > point`, so things at the
  same millisecond share one point named `<ms>·<time-in-ms UID>` (MDR-002
  D1). A new millisecond writes 4 facts, as before; an existing one only the
  4800 fact. `anchorAtPoint` delegates to it and follows. The optional
  `timeUnit` param, never read, is dropped.
- Changed only while it still has its old body. Idempotent. The report reads
  "setOccurrencePoint: new body". The same body is in `seed_xls/099` and
  `seed_xls_bak/100`.
- Points made the old way (26 on dev) are left as they are.

### Apply any time:
No new code needed. Nothing else (no taxonomy facts).

## Migration 016: Change a Supertype, Rename, Reclassify From One Kind (data)

**File:** `016_definition_edit_methods.sql`
**Issue:** #1262 - Definition-level edit methods: change a supertype, rename, reclassify, never leaving a thing ungrounded
**Date:** 2026-10-11

### What it does:
- Adds two methods on anything (730000), global like every method, UIDs from
  the sequences:
  - `changeSupertype(fromUid, toUid, definition?)` (1727, on the kind
    itself): writes `kind > 1146 > to`, defined with the given clause or the
    old fact's, then removes `kind > 1146 > from`. Refuses a `from` the kind
    doesn't have, a `to` that isn't a kind reaching anything, a cycle, and a
    change of category (leaving a supertype in no category is allowed).
  - `rename(name)` (2069): the native `renameEntity`, entity rename (#1074)
    with the caller's scope.
- Replaces `reclassify`'s body, while it still has its old one: it now takes
  `fromKindUid` and `newKindUid`, writes the new classification (carrying
  the description) before removing the old, and keeps other classifications.
  **Callers must pass `fromKindUid`.**
- Each edit ends with `assert: endsGrounded`: a thing left with no supertype
  or classification reaching anything is refused, and nothing is written.
- Idempotent. The report lists the two methods with their mounts, and
  "reclassify: new body". The same bodies are in `seed_xls/099` and
  `seed_xls_bak/100` (which has no `reclassify`).

### Apply AFTER the code:
Apply it only once the Archivist build with #1262 is deployed on that
environment: the bodies use three new asserts, three new binding functions
(one with an optional `$x?` argument) and the native reader `renameEntity`;
older code refuses them. Nothing else (no taxonomy facts).

## Migration 017: Graph Method Hygiene (data)

**File:** `017_method_hygiene.sql`
**Issue:** #1271 - Graph method hygiene: remove testSystemFlag leftovers, remount domain methods off the physical-object root
**Date:** 2026-10-11

### What it does:
- Deletes the 11 `testSystemFlag` method definitions (test leftovers, each
  mounted on physical object; 22 facts) and their embedding rows.
- Moves methods off physical object (730044), whose every individual offered
  them, to the kind they are about:
  - `drives`, `drove`, `removeDrivership`, `getDrivenVehicles`,
    `assertClaim` → social entity (990157: persons and organizations);
  - `getDriver` → vehicle (670122).
  `getCurrentStates` and `show` stay: only a physical object can be in a
  state, and the library has no screen kind for `show` yet.
- Puts motor vehicle (1000006646, Relica) under the library's vehicle instead
  of artefact (it still reaches artefact through vehicle), defined "is a
  vehicle that is self-propelled and travels on roads".
- `removeInvolvement`, `removeFromLocation` and `removeOwnership` query their
  relation with `=`: before, they also deleted facts of a sub-relation
  between the same two things. Same bodies as `seed_xls/099` and
  `seed_xls_bak/100` (which has no `removeOwnership`).
- Each step acts only while the data is in its old state. Idempotent. The
  reports read 0 testSystemFlag facts, the mounts, motor vehicle's
  supertype, and "exact relation" for each remove method.

### Apply any time, then reconcile:
No new code needed. Motor vehicle's supertype is a taxonomy fact, so after
applying run `yarn workspace @relica/archivist taxonomy:reconcile 1000006646`
and `yarn workspace @relica/archivist embeddings:backfill --uids 1000006646`.

## Migration 018: A Screen Kind for `show` (data)

**File:** `018_screen_kind_library.sql` (GENERATED; do not edit by hand)
**Issue:** #1298 - Give `show` a screen kind, and review the kinds behind stage D's methods
**Date:** 2026-10-12

### What it does:
- Brings in a screen kind from GELLISH NEW (Oct 2012) file 22 (electrical &
  instrumentation, never loaded): 5 rows, verbatim with their Gellish fact UIDs,
  visual display unit (70449) → display (70107, a device; not the act of
  showing, 194490) → monitor → indicator → instrument → artefact. The library
  already named monitor and instrument without defining them. Gellish's second
  supertype of monitor (42935 apparatus, defined in no file we have) is left out.
- Gellish's synonym "VDU", and a Relica synonym "computer screen" (allocator
  UID), so the document importer finds the kind by a script's word. Gellish's
  own "screen" (251481) is a barrier, so plain "screen" is not added.
- 2 Gellish collection classifications (1225 → 970178) for 252364 "facts about
  control systems" and 252467 "facts about instruments", made public (1227 →
  'public fact collections', looked up by name).
- The same rows are in `seed_xls/035_library taxonomy closure (#1298) -
  Dictionary-Taxonomy.xlsx` and the late `seed_xls/900_library taxonomy
  closure, Relica-authored (#1298) - Dictionary-Taxonomy.xlsx`; same generator
  as 003 (`--run 1298`).
- Idempotent: re-running adds nothing.

### After applying (IMPORTANT):
With Archivist running, run
`yarn workspace @relica/archivist taxonomy:reconcile 70107 70188 70202 70259 70449`
and `yarn workspace @relica/archivist embeddings:backfill --uids 70107,70188,70202,70259,70449,252364,252467`,
then check `kinds-not-reaching-730000-anything.sql` (every count 0).

## Migration 019: `show` on Visual Display Unit (data)

**File:** `019_show_on_screen_kind.sql`
**Issue:** #1298 - Give `show` a screen kind, and review the kinds behind stage D's methods
**Date:** 2026-10-12

### What it does:
- Moves `show` (#1274) from physical object (730044), whose every individual
  offered it, to visual display unit (70449). The 2069 wiring's left side
  moves, its fact UID stays. Same as `seed_xls/099` and `seed_xls_bak/100`.
- Refuses to run before 018. Idempotent. The report reads the mount.

### Apply after 018:
No new code needed, and no restart: `MethodRegistry` reads mounts on every
lookup.

## Migration 020: Where Each Graph Method Is Mounted (data)

**File:** `020_method_mounts_review.sql`
**Issue:** #1302 - Review where each graph method is mounted (stage D)
**Date:** 2026-10-12

### What it does:
Mounts each reviewed method on the kind its relation's roles allow (decisions
on #1302). Each moved 2069 wiring keeps its fact UID:
- `occursBefore`, `occursAfter`, `causeBeginOf`, `causeEndOf`, `getEffects`,
  `isTriggeringOf`, `isTriggeredBy`: state (790123) → occurrence (193671).
  1388's ends and 1922's cause are occurrences; every occurrence keeps them,
  plain states lose them.
- `connect`, `getConnected`: physical object (730044) → connection assembly
  (340022), 1487's connecting side.
- `owns`, `getOwned`, `removeOwnership`: anything (730000) → social entity
  (990157), called on the owner. `getOwner` stays on anything.
- Deletes the physical-object wirings of `addInvolvement` and
  `removeInvolvement` (their occurrence wirings stay).
- Names `getDescriptions`' wiring "anything" instead of the synonym "something".
- Same as `seed_xls/099` and `seed_xls_bak/100`. Idempotent. The report reads
  the mounts.

### Apply any time:
No new code needed, and no restart: `MethodRegistry` reads mounts on every
lookup.

## Migration 021: Methods of a Kind, Methods of Its Individuals (data)

**File:** `021_method_sides.sql`
**Issue:** #1304 - Method menus: keep a kind's methods and its individuals' methods apart
**Date:** 2026-10-12

### What it does:
Since #1304 a kind is offered and sent only the methods wired to it by 1727
("has aspect", the kind itself), and an individual only those wired by 2069
("can have as aspect a", the kind's individuals). This migration wires each
method on the side its callers use:
- `create`, `createKind`, `createOccurrence`, `openPeriod`,
  `findOrCreatePoint`, `getSupertypes`, `getSubtypes`: 2069 → 1727 (fact UIDs
  kept). Method bodies, Sightcone and the NOUS importer call them on a kind.
- `rename`, `addAlias`, `getEntity`, `relateTo`, `getDescriptions`,
  `addDepiction`, `getDepictions`, `linkDepiction`: a 1727 wiring on anything
  next to their 2069 one, so kinds and individuals both have them.
- Same as `seed_xls/099` and `seed_xls_bak/100`. Idempotent. The report reads
  each method's side.

### Apply BEFORE the code:
Older code matches 2069 and 1727 alike, so the data changes nothing for it.
#1304's code without the data refuses `create` and the others on every kind.
On stage, apply it before the PR merges (stage deploys on merge); on prod,
before the release that carries #1304. No restart.

## Migration 022: Remove Methods Find Their Fact by the Two Things (data)

**File:** `022_remove_methods_exact.sql`
**Issue:** #1305 - disconnect, removePart, takeOut and unrelateCause delete any fact they're given
**Date:** 2026-10-12

### What it does:
The four remove methods took a fact UID and deleted any fact it named. Each
now takes the other thing, as its inverse does, and deletes only its own
relation's fact (exact, `=rel`) between the two:
- `disconnect(targetUid)`: 1487, either way round;
- `removePart(wholeUid)`: `self > 1190 > whole`;
- `takeOut(containerUid)`: `self > 4692 > container`;
- `unrelateCause(causeUid)`: `cause > 1922 > self`.

It adds `removeCauseBeginOf(stateUid)` and `removeCauseEndOf(stateUid)` on
occurrence 193671 (`self > 4671|4672 > state`), the inverses of `causeBeginOf`
and `causeEndOf`. A method with nothing to remove does nothing. Same as
`seed_xls/099` and `seed_xls_bak/100`. Idempotent. The report reads each
method's parameter and mount.

### Apply any time:
Needs no new code. Callers must pass the other thing instead of a fact UID
(the SDK and Sightcone: systema-relica-sdk#184, sightcone#514). No restart.

## Migration 023: removeAspect Takes the Aspect; Removes Answer What They Removed (data)

**File:** `023_remove_methods_answer_removed.sql`
**Issue:** #1315 - removeAspect still takes a fact UID
**Date:** 2026-10-13

### What it does:
`removeAspect(factUid, aspectUid)` deprecated any fact it was given and
deleted the aspect's number, which other aspects often share (numbers are
interned by name). Now `removeAspect(aspectUid)`, called on the owner,
deletes the aspect when `self > 1727 > aspect` (exact), and its number only
when nothing else uses it and the caller may delete it (the binding function
`unusedValueOf`). Not this thing's aspect: does nothing.

removeAspect and #1305's six removes (`disconnect`, `removePart`, `takeOut`,
`unrelateCause`, `removeCauseBeginOf`, `removeCauseEndOf`) now answer
`removed`: the facts they deleted, empty when nothing matched. The six
partial definitions lose their commas (the seed loader strips them, so live
and a reseed read differently). Same as `seed_xls/099` and
`seed_xls_bak/100`. Idempotent.

### Apply AFTER the code (and after 022):
Older Archivist code refuses the unknown binding function `unusedValueOf`
when it parses removeAspect's body, and drops returned facts that the run
deleted, so the bodies need the #1315 code. On stage, apply it after the
merge deploys; on prod, after the release that carries #1315. No restart.
Callers pass `aspectUid` only (systema-relica-sdk#184).

## Migration 024: Three Methods Move to the Kind Their Role Allows (data)

**File:** `024_mounts_the_roles_allow.sql`
**Issue:** #1327 - Checked method authoring: preview, then define, update or remove with its key
**Date:** 2026-10-13

### What it does:
Since #1327 defining or updating an instance method checks its mount: a method
that writes the thing it's called on into a relation must be mounted on a kind
that can play that relation's role. A sweep of every method on dev found three
that can't; they move (fact UIDs kept):
- `isTriggeringOf`, `isTriggeredBy`: occurrence (193671) → creation or
  termination (1341). 2026 grants its two roles to 1341 only.
- `linkDepiction`'s 2069 wiring: anything (730000) → individual object
  (730067), the player of 5046's role "about" (every category but relation is
  under it). Its 1727 wiring on anything stays.
- Same as `seed_xls/099` and `seed_xls_bak/100`. Idempotent. The report reads
  the mounts.

### Apply any time:
No restart (`MethodRegistry` reads mounts on every lookup). Without it, the
#1327 code refuses to update these three methods until they move.

## Migration 025: The Occurrence-Sequence Readers Read 1388 by Its Roles (data)

**File:** `025_occurrence_sequence_readers.sql`
**Issue:** #1332 - getSuccessorOccurrences and getPredecessorOccurrences read 1388 backwards
**Date:** 2026-10-13

### What it does:
1388 puts the predecessor first ("A occurs before B": role 1 temporal
predecessor, role 2 temporal successor), and every 1388 fact on dev is stored
that way, as `occursBefore` and `occursAfter` write it. The two readers read it
the other way round, so each answered the other's question. Now:
- `getSuccessorOccurrences` on X: `X > =1388 > *`
- `getPredecessorOccurrences` on X: `* > =1388 > X`
- Exact (`=`): 1922 cause of begin or end (and 4671/4672) is a subtype of 1388,
  so a plain 1388 would also list the states an occurrence caused; those stay
  with `getEffects`/`getCauses`.
- Same as `seed_xls/099` and `seed_xls_bak/100` (whose `occursAfter` also gets
  the predecessor-first body dev and 099 already have). Idempotent.

### Apply any time:
No code and no restart.

## Migration 026: `create` Makes Physical Objects; Every Other Maker Classifies Its Own (data)

**File:** `026_create_makes_physical_objects.sql`
**Issue:** #1338 - `create` on an aspect kind makes an individual aspect with no possessor (and #1337)
**Date:** 2026-10-15

### What it does:
`create` was mounted on anything, occurrence and physical object, so it was
offered on every kind: on an aspect kind it made an aspect that belongs to
nothing, and on a role or relation kind it was offered and always refused.
Each category has its own maker (createOccurrence, enterState,
addQualifiedAspect/addQuantitativeAspect, instantiateElement/newVersion/
assertFinding/assertClaim, openPeriod/findOrCreatePoint/findOrCreateDate),
but most classified their new thing by invoking `create`. Now:
- `createOccurrence`, `enterState`, `openPeriod`, `instantiateElement`,
  `newVersion`, `assertFinding` and `assertClaim` (the claim) classify their
  new thing themselves (`new()` + 1225).
- `drove`, `changeInto`, `endState` and `assertClaim` (the act) call
  `createOccurrence`.
- `create` asks for a physical-object kind (`kindInCategoryOf` 730044), and
  its 1727 wirings on anything (730000) and occurrence (193671) are deleted:
  it is offered on physical-object kinds only.
- Every maker writes the same facts as before. Same as `seed_xls/099` and
  `seed_xls_bak/100` (for the methods they hold). Idempotent. The report reads
  the bodies and create's mounts.

### Apply any time after 011:
It uses only #1268's validators. No restart. After it, `create` on an
occurrence kind isn't offered: call `createOccurrence`.

## Migration 027: The Last Four Removes Answer `removed` (data)

**File:** `027_last_removes_answer_removed.sql`
**Issue:** #1343 - removeFromLocation, removeInvolvement and removeOwnership answer removed
**Date:** 2026-10-15

### What it does:
023 (#1315) made seven removes answer `removed`: the facts they deleted, empty
when nothing matched. `removeFromLocation`, `removeInvolvement`,
`removeOwnership` and `removeParticipant` answered nothing; now they answer
`removed` too, so every remove does.
- What they delete is unchanged (017: the exact relation only), and a call
  that matches nothing still doesn't fail.
- `removeParticipant` called `removeInvolvement`; it now queries
  `self > =5644 > participant` itself, since a call can pass on one value,
  never a list.
- Each gets a short definition, as 023's did.
- Same as `seed_xls/099` and `seed_xls_bak/100` (which has no
  `removeOwnership`). Idempotent. The report reads the bodies.

### Apply any time after 023:
No restart. Before 023's code (#1315) a returned fact the run deleted hydrates
to nothing.

## Migration 028: Ending Something at a Time Always Records It (data)

**File:** `028_ending_at_a_time_records_it.sql`
**Issue:** #1349 - exitState(atMs) on a state with no open period quietly records nothing
**Date:** 2026-10-15

### What it does:
`setOccurrenceEnd(atMs)` closed the thing's period. A thing with no period (a
state entered with `enterState`, no begin time) kept nothing, and the call
answered success. A period that already ended kept its old end, also without
a word. Every method that ends something at a time goes through it: `exitState`,
`endState`, `anchorEnd`, `transitionState`, `changeInto` (and `transitionTo`)
and `drove`. Now:
- New `periodUntil(endMs)`, 1727 on period in time 2064, called on the kind
  like `openPeriod`. It makes a period named `period·until <ms>` with an end
  (1281) and no begin, because the begin isn't known.
- `setOccurrenceEnd` closes the period, or gives the thing a `periodUntil`
  period (`self > 4872 > period`).
- `closePeriod` refuses a period that already ends (`assert: periodMayEnd`),
  naming its end. `reanchorEnd` moves an end.
- `exitState` keeps its body and gets a description, as the other three do.
- Same as `seed_xls/099` and `seed_xls_bak/100`. Idempotent. Stops if
  `openPeriod` names a time unit other than 1000000023. The report reads the
  bodies and the mounts.

### Apply after #1349's code:
`closePeriod`'s body uses the assert validator `periodMayEnd`. Older code
refuses it ("Unknown assert validator"), so every period close would fail. No
restart. On stage and prod, 028 leaves `setOccurrenceEnd` alone (its body
there predates #1140), so apply 029 after it.

## Migration 029: #1140 Reaches Stage and Prod (data)

**File:** `029_1140_reaches_stage_and_prod.sql`
**Issue:** #1349 follow-up (#1140)
**Date:** 2026-10-16

### What it does:
#1140 made `setOccurrenceEnd`, `getPeriod` and `getPopulationHistory` read 4872
exactly (`> =4872 >`), so 4872's subtypes (5078, 5080, 5082) don't match. It
reached dev by a script and the seeds, never by a migration, so stage and prod
kept the bare `> 4872 >` bodies.
- That is harmless today: no fact uses the subtypes.
- But 028 replaces `setOccurrenceEnd` only where it finds dev's body, so on
  stage and prod a thing with no period still lost its end time.

Now:
- `getPeriod` and `getPopulationHistory` get dev's `=4872` bodies.
- `setOccurrenceEnd` goes from the pre-#1140 body straight to 028's new one.
- On dev it changes nothing. Idempotent. The report reads the bodies.

### Apply after 028:
`setOccurrenceEnd`'s new body calls `periodUntil`, which 028 adds. This
migration stops if `periodUntil` isn't there. No restart.

## Migration 030: The Information Methods Make and Read Values (data)

**File:** `030_information_methods_make_values.sql`
**Issue:** #1186 - Information methods and the dev notes assume individual information
**Date:** 2026-10-16

### What it does:
A piece of information is a value of an information kind (`x > 1726 > note`,
#1121), and since #1186's code a method runs on it as on an individual of that
kind. The information methods now make and read values:
- New `recordInformation(name, text?)`, 1727 on information 970002, called on
  the kind (note, report …). It makes a new value every time, with the text as
  its definition.
- `newVersion(name, text?)` makes a new value of the same kind and writes
  `new > 1393 > self`. Versions may branch.
- `getVersions` and `getCurrentVersions` are native readers of the version
  tree. `getCurrentVersions` answers every branch end, so it is renamed from
  `getCurrentVersion` (the method keeps its UID).
- `include`, `getIncluded` and `getIncluders` use 5630 "includes as
  information", whole first, instead of 5444.
- `instantiateElement` and `assertFinding` make a value and include it with
  5630, instead of a 1225 individual and 5444.
- `assertClaim` follows `say`: the act outputs the words ("<claim> - words",
  970025), which present the claim, a value (`act > 4786 > words > 4996 >
  claim`).
- `supportProposition` and `contradictProposition` get new descriptions only.
- Same as `seed_xls/099` for the methods it carries (the version methods), and
  `recordInformation` in `seed_xls_bak/100` too. Idempotent. The report reads
  the bodies and the mounts.

### Apply after #1186's code:
`getVersions` and `getCurrentVersions` are native readers older code doesn't
have, and older dispatch refuses every value. No restart.

## Migration 031: Dev's Information Individuals Become Values (data)

**File:** `031_information_individuals_become_values.sql`
**Issue:** #1186 - Information methods and the dev notes assume individual information
**Date:** 2026-10-16

### What it does:
29 pieces of information made before #1121 are individuals
(`x > 1225 > note`), all in Marc's Facts: the #863 version runbook, the #979
tort scenario and 5 Sightcone capture notes. Each takes the value shapes:
- `x > 1225 > K` becomes `x > 1726 > K` on the same fact. The definition
  follows the library split (partial = the text, full = "is a(n) <K> " + the
  text).
- 12 `whole > 5444 > part` facts become `whole > 5630 > part`, the same sides.
- TheProposalDraft's two version slices (`> 5444 >` v1 and v2) are deleted,
  and `v1 > 1393 > TheProposalDraft` makes the draft the first version.
- The 8 `act > 4786 > record` facts point at a new expression instead, which
  presents the record (`expression > 4996 > record`). It is
  "<record> - words", an assertion (970025), for the 3 assertions, and
  "<record> - document", a physical document (490535), for the other 5. It
  lives in the 4786 fact's collection.
- Subjects, carriers, aspects, inputs and the evidence relations are kept.
- Method definitions, image data sets, the library's website and the
  Minecraft lab's "Boss" stay individuals (see
  `docs/dev/information-individuals.check.sql`).
- Guarded by each fact's UID and old triple. The report counts each step and
  lists the new expressions.

### Apply after 030, then reconcile and re-embed:
```bash
yarn workspace @relica/archivist taxonomy:reconcile <the 29 UIDs, in the file's header>
yarn workspace @relica/archivist embeddings:backfill --uids <the 29 and the report's expressions>
```
The 29 gain a lineage (1726 is a taxonomy relation), so the caches must know.

## Migration 032: A State With No Occupant (data)

**File:** `032_a_state_with_no_occupant.sql`
**Issue:** #1363 - A goal can't be made: no method makes a state without an occupant
**Date:** 2026-10-16

### What it does:
Since #1338 `create` makes physical objects only, and `enterState`, the only
state maker, always puts something in the state (`object > 5448 > state`).
Sightcone makes a goal as a wanted state that nothing is in yet, so its
set-goal has been refused since #1338. This adds one maker:
- New `createState(name, kindUid, description?)`, 1727 on state 790123, called
  on the kind like `createOccurrence`. It writes `new > 1225 > kind` with the
  description as its definition, and no 5448. A kind that isn't a kind of
  state is refused (`kindInCategoryOf`), occurrence kinds included.
- Nothing goal-specific: the SDK composes `createKind`, `createState`,
  `addQualifiedAspect` (intention) and `setIntendedSubject`.
- Experimental. To take it back, delete `createState`'s 1225 and its 1727
  wiring; states made with it stay ordinary data.
- Same as `seed_xls/099`. Idempotent. The report names its mounts.

### Apply any time after 011:
`kindInCategoryOf` has existed since 011 (#1268). No restart.

## Migration 033: Marc's Facts Kinds' Definitions Split as the Library's (data)

**File:** `033_kind_definitions_split.sql`
**Issue:** #1144 - createKind writes definitions as the library does
**Date:** 2026-10-21

### What it does:
The library stores a definition in two parts (#1110): partial = the clause,
full = "is a(n) <supertype> " + the clause. Since 010 (#1267) the methods
write that, as the Modelling forms do. Older Relica writes put one text in
both columns. This rewrites the 95 such facts in Marc's Facts (1000000000):
92 kinds' 1146 facts and the 1726 facts of the intention values active,
fulfilled and abandoned.
- Each clause was drafted by hand and reviewed. Modelling notes ("role-2 of
  …", "stored city-first …") are left out of the definitions, and the units
  of measure, whose old text was only their name, got real wording. The
  table is in ctx `1144-createkind-writes-definitions-as-the-library-does/`.
- The Minecraft lab collection's 160 kinds are left as they are, and so are
  individuals' 1225 descriptions (Relica writes those in both columns on
  purpose, #936).
- Guarded: a row changes only while both columns hold the old text and the
  fact still has its kind on the left. Idempotent. The first report should
  read "split" (or "not on this database" for kinds made after a snapshot);
  the second, 0.
- Same text in `seed_xls/099` for the 37 rows that came from it.

### Apply any time; afterwards:
No code dependency. Then re-embed the changed things (embed text reads
`full_definition`; only changed texts are re-embedded):
```bash
yarn workspace @relica/archivist embeddings:backfill
```
Triples don't change, so the taxonomy caches need nothing. Environments
holding these facts show the old text until they reload them.

## Migration 034: Dev Data Leftovers (data)

**File:** `034_dev_data_leftovers.sql`
**Issue:** #1141 - Dev data: leftovers found while tabulating modelling expressions
**Date:** 2026-10-21

### What it does:
The operator's decisions on the leftovers #1108 found:
- Seven levels made as kinds become values: high, medium, low (priority),
  pleased, frustrated (sentiment), in progress, under review (review status)
  go from 1146 to 1726 "is a qualification of", with the same names and
  definitions, so `requalify` and Qualify Aspect take them.
- Things nothing needs are deleted with every fact about them:
  - the periods nothing is located in (no fact of the 4800 family): on dev,
    #1141's 17 and 87 left by live checks on 2026-10-14..17;
  - their points and those points' time values, where nothing else uses them;
  - the test notes "Test Information" (with its link from "test occurrence")
    and "test information C";
  - live-check leftovers in Marc's Facts: the test-...-tcr pump test, the
    "Cook dinner" goal, the date 10/13/2026, and 9 nameless breadth/depth/
    height aspects nothing possesses (#1338's bug, reproduced) with their
    numbers.

  The list is fixed (ctx `1141-…/plan.json`). A thing a fact NOT on the list
  still mentions is kept with all its facts, so a point another period uses
  stays. Their `entity_embeddings` rows go too. SQL bypasses #810's delete
  checks, so the migration fails, writing nothing, if a deleted thing is still
  mentioned afterwards.
- #1138's cleanup is carried: every duplicate `value > 1726 > 928234` after
  the lowest fact UID is deleted (Relica's fact range only; 0 on dev).
- The six birthdays get four-digit years ("05/14/78" → "05/14/1978"; 19460909,
  named "09/09/47", becomes "09/09/1946"), on their classification and their
  synonym facts.
- "Bedtime! - information" (global, no author) moves into Marc's Facts.
- Guarded and idempotent. Read the reports: the seven levels read "value", the
  groups show what was removed or kept and why, the birthdays read
  "four-digit", and the last report prints the UIDs to reconcile.
- `seed_xls/099` carries the same changes: 30 rows of the test periods, their
  points and values and the two test notes leave, high/medium/low become
  values, the birthdays get four-digit names (the remaining formulas'
  references are renumbered).

Not here: the 11 `testSystemFlag` methods (017 deletes them), and the numbers
whose name two library values share (the library's own data, left as written).

### Apply any time; afterwards:
No code dependency. Reconcile the taxonomy caches for the UIDs the last report
prints (the levels, and the deleted kinds, notes and time values):
```bash
yarn workspace @relica/archivist taxonomy:reconcile <uids>
```
Environments holding deleted facts keep them until they reload.

## Migration 035: Block Shapes and Placements (data)

**File:** `035_block_shape_and_placement_methods.sql`
**Issue:** #1395 - Methods that give a thing a block shape and place it in another's coordinate system (Part 8 model, for the Apt 302 floor plan)
**Date:** 2026-10-22

### What it does:
Gellish Part 8 lays a thing out in 3D with a shape, modelled by a correlation
in its own coordinate system, and placements of coordinate systems in other
coordinate systems. No method wrote any of it. Four new methods on physical
object individuals (2069 on 730044):
- `setBlockShape(length, width, height, unitUid)`: a shape (550256, block
  shape 550810) modelled by a solid block (911239) whose parameters (4962) are
  the thing's length, width and height. The block's coordinate system is a 3D
  property space (5382) whose axes carry the unit. Called again, it replaces
  the three numbers. It refuses another unit, and it refuses an assembly.
- `defineCoordinateSystem(unitUid)`: for an assembly, a shape modelled by a
  geometric model (911478) in a coordinate system, with no block. Called again,
  it returns what is there.
- `placeIn(referenceUid, x, y, z, rx, ry, rz)`: a positioning (5718) of this
  thing's coordinate system (5825) in the reference's (5722).
  - Its displacement (553729) is in the reference's unit, and its 3D rotation
    angles (553790) are in degrees. Each is one triple of real numbers (920263),
    named as the library names its triples.
  - Called again for the same pair, it replaces the values.
- `unplace(referenceUid)`: deletes that placement and answers `removed`.
- Numbers are written as the library writes them and found by name, so equal
  numbers are one value. Lengths are rational numbers (920008).
- Same as `seed_xls/099`. Idempotent. The report names their mounts.

### Apply after the Archivist release with #1395:
The bodies use #1395's binding functions (`numberText`, `coordinateSystemOf`,
…) and asserts (`unitMatches`, `mayTakeBlockShape`, `notOwnSpace`). On older
code every call of these methods fails, because the parser refuses an unknown
binding function. No restart.

## Migration 036: Fact Dates Become Timestamps (schema + data)

**File:** `036_fact_dates_become_timestamps.sql`
**Issue:** #1453 - History of facts: the schema and the data clean-ups (M1 of the #860 plan)
**Date:** 2026-11-30

### What it does:
`facts.effective_from` (Gellish column 9, start of validity) and
`facts.latest_update` (column 10, date of latest change) change from varchar
to `timestamptz`. Every value that is a date is converted, on every row
(library and Relica alike; #1453's operator decision D1); a value that isn't
a date, or `''`, becomes NULL.
- "A date" is the Prism loader's `dateOrBlank` rule (#1452): `YYYY-MM-DD`
  with an optional time, `M/D/YY(YY)`, `D-Mon-YY` and `D/Mon/YY`, a two-digit
  year under 50 is 20xx, the day checked against its month, no year before 1.
  `db/fixtures/fact-date-shapes.json` pins every shape, for this migration
  and for the loader.
- A date-only value becomes UTC midnight; a date-time keeps its instant (no
  offset means UTC). The loader keeps only the day of a date-time, the one
  place the two differ. The session's TimeZone doesn't matter; the report
  prints it.
- Report first: values by shape per column, every non-date (fact UID and
  text), library rows whose two dates differ, Relica rows that keep a start
  although they aren't 1146/1726 (D1's accepted consequence), library values
  with a time of day. Then the counts after.
- Idempotent: a column already `timestamptz` is left alone. No fact UID,
  triple or row count changes, so no `taxonomy:reconcile`, and no
  `facts:touched` (nothing derived reads these columns). The `ALTER` rewrites
  `facts` under an ACCESS EXCLUSIVE lock for a few seconds.
- `db/init.sql` has the new types.

### Apply before the code of #1453 runs:
Inert to the code of the time (Archivist writes ISO text, which the new type
takes, and reads a `Date`, which serialises as ISO text). Apply 036 to 039 in
order, after a snapshot, with a dry run first (see "Dry run" below). No
restart.

## Migration 037: Intention Blanked (data)

**File:** `037_intention_blanked.sql`
**Issue:** #1453 - History of facts: the schema and the data clean-ups (M2 of the #860 plan)
**Date:** 2026-11-30

### What it does:
`facts.intention` held source column 62 of the Gellish dictionary files,
TOPini's "Facts inherited to subtypes of related concepts" flag, not an
intention (1,931 Y and N on dev). Y and N become NULL; `''` and anything else
stay. The report counts `intention` by value first. Idempotent; `updated_at`
untouched. Since #1452 the loader no longer loads column 62.

### Apply any time (with 036 to 039, in order):
No code dependency. No `facts:touched`.

## Migration 038: Successors Cleared (data)

**File:** `038_successor_cleared.sql`
**Issue:** #1453 - History of facts: the schema and the data clean-ups (M3 of the #860 plan)
**Date:** 2026-11-30

### What it does:
From #860 on a fact in `facts` is current and has no successor; a replaced
fact moves to `fact_history` with its successor. Clears every
`successor_uid` on `facts`. The only one on dev is library fact 1790249
("normal state is a synonym of normal", thing 911105, `accepted`, 1998),
naming 1910686 ("normal is a qualification of condition", the same thing,
1996): a data slip in the Gellish file, not a replacement. `seed_xls/030`
has the cell cleared too, and the loader still loads column 67. The report
lists each fact with a successor first. Idempotent; `updated_at` untouched.

### Apply any time (with 036 to 039, in order):
No code dependency. No `facts:touched`.

## Migration 039: fact_history, and the Reason and People Columns (schema + data)

**File:** `039_fact_history_table.sql`
**Issue:** #1453 - History of facts: the schema and the data clean-ups (M4 of the #860 plan)
**Date:** 2026-11-30

### What it does:
- Adds three columns to `facts`, after `updated_at`, from the column table of
  *Semantic Modeling in Formal English* (#1453 decision D3):
  - `reason` (text, col 24): why the row's status became what it is.
    Written by nobody yet.
  - `creator_uid` (bigint, col 13 "UID of creator of fact"): the person who
    first proposed the fact, who may not be who wrote the line. NULL unless
    stated; never filled from `author`.
  - `author_uid` (bigint, col 6 "UID of author of latest change"): the UID
    half of the `author` pair. Filled where `author` is an account's username
    and the account has a person (`user_settings.person_uid`): 46 rows on dev.
- Creates `fact_history` `LIKE facts INCLUDING DEFAULTS` (the same columns),
  indexed on both sides, the collection and the fact UID, with a unique index
  on `successor_uid`; and the view `fact_rows` (both tables, with `ended`).
  Both stay empty until something ends a fact.
- Report first (authors matching an account); refuses to run before 036.
  Idempotent. `db/init.sql` has all of it.

### Apply before the code of #1453 runs:
That code writes `creator_uid` and `author_uid`, so every fact write fails on
a database without 039, and Prism's setup check reports a missing
`fact_history` as an error. The code of the time keeps working on the new
schema (its inserts name their columns). Stage deploys on merge: apply there
first.

## Two tables of facts (#1453)

`facts` and `fact_history` have the same columns, and `fact_rows` shows both.
A later column change is made on **both tables in the same migration**, and
`fact_rows` is dropped and created again (`SELECT f.*` is expanded when the
view is made, so it would miss the new column). A statement that moves a row
from one table to the other names its columns.

## Dry run of migrations 036 to 039

Each file has its own `BEGIN;` and `COMMIT;`, and a `BEGIN; \i file; ROLLBACK;`
would commit for real. Strip them, drop the temp helpers between files, and end
in `ROLLBACK;` (#1453's contract runs exactly this on dev, and checks dev's
state is unchanged after):

```bash
{ echo "BEGIN;"; for f in db/migrations/03{6,7,8,9}_*.sql; do echo "\\echo == $f";
  grep -v -E "^(BEGIN|COMMIT);$" "$f"; echo "DISCARD TEMP;"; done; echo "ROLLBACK;"; } |
  docker exec -i postgres psql -X -w -U postgres -d postgres -v ON_ERROR_STOP=1
```

## A text install (#29)

Since #29, `db/init.sql` holds every UID as `text COLLATE "C"`. An install
made from it is a **text install**, and migrations 001 to 039 are history
there: they were written for bigint UID columns, and a text install already
has what they made.

- **Never apply 001 to 039 to a text install**, by hand or otherwise. Some
  fail at their first comparison of a UID with a number (036 does:
  `fact_uid < 2000000000`). Others don't fail: an `INSERT` casts its integer
  UIDs to text, so a data migration can write its rows a second time.
- **The baseline is "every migration applied".** The appliance records it
  with `migrate.sh --mark-applied all`; `migrate.sh` refuses to run, or dry
  run, a migration below 040 on a database whose `facts.fact_uid` is text.
- **New migrations start at 040 and are written for text**: UIDs as quoted
  literals (`rel_type_uid = '1146'`), a new UID as `nextval('fact_uid_seq')::text`,
  "lowest UID" as `ORDER BY length(col), col` (`uidOrderSql` in
  `@relica/types`), never `<`, `>`, `BETWEEN`, `MIN` or `MAX` on a UID column.
- **No migration turns a bigint database into a text one.** Dev, stage and
  prod move to text by being reinstalled from the seeds (#12, #18). The only
  conversion is the E2E template's own (`packages/archivist/test/e2e/`), for
  test clones of a database that is still bigint.

`docs/dev/text-uid-schema.check.sql` prints no rows on a text install:

```bash
docker exec -i postgres psql -U postgres -d postgres < docs/dev/text-uid-schema.check.sql
```

## How to Apply Migrations

Nothing applies migrations automatically: apply each one by hand, in order, on every
environment (dev, stage, prod). Every migration is written to be idempotent, so a
second run changes nothing. A **schema** migration also edits `db/init.sql`, so a
fresh database bootstrapped from it already has the change (`db/init.sql` runs only
on an empty volume, from the root `docker-compose.yml`; the droplet databases were
provisioned once and don't use it).

### Local dev
```bash
docker exec -i postgres psql -U postgres -d postgres < db/migrations/NNN_name.sql
```

### Stage / prod droplets
The deploy artifact does not include `db/`, so copy the file over first (the
Postgres container is named `postgres` on both droplets):
```bash
scp db/migrations/NNN_name.sql root@<droplet>:/tmp/
ssh root@<droplet> 'docker exec -i postgres psql -U postgres -d postgres < /tmp/NNN_name.sql'
```

Stage deploys on every develop-ts merge, so apply a migration that the new code
depends on to stage before (or right after) merging. Follow each migration's
"After applying" section (e.g. `taxonomy:reconcile`, audits).

The Archivist E2E template hashes `db/init.sql` + `db/migrations/*.sql` and rebuilds
itself when any of them changes.
