# Seed data

These files seed a new Systema Relica instance with its base ontology. Prism loads them on first run.

They come from two sources, under different terms.

## Gellish dictionary-taxonomy (Andries van Renssen)

| Files | Contents |
|---|---|
| `000_TOPini.xlsx` | Gellish upper ontology (core definition of the language) |
| `001`–`003`, `010`–`012`, `030`–`032` | Gellish taxonomic dictionary sections |
| `033`–`035` (library taxonomy closures) | Selections from the Gellish taxonomic dictionary, extracted to close gaps in the sections above |

**Gellish** is a formal language and taxonomic dictionary created by **Dr. Andries van Renssen**. See [gellish.net](https://www.gellish.net/).

These files are **not** covered by this repository's AGPL-3.0 license. They remain the work of Andries van Renssen and are included under his permission, given in writing to Ad Specmentis Foundation (March 21, 2025): commercial products based on Gellish may include part or the whole of the Gellish taxonomic dictionary, provided they include a proper reference to Gellish. This section is that reference.

Some of these files have been corrected for use in Relica (for example `000`, issue #843, and `030`, issue #1210). The repository history records each change.

If you want to reuse the Gellish dictionary outside Systema Relica, get it, and its terms, from the source: [gellish.net](https://www.gellish.net/).

## Relica-authored

| Files | Contents |
|---|---|
| `099_systema relica - Individuals.xlsx` | Individuals the platform itself needs |
| `199_SHRDLUR.xlsx` | Example model |
| `900_*` (marked "Relica-authored") | Kinds and facts written for Relica |

These are © Ad Specmentis Foundation and licensed under the [AGPL-3.0](../LICENSE), like the rest of the repository.
