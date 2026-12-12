# Systema Relica - Claude Development Guide

This document provides essential orientation for Claude development sessions. For detailed information, see the comprehensive documentation referenced throughout.

## Project Identity & Mission

Relica is a semantic modeling platform that enables applications to maintain persistent, relationship-aware representations of complex information. Built on Gellish Ontological Modelling Language, it provides an extensible framework of semantic primitives for meaning expression and interpretation.

### Core Philosophy

- **Distributed but Coherent**: Microservices that feel like a unified system
- **Type-Safe by Default**: Contracts and schemas prevent runtime surprises
- **Real-time First**: Live updates and collaborative features are core, not afterthoughts
- **AI-Augmented**: Intelligence woven throughout, not bolted on
- **Developer Experience**: Tools and patterns that make complex things simple

### Development Philosophy

1. **Velocity with technical soundness** - Move fast without breaking architecture
2. **Module boundaries matter** - Respect Archivist/Clarity2/Aperture separation
3. **Semantic consistency** - Follow Gellish methodology and OSM patterns
4. **Pre-release stance** - No backward compatibility concerns unless the operator explicitly indicates otherwise. Each PR should advance demonstrable capabilities.

### GitHub Repository Details

- Organization/Repo Name: `corpus-relica/systema-relica`

## Architecture Overview

For comprehensive service architecture including dependency diagrams, data flow patterns, and service interaction details, see:
- @SERVICE_DEPENDENCY_DIAGRAMS.md - Complete architectural diagrams and service relationships
- @SERVICE_DOCUMENTATION_INDEX.md - Central registry of all service documentation

### Service Mental Models (Quick Reference)

| Service | Port | Emoji | Mental Model | Core Responsibility |
|---------|------|-------|--------------|-------------------|
| **Portal** | 2204 | :globe_with_meridians: | "The Gateway" | API gateway & auth orchestration |
| **Archivist** | 3000 | :books: | "The Librarian" | Knowledge graph & data persistence (PostgreSQL + Redis) |
| **Clarity2** | 3001 | :mag: | "The Domains-First Semantic Layer" | Object Semantic Mapper |
| **Aperture** | 3003 | :telescope: | "The Working Memory" | Environment & working memory management |
| **Shutter** | 3004 | :closed_lock_with_key: | "The Gatekeeper" | Authentication & authorization |
| **Prism** | 3005 | :gem: | "The System Initializer" | System setup & health monitoring |
| **NOUS** | 3006 | :brain: | "The Brain" | AI/ML inference & reasoning |
| **Viewfinder** | - | :tv: | "The Admin UI" | Knowledge-integrator frontend |

### Supporting Packages

| Package | Description |
|---------|-------------|
| `websocket-contracts` | Shared WebSocket API contracts and types |
| `websocket-clients` | Service WebSocket client wrappers |
| `types` | Shared TypeScript types |
| `constants` | Shared constants |
| `binary-fact-ui` | UI components for binary fact display |
| `fact-search-ui` | UI components for fact search |
| `3d-graph-ui` | 3D graph visualization components |

The shared Postgres schema is not a package: `db/init.sql` bootstraps an empty database (local `docker-compose.yml` only), and `db/migrations/` holds the migrations, applied by hand on every environment (see its README). Every UID column is `text COLLATE "C"` (#29); `docs/dev/text-uid-schema.check.sql` prints 0 rows when the schema is right, and migrations 001–039 are never run on a text install.

### Technology Zones

**TypeScript Zone** (Primary): `/packages` - NestJS services, React frontend, shared contracts
**Python Zone** (AI Specialized): `/packages_py` - NOUS service with LangChain/LangGraph

## Key Semantic Concepts

- **Object Semantic Mapping (OSM)**: How we map domain objects to the semantic graph. Core pattern: Domain Object -> Semantic Graph Mapping (identify entity types, map to Gellish concepts, create fact triples, ensure bidirectional traversal).
- **Gellish Methodology**: Our semantic foundation - a formal ontology approach providing the vocabulary and grammar for expressing meaning.
- **Fact Triples**: Subject-Predicate-Object relationships stored in PostgreSQL. The fundamental unit of knowledge representation.
- **Bidirectional Semantic Transformation**: Core Relica capability - converting between domain objects and semantic graph representations in both directions.

## Development Patterns & Conventions

### Core Patterns

**Contract-First Communication**: All inter-service communication uses shared contracts from `@relica/websocket-contracts`. See @packages/websocket-contracts/README.md for API specifications.

**Service Ownership**: Each service owns its domain data and exposes it via well-defined APIs. No shared mutable state between services.

**Real-time Architecture**: WebSocket-first for internal communication, with real-time event broadcasting for state changes.

### Key Architectural Decisions

- **Data Flow**: `Frontend -> Portal -> [Service] -> Database` with WebSocket updates to connected clients
- **Authentication Flow**: `Client -> Portal -> Shutter (validate) -> Portal mints enriched JWT with scope claims -> [Business Service]`
- **Error Handling**: Standardized error responses with graceful degradation
- **State Management**: Domain-specific state ownership with no cross-service state sharing

**Module Integration Pattern:**
```
Portal (API) -> Clarity2 (OSM) -> Archivist (Storage)
          |
       NOUS (Intelligence)
```

For detailed patterns, service-specific implementation details, and integration examples, see individual service documentation:
- @packages/[service]/AODF.md - Service-specific patterns and development guidance

### No comments in code

Code carries no comments. Agents write most of this code, and agent comments narrate what the code already says ("Build WHERE clauses", "Convert null to undefined") or state rules nothing enforces, which then drift from the code with no error. Put what a comment would have said where it is kept true:

- **What the code does** → names and types. If a block needs a sentence to be understood, rename it, extract it, or give it a type that says it.
- **A rule** ("must match X", "keep in sync with Y", "do not remove", "deliberately unscoped") → a test, type or lint rule that fails when the rule is broken, like the guard specs `orientation-policy.spec.ts` and `e2e-isolation-policy.spec.ts`. Write the guard first, then delete the comment. If no guard is possible, put the rule in `PROJECT_LORE.md` or the package's `AODF.md`.
- **Why it is this way** (a decision, a rejected alternative, an operator ruling) → the commit message, the issue, an ADR, or `PROJECT_LORE.md` when a future session would otherwise get it wrong. Not an issue number in the code: `git log` and the lore carry `#NNN`.

**Kept:**
- Comments a test or tool reads: `orientation-policy: <reason>`, `e2e-policy-exception: <reason>`, `// prettier-ignore`.
- `@ts-expect-error` in type tests (`__type-tests__`): there it is the test.
- A lint or type suppression only where the rule is wrong for that line, with the reason on the same line. A suppression of a rule that guards correctness (the UID rules, `eslint/uid-rules.cjs`) is a bug to fix, never to suppress.
- Doc comments on exported contracts: `@relica/types`, `@relica/websocket-contracts` schemas and actions, Python public docstrings.
- A quirk of something we don't control (pgvector, socket.io, a library, the Gellish release), stated in one line.
- License headers, and the header of a SQL migration or check script (they are run by hand and read by people).

**Existing comments:** remove them in files a change already touches, not in a sweep. A comment that claims a coupling or a rule gets its guard before it goes; if you can't write one in scope, move the rule to the lore and say so in the PR.

## File Organization Conventions

### Package Structure Standards
- **TypeScript Services**: `packages/[service]/` - Standard NestJS structure with domain-driven organization
- **Shared Libraries**: `packages/websocket-contracts/` (API contracts), `packages/types/` (shared types), `packages/websocket-clients/` (service clients)
- **Frontend**: `packages/viewfinder/` - React/Vite application with component-based architecture
- **Python Services**: `packages_py/[service]/` - Python-specific structure for AI/ML services

Each service follows consistent patterns for entry points (`src/main.ts`), domain organization, and WebSocket handlers. See @SERVICE_DOCUMENTATION_INDEX.md for service-specific file structure details.

## Development Workflow Patterns

### Standard Development Flow
1. **Define Contracts** -> 2. **Implement Service Logic** -> 3. **Update Frontend** -> 4. **Test Integration**

### Workflow Conventions

- **Issues**: Linear (issue numbers referenced as `#NUM`)
- **Branches**: `{NUM}-{description}` from `develop-ts` (e.g., `517-enforce-collection-scoping-default-deny`)
- **PRs**: Target `develop-ts` (main integration branch)
- **Commits**: Conventional commits with module emoji + change type emoji (see Commit Message Format below)

### Common Tasks
- **Adding Features**: Start with WebSocket contracts, implement in target service, update frontend
- **New Services**: Follow existing patterns, define contracts, add to Portal routing
- **Debugging**: Check contracts, verify networking, validate data flow

For detailed workflows, debugging guides, and service-specific development patterns, see:
- @SERVICE_DEPENDENCY_DIAGRAMS.md - Service interaction patterns and debugging guidance
- @packages/[service]/AODF.md - Service-specific development and troubleshooting patterns

## Commit Message Format

```
{module emoji}{change type emoji} {type}({scope}): {description}

{optional body explaining what and why}
```

**Module Emojis:**
- :books: archivist
- :mag: clarity2
- :telescope: aperture
- :gem: prism
- :closed_lock_with_key: shutter
- :globe_with_meridians: portal
- :brain: nous
- :tv: viewfinder / knowledge-integrator

**Change Type Emojis:**
- :sparkles: feat (new feature)
- :bug: fix (bug fix)
- :memo: docs (documentation)
- :lipstick: style (formatting)
- :recycle: refactor (code refactoring)
- :zap: perf (performance)
- :white_check_mark: test (tests)
- :wrench: chore (tooling, config)

**Examples:**
```
:books::sparkles: feat(archivist): Add batch fact persistence

Implements efficient batch processing for fact triples to reduce
database round trips.
```

```
:globe_with_meridians::bug: fix(portal): enforce REST collection scoping
```

## Standard Development Commands

### Essential Daily Commands
```bash
yarn build                 # Build all packages (run first after git pull)
yarn type-check           # Type check every package, one at a time; lists every failure (run before committing)
yarn lint                 # Lint and fix all packages
yarn test                 # Every package's tests, one at a time (512 MB, --runInBand); lists every failure
yarn start:dev            # Start all services for development
yarn start:databases      # Start only databases
```

### Docker & Service Commands
```bash
yarn docker:up            # Start database containers (postgres, redis)
yarn docker:logs          # View logs from database containers
yarn docker:down          # Stop database containers

# Individual services (run locally, not in containers)
yarn workspace @relica/[service] start:dev
yarn workspace @relica/[service] build
yarn workspace @relica/[service] test
```

### Resource Constraints (CRITICAL)

**NEVER run Node.js/Jest processes without memory limits.** This machine has limited resources and unconstrained processes will freeze the system.

```bash
# ALWAYS prefix test/node commands with:
NODE_OPTIONS='--max-old-space-size=512'

# Example — running a single test file:
NODE_OPTIONS='--max-old-space-size=512' yarn workspace @relica/clarity2 test --forceExit

# Example — running tests from package dir:
cd packages/clarity2 && NODE_OPTIONS='--max-old-space-size=512' npx jest src/path/to/test.spec.ts --forceExit --no-coverage
```

**NEVER run multiple test suites in parallel.** Always run tests sequentially (one at a time). Do not launch concurrent test processes — wait for one to finish before starting the next.

### Development Workflows
**Start Session**: `git pull` -> `yarn build` -> `yarn type-check` -> `yarn start:dev`
**Before Commit**: `yarn build` -> `yarn type-check` -> `yarn lint` -> `yarn test`

Root `yarn test`, `yarn test:cov`, `yarn type-check` and `yarn clean` go through `scripts/run-workspaces.js`, which skips packages without the script and lists them (yarn 1's `workspaces run` stops at the first one); `node scripts/run-workspaces.js test --list` shows the plan without running anything. Watch mode is per package only (`yarn workspace @relica/<pkg> test:watch`): one package's watcher never ends, so a root one never reached the next package.

## Configuration & Environment

### Key Patterns
- **Environment Variables**: Central `.env` file, service-specific ports (`[SERVICE]_PORT`)
- **Docker Networking**: Database containers (postgres, redis) on shared network; services run locally
- **Database Access**: PostgreSQL (knowledge graph + users/state), Redis (caching)

### Security & Testing
- **Authentication**: Portal -> Shutter -> JWT validation flow (Portal enriches tokens with scope claims)
- **Testing Strategy**: Unit (isolated), Integration (service-to-service), Contract (schema validation), E2E (full workflows)

## Quick Decision Framework

| Need | Solution |
|------|----------|
| New API endpoint | Define WebSocket contract first |
| Real-time updates | WebSocket event emission |
| Relational data | PostgreSQL via Archivist |
| Graph/semantic data | PostgreSQL via Archivist |
| Caching | Redis with expiration strategies |
| Environment/working memory | Route through Aperture |
| AI/ML inference | Route through NOUS |
| Authentication | Portal -> Shutter flow |

## Quality Standards

- **Semantic correctness** - Fact triples must be valid
- **Module boundaries** - Don't cross concerns inappropriately
- **API contracts** - Breaking changes need coordination
- **Documentation** - Complex semantic patterns need explanation

### Never

- Don't mix module concerns in a single PR
- Don't break semantic model consistency
- Don't commit without testing core functionality
- Don't push directly to `develop-ts` (always PR)

## Troubleshooting Quick Reference

| Issue | First Check |
|-------|-------------|
| Service connectivity | Docker network configuration, contract alignment |
| WebSocket problems | Contract constants match, message schemas valid |
| Frontend not updating | WebSocket subscriptions, event emission |
| Database issues | Connection strings, container status, startup order |

For detailed troubleshooting, see service-specific AODF documentation.

## Future Claude: Start Here

1. **Read this document** - Get the mental model and key patterns
2. **Check `CLAUDE.local.md`** - Session-specific context
3. **Consult documentation**: @SERVICE_DOCUMENTATION_INDEX.md for service details, @SERVICE_DEPENDENCY_DIAGRAMS.md for architecture
4. **Review contracts**: @packages/websocket-contracts/README.md for current APIs
5. **Check recent commits** - Understand recent changes

### Documentation Quick Access
- **Service Details**: @packages/[service]/AODF.md - Implementation patterns, troubleshooting, development context
- **Architecture**: @SERVICE_DEPENDENCY_DIAGRAMS.md - Service relationships, data flow, startup sequences
- **Central Registry**: @SERVICE_DOCUMENTATION_INDEX.md - Complete service overview and quick lookup

**When in doubt**: Follow existing patterns, use shared contracts, consult service-specific AODF documentation. This codebase rewards consistency over creativity in architecture.

## Escapement Settings

- **context-path**: ../systema-relica-public-ctx
- **base-branch**: develop-ts
- **static**: bash scripts/factory/static.sh
- **verify**: bash scripts/factory/verify.sh
- **test-results**: junit:$FACTORY_RESULTS_DIR
- **run-budget**: 4h
- **sensitive-paths**: db/**, seed_xls/**, packages/shutter/**, packages/portal/src/auth/**, packages/archivist/src/fact/*-access.ts, packages/websocket-contracts/src/services/archivist/delete-scope.ts, config/**, ecosystem.config.js, scripts/deploy-*.sh, scripts/*-droplet.sh
- **validation-files**: scripts/factory/**, scripts/run-workspaces.js, package.json, jest*.json, jest.config.*, .eslintrc*, .prettierrc, .prettierignore, tsconfig*.json, packages_py/nous/pytest.ini, .github/**, CLAUDE.md

These make the repo an Escapement factory project (#1456): setup-work drafts a validation contract for each issue, and a run is validated against these checks before its PR.

- **static** (about 1 min): `yarn type-check`, `yarn lint:check` (eslint without `--fix`: errors fail, warnings don't) and `yarn format:check`.
- **verify** (about 1.5 min): every package's jest unit suite, then NOUS's pytest, both writing JUnit with paths from the repo root. A contract names a test as `packages/archivist/src/…/x.spec.ts::test name` or `packages_py/nous/tests/…/test_x.py::test_name`, or a bare path for every test in the file.
- **Archivist E2E specs, content checks and SQL guards are not in verify.** A contract names each one it relies on as `command` evidence, one spec per command, e.g. `yarn workspace @relica/archivist test:e2e src/…/x.e2e.spec.ts 2>&1` with `expect.exit_code: 0` and `stdout_matches: "Tests:\\s+\\d+ passed"` (jest prints its summary on stderr, hence `2>&1`), or `docker exec -i postgres psql -U postgres -d postgres < docs/dev/modelling-expressions.check.sql` with `stdout_not_matches: "\\([1-9][0-9]* rows?\\)"` (any row is a mismatch). These need the databases up, and each E2E spec runs on its own clone of the dev snapshot.
- **package.json** is a validation file because eight packages keep their jest config there, so a dependency change makes a run `sensitive`.
- A new worktree needs `yarn install`; NOUS's tests use `packages_py/nous/venv`, else the main checkout's.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on `corpus-relica/systema-relica`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default label vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout — root `CONTEXT.md` (lazily created) + existing ADRs in `docs/dev/ADR/`; per-issue context logs in `../systema-relica-public-ctx/`. See `docs/agents/domain.md`.

## Project Context

@../systema-relica-public-ctx/PROJECT_LORE.md
