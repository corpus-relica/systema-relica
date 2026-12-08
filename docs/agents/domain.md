# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`CONTEXT.md`** at the repo root (single-context layout — this repo does not use `CONTEXT-MAP.md`).
- **`docs/dev/ADR/`** — this repo's existing ADR directory. Read ADRs that touch the area you're about to work in. Files are numbered kebab-case: `NNN-short-title.md` (e.g. `019-gel-to-sql-compiler.md`). New ADRs go here, continuing the numbering — do NOT create a parallel `docs/adr/` directory.
- **Per-issue context logs** live outside this repo in `../systema-relica-public-ctx/` — one directory per issue (e.g. `979-motor-vehicle-tort-model/`), plus `PROJECT_LORE.md` (loaded into every session via CLAUDE.md). Check the relevant issue directory for prior artifacts, design notes, and scratchpads before re-deriving context.
- **Per-service `AODF.md`** files (`packages/<service>/AODF.md`) carry service-level implementation detail and troubleshooting.

If `CONTEXT.md` doesn't exist yet, **proceed silently**. Don't flag its absence; don't suggest creating it upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates it lazily when terms or decisions actually get resolved.

## File structure

```
/
├── CONTEXT.md                 ← created lazily by /domain-modeling
├── docs/dev/ADR/              ← existing ADRs (NNN-short-title.md)
│   ├── 001-websocket-json-over-binary-serialization.md
│   └── ...
├── packages/<service>/AODF.md ← service-level docs
└── ../systema-relica-public-ctx/ ← per-issue context logs + PROJECT_LORE.md
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `CONTEXT.md`. Don't drift to synonyms the glossary explicitly avoids. Gellish/quintessential terminology (kind, individual, fact, aspect, occurrence, role, state) is already the project's ubiquitous language — follow it.

If the concept you need isn't in the glossary yet, that's a signal — either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-013 (Neo4j-to-PostgreSQL migration) — but worth reopening because…_
