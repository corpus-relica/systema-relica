# Seed data

These files seed a new Systema Relica instance with its base ontology. Prism loads them on first run.

They come from two sources, under different terms.

## Gellish dictionary-taxonomy (Andries van Renssen)

These are the **July 2020 release** of the Gellish English dictionary by **Dr. Andries van Renssen**, published on [gellish.net](https://www.gellish.net/) as CSV files and turned into seed files by `gellish:import` ([`docs/dev/gellish-import.md`](../docs/dev/gellish-import.md)). The release's rules file (`rules - logical consequence relations`) is not included.

| Files | Contents |
|---|---|
| `000_Formal language definition base.xlsx` | Gellish upper ontology (the definition of the language) |
| `001_units of measures & currencies.xlsx`, `002_extended language definition.xlsx` | Units and currencies; the language's extended definitions |
| `003`–`017` | Gellish domain dictionaries, one file per release file |
| `018_units of measures - Special symbols in Unicode.xlsx` | Unicode symbols for the units of measure |
| `950_*` | Release rows given a new fact UID (they have none, or share one with another fact), and the definition of collection 862235 (`100` in the release) |

These files are **not** covered by this repository's AGPL-3.0 license. They are the work of Andries van Renssen and are included with his written permission.

They differ from the release in a few cells and rows; `packages/prism/src/gellish-import/corrections.ts` lists each change and its reason.

The dictionary is free to download from [gellish.net](https://www.gellish.net/). To reuse it outside Systema Relica, get it, and its terms, from there.

## Relica-authored

| Files | Contents |
|---|---|
| `099_systema relica - Individuals.xlsx` | Individuals the platform itself needs |
| `199_SHRDLUR.xlsx` | Example model |
| `900_*` | Additions to the library: a supertype for each kind the release leaves without one ([`docs/dev/library-grounding.md`](../docs/dev/library-grounding.md)), a synonym, the owner role for social entities, and the roles that let a state be placed in a period |

These are © Ad Specmentis Foundation and licensed under the [AGPL-3.0](../LICENSE), like the rest of the repository.

Relica's seeds name only things the library defines, and every fact in them passes Submit's check (the content check `relica-facts-pass-submit`). Where the library has a kind, a seed row uses it rather than adding its own.
