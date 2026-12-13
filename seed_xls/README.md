# Seed data

These files seed a new Systema Relica instance with its base ontology. Prism loads them on first run.

They come from two sources, under different terms.

## Gellish dictionary-taxonomy (Andries van Renssen)

These are the **July 2020 release** of the Gellish English dictionary, as published on
[gellish.net](https://www.gellish.net/) in CSV, turned into seed files by `gellish:import`
(#18, [`docs/dev/gellish-import.md`](../docs/dev/gellish-import.md)), which logs every
change it makes. The release's rules file (`rules - logical consequence relations`) is
left out.

| Files | Contents |
|---|---|
| `000_Formal language definition base.xlsx` | Gellish upper ontology (the definition of the language) |
| `001_units of measures & currencies.xlsx`, `002_extended language definition.xlsx` | Units and currencies; the language's extended definitions |
| `003`–`017` | Gellish domain dictionaries, one file per release file |
| `018_units of measures - Special symbols in Unicode.xlsx` | Unicode symbols for the units of measure |
| `950_gellish 2020 import - moved and added rows (#18).xlsx` | Release rows that need a new fact UID (no fact UID, or one an earlier fact has), and the definition of collection 862235 (`100` in the release), the one row Relica adds |

**Gellish** is a formal language and taxonomic dictionary created by **Dr. Andries van Renssen**.

These files are **not** covered by this repository's AGPL-3.0 license. They remain the work of Andries van Renssen and are included with his permission, given in writing to Ad Specmentis Foundation on 21 March 2025:

> "As Gellish is now Open Source, there are no constraints on the commercialization of your products when they are based on Gellish or include a part or the whole Gellish taxonomic dictionary, provided you include a proper reference to Gellish."

This section and the repository's [NOTICE](../NOTICE) are that reference.

The import corrects a few cells by hand (three number typos, one successor) and leaves out eight rows (one closes a loop, #19); `packages/prism/src/gellish-import/corrections.ts` lists each with its reason. Everything else is converted mechanically (UIDs, dates), and the import's log records every cell it changed.

**Getting the dictionary yourself.** [gellish.net](https://www.gellish.net/) offers the Gellish English dictionary for download: the July 2020 release, as free CSV files. If you reuse the dictionary outside Systema Relica, get it, and its terms, from there.

## Relica-authored

| Files | Contents |
|---|---|
| `099_systema relica - Individuals.xlsx` | Individuals the platform itself needs |
| `199_SHRDLUR.xlsx` | Example model |
| `900_*` (marked "Relica-authored") | Kinds and facts written for Relica. `900_library taxonomy closure, Relica-authored (#19)` gives a supertype to each kind the 2020 release leaves without one ([`docs/dev/library-grounding.md`](../docs/dev/library-grounding.md)); the #1298 closure file adds a synonym; `900_role grants, Relica-authored (#21)` lets a social entity play owner, which the release grants to nothing; `900_states in time, Relica-authored (#1266)` lets a state play the roles of being in a period (4872) and within a period (4871), which the release grants to occurrences only. |

These are © Ad Specmentis Foundation and licensed under the [AGPL-3.0](../LICENSE), like the rest of the repository.

## Relica's seeds on Gellish 2020

The library moved from Gellish's October 2012 files to the July 2020 release in #18, and
#16, #17, #19 and #21 brought Relica's methods, vocabulary and closures over to it: Relica's
seeds name only things the 2020 library defines, and every fact in them passes Submit's
check (the content check `relica-facts-pass-submit`). Relica's own kinds that 2020 has under
the same name and supertype (motor vehicle, product, tower, clock, time scale) were dropped
for the library's; a new seed row uses the library's kind rather than adding a twin.
