# Importing a Gellish release (`gellish:import`, #18)

Relica's library is Andries van Renssen's Gellish English dictionary. He publishes it as
CSV files (`;`-separated, UTF-8, three header rows); Prism's seed loader reads
spreadsheets. `gellish:import` turns a release into seed files the loader reads as
written, and logs every change it makes.

```bash
yarn workspace @relica/prism gellish:import <release.zip | release dir> <out dir> \
  [--log <log dir>] [--relica-from <seed dir>]
```

- The release is the zip from gellish.net as downloaded, or the directory it unpacks to.
- `<out dir>` gets one `.xlsx` per release file, plus the import's own file (below). It
  refuses to write beside a library file it doesn't write (a prefix below 099), which
  would load twice.
- `--relica-from seed_xls` copies Relica's own seeds (099 and up) in too, so the out dir
  is a whole seed directory.
- The log goes to `<parent of out dir>/gellish-import-log` unless `--log` names one.
- It runs in a 256 MB heap: 117,760 rows in about 8 s.

## What the files look like

| File | Holds |
|---|---|
| `000_Formal language definition base.xlsx` | loaded first: the language's own definitions |
| `001_units of measures & currencies.xlsx`, `002_extended language definition.xlsx` | next, as Gellish orders them |
| `003_…` to `018_…` | the domain files, by name |
| `950_gellish 2020 import - moved and added rows (#18).xlsx` | rows that need a new fact UID, and rows the import adds; after every Relica seed |

The rules file (`rules - logical consequence relations`) is left out: its `logic:N` UIDs
are if-then-else rules, not facts (#14).

Library files hold **no temps**, so they never shift the UIDs Relica's seeds are given:
the loader gives out permanent UIDs across the files in sorted order, so a temp in a file
sorting before `099` would renumber everything Relica's later seeds mint. The 950 file numbers its rows
`-(18000+n)`, so the loader gives them fact UIDs after Relica's.

Each file keeps every column that has an id, in the release's order. The Formal base's
unnamed "UID of phrase type" column is kept as `phrase_type`. A required column a file
lacks is added empty. A cell in a column with no id (stray notes past the last column) is
dropped and logged.

## What changes in a cell

The release is written with Dutch formatting:

- **UIDs** with a thousands dot (`862.162`, 35,218 cells) lose the dots. A `#` number is
  written in its one form (MDR-003): the seven `#1E+n` become plain digits. Anything else
  stops the import, naming file, row and column.
- **Dates** (columns 9 and 10) become ISO: `17-nov-95`, `10 mei 03`, `5/dec./08`,
  `16-08-2006`. A cell that isn't a calendar day is left empty (two cells hold a sentence).
- **Presentation sequence** (column 0) loses its dots; `ie` is left empty.
- A UID below 1000 stops the import: the loader would read it as a temp.

## What happens to a row

Decided in load order:

1. Status `ignore` or `ignore inherited`: skipped, as the Gellish Communicator skips it.
   `accepted`, `proposed` and `issue` load as they are.
2. A fact left out by hand (the decisions, below): skipped.
3. No left-hand object, relation or right-hand object: skipped.
4. No fact UID, or a fact UID an earlier, different fact already has: moved to the 950
   file, where the loader gives it a new fact UID. The same fact again: skipped.
5. Otherwise kept.

A fact stated twice under two fact UIDs loads twice and is listed
(`repeated-triples.tsv.gz`). A thing related to itself (its names) counts its name, as
Archivist's duplicate rule does (#810).

## Decisions made by hand

`packages/prism/src/gellish-import/corrections.ts` holds what one particular row or cell
needs, each with its reason, as an `ImportDecisions` value (`JULY_2020`, the default):
corrected cells (three number typos; fact 1790249's successor, blanked as in the 2012 seed,
#1453), facts left out, collections renumbered (100 → 862235), and rows added (the
definition of 862235, the one collection the release uses but doesn't define, so setup
makes its facts public). **An entry that matches nothing in the release, or an added row
the release already states, stops the import**, so a later release can't be imported with
stale decisions: write that release's own `ImportDecisions` and pass it in.

## The log

| File | What |
|---|---|
| `summary.json` | per file: rows read, written, moved, skipped, columns kept, padded and dropped; totals; `rowsSha256`, a hash of every row written |
| `exceptions.tsv` | every skipped, moved, added, corrected, renumbered or dropped row or cell, and every cell left empty, with its reason |
| `changes.tsv.gz` | every converted cell: file, row, fact, column, kind, before, after |
| `rows.tsv.gz` | every seed row: where it went, where it came from, its fact, lh, rel, rh and collection |
| `repeated-triples.tsv.gz` | facts stated twice under two fact UIDs |

Two runs on the same release write the same rows and the same log.

## The July 2020 release

117,760 rows read; 117,674 kept, 50 moved (33 with no fact UID, 17 on a taken one), 1
added, 36 skipped (20 ignore, 8 by hand, 7 incomplete, 1 the same fact again); 117,725
rows in the seed files. One of the 8 by hand is 1195634 "ending is a kind of terminating",
which made ending and terminating each other's only supertype (#19). 97 facts are stated twice.

Grounded by Relica's closure seed (#19), the release puts 2,164 things under two categories that don't nest (prescription under
information and relation, drawing under information and physical object, and others). They
are accepted as released, with no import decision removing them (#20): the reasons are in
`docs/dev/non-nesting-kinds.md`, and `docs/dev/non-nesting-kinds.check.sql` lists them, so a
later import that changes them shows up there.

The specs (`packages/prism/src/gellish-import/__tests__/`) run on a small release written
the release's way. With `GELLISH_2020_RELEASE` naming the zip, one more checks these
counts on the real release; it needs `NODE_OPTIONS=--max-old-space-size=1024` (ts-jest
holds about 400 MB before the import starts).
