# Systema Relica

> A semantic modeling platform: data that carries the information needed to interpret it.

**Status: early, working, moving fast.** This is the reference implementation of [RELICA](https://relica.io). Every layer of the stack runs end to end — fact store, method runtime, semantic mapper, gateway, UI, AI agent — but APIs and schemas still change between versions, and the docs trail the code. Use it to explore, evaluate, and build experiments. Don't use it for anything you can't afford to migrate.

## Acknowledgment

Systema Relica is built on **Gellish**, the formal language and taxonomic dictionary created by Dr. Andries van Renssen, which grew out of the ISO 15926 work. Relica's model, its seed ontology, and much of its modeling method come from his work. See [gellish.net](https://www.gellish.net/).

## Why

Expression begets experience. Yesterday's applications were hamstrung by 1970s data abstraction commitments, and tomorrow's applications won't be best built on those foundations.

The specific problem: the information needed to interpret a database traditionally lives *outside* it — in schemas, application code, documentation, and people's heads. That worked when the only thing reading the data was code written by someone who understood it. It breaks down when the reader is an AI system, or another application, or the same application five years later.

Systema Relica co-locates data with its meaning. Meaning is encoded at the point of creation (*constitutive semantics*) rather than inferred after the fact (*projected semantics*). The model is self-describing: kinds, relations, and roles are first-class entities in the same graph as the individuals they describe, so the model can be inspected, queried, and extended in its own terms.

## What it is

- **A fact-based model.** Everything is an atomic binary fact — two entities related by a kind of relation, each playing a role. Kinds and individuals, specialization and classification, aspects, states, occurrences: all expressed as facts in one store.
- **Grounded in Gellish.** The modeling language descends from [Gellish](https://www.gellish.net/) and the ISO 15926 lineage — formal ontology methods proven in industrial engineering, applied here to domains of any kind. The base ontology ships in `seed_xls/`: the Gellish dictionary-taxonomy by Dr. Andries van Renssen, included with his permission and under its own terms (see [`seed_xls/README.md`](seed_xls/README.md)), plus Relica-authored extensions.
- **Methods in the graph.** Operations on the model are defined *as* model content and executed by a graph-native method runtime, so behavior is as inspectable as data.
- **AI as a component, not the authority.** The structure is the source of truth; the LLM is an interface to it. NOUS, the built-in agent, works on the model on the user's behalf — it reads and writes facts, it doesn't replace them.

## Quick start

Run your own Relica with the appliance: one Docker image holding every service, with its own Postgres and Redis. It is the one way to run your own instance, for evaluation and development while Relica is pre-release: it is not for production use yet (see [`SECURITY.md`](SECURITY.md)).

**Prerequisites:** Docker 24+ with Compose v2 (on Docker Desktop, give its VM 12 GB or more while building), git, openssl. Linux is tested; macOS and Windows (WSL2) are covered in [`docs/self-hosting.md`](docs/self-hosting.md).

```bash
git clone https://github.com/corpus-relica/systema-relica.git
cd systema-relica

docker/appliance/appliance.sh init     # settings with fresh secrets, in ~/.config/relica-appliance/
docker/appliance/appliance.sh build    # builds the checked-out commit: on a fresh clone, the latest release
docker/appliance/appliance.sh up
```

Then open http://localhost:8204. The setup wizard creates your admin account and seeds the knowledge graph from `seed_xls/`. The first seed takes 15–20 minutes with `OPENAI_API_KEY` set, and 10–15 minutes without it. [`docs/self-hosting.md`](docs/self-hosting.md) covers the requirements, the AI keys, backups and upgrades.

[`docs/getting-started.md`](docs/getting-started.md) walks through the whole path, from the clone to the setup wizard, an API token and the tools below.

### API tokens

Programs that call Relica's API on your behalf sign in with an API token instead of your password:

1. Sign in to the Viewfinder with your username and password.
2. Open **Settings** (the gear in the top bar), find **API Access Tokens** and choose **Create Token**. Give it a name.
3. Copy the token (it starts with `srt_`). It is shown only once; revoke it on the same page when you no longer need it.
4. Send it as a bearer token to the address your Relica is served at: `http://localhost:8204` for the appliance, `http://localhost:2204` (Portal) in dev mode:

```bash
curl -H "Authorization: Bearer srt_…" http://localhost:8204/method/all
```

A token acts as the user who made it, with that user's collections, but never as an admin, even an admin's token: the admin-only actions (defining methods, library edits, user management) need a username and password sign-in. A token can't make or revoke tokens either.

### Tools that use Relica

- [relica-mcp](https://github.com/corpus-relica/relica-mcp): Relica's MCP server, so Claude and other MCP clients can search, read and write your graph.
- [systema-relica-sdk](https://github.com/corpus-relica/systema-relica-sdk): the TypeScript SDK, for Node programs and browser apps that work with Relica.

### AI keys (all optional)

Relica runs without any of them; each one switches on a part of NOUS. Put them in the appliance's env file (`~/.config/relica-appliance/appliance.env`), or in `.env` in dev mode, and leave the ones you don't have empty: a placeholder value counts as a key, and the feature then fails with the provider's error instead of switching off.

| Key | Adds | Without it |
|---|---|---|
| `ANTHROPIC_API_KEY` | NOUS chat, document importer | chat and import fail. `NOUS_AGENT_MODEL` switches chat to another provider and `NOUS_IMPORT_MODEL` the importer (in the root `.env` for local runs; under pm2, export them before `pm2 start`) |
| `OPENAI_API_KEY` | meaning search (embeddings), definition helper | search by name only; Suggest does nothing |
| `TYPESAFE_API_KEY` | resolve judge, supertype placer | verdicts `ambiguous`, statuses `review` |

- **TypeSafe.** The judge and the placer use TypeSafe's Jev model; a key comes with an account at [typesafe.ai](https://typesafe.ai/). The resolve judge can already use OpenAI's [Decisions API](https://developers.openai.com/api/docs/guides/decisions) instead (`JUDGE_PROVIDER=openai`, with `OPENAI_API_KEY`); the placer can't yet, and support for it is planned.
- **What leaves your machine.** Chat sends graph text to the chat model's provider, and the judge's evidence cards and the placer's taxonomy go to theirs; both can hold text from your private collections.
- **`calibrated`.** Resolve and suggest-supertype answer `calibrated: false` by default: their settings were measured on the Gellish 2012 library, with evaluation sets kept in a private repository, and haven't been measured on the 2020 library yet (#49).

## Developing Relica

Dev mode runs every service from source, with live reload, for working on Relica itself. To run Relica, use the appliance (Quick start above).

**Prerequisites:** Node.js 22+, Yarn, Python 3.10+ (for NOUS), Docker 24+ with Compose, [tmux](https://github.com/tmux/tmux). 8GB RAM minimum, 16GB recommended.

```bash
git clone https://github.com/corpus-relica/systema-relica.git
cd systema-relica
yarn install

cp .env.example .env        # defaults work for local dev

./scripts/start-databases.sh   # PostgreSQL + Redis in Docker
yarn build
yarn start:dev
```

`yarn start:dev` needs [tmux](https://github.com/tmux/tmux): it starts every service in one tmux session, `systema-relica`, a pane per service (`tmux attach -t systema-relica` to watch them). Without tmux, install it, or start each service in its own terminal, from the repository root:

```bash
./scripts/start-archivist.sh
./scripts/start-clarity2.sh
./scripts/start-aperture.sh
./scripts/start-shutter.sh
./scripts/start-prism.sh
./scripts/start-portal.sh
./scripts/start-nous.sh
./scripts/start-viewfinder.sh
```

Then open the Viewfinder at http://localhost:5173. On first run, Prism walks you through creating an admin account and seeds the knowledge graph from `seed_xls/` — this takes a few minutes.

**Troubleshooting:** check the databases are up (`docker compose ps`), the gateway answers (`curl http://localhost:2204/health`), and nothing else is on ports 2204, 3000–3006, or 5173.

## Architecture

```
┌─────────────────────────────────────────────┐
│          Viewfinder (React/Vite)            │
└─────────────────┬───────────────────────────┘
                  │ HTTP / WebSocket
┌─────────────────▼───────────────────────────┐
│          Portal (API gateway)               │
└────┬─────┬──────┬──────┬──────┬──────┬─────┘
┌────▼──┐ ┌▼────┐ ┌▼────┐ ┌▼────┐ ┌▼───┐ ┌▼───┐
│Prism  │ │Arch.│ │Aper.│ │Clar.│ │Shut│ │NOUS│
└───────┘ └─────┘ └─────┘ └─────┘ └────┘ └────┘
┌─────────────────────────────────────────────┐
│        PostgreSQL (pgvector)  │  Redis      │
└─────────────────────────────────────────────┘
```

| Service | What it does |
|---|---|
| **Archivist** | The fact store and direct model interface — queries, writes, lineage, and the method runtime |
| **Clarity** | Semantic mapper — projects application-shaped objects from the graph |
| **Aperture** | Environments: the working set of the model a user is looking at |
| **Portal** | API gateway; routes and authenticates client traffic |
| **Shutter** | Authentication and access control |
| **Prism** | First-run setup, seeding, and cache building |
| **NOUS** | AI services, including the conversational agent (Python) |
| **Viewfinder** | The main UI |

Services talk over WebSocket with typed contracts (`packages/websocket-contracts`). See [`packages/README.md`](packages/README.md) for ports and namespaces.

## Repository layout

```
packages/         TypeScript services, UIs, and shared libraries
packages_py/nous  AI service (Python)
db/               Schema and migrations
seed_xls/         Base ontology: Gellish dictionary (own terms) + Relica extensions
docker/appliance/ The appliance: your own Relica in one Docker image
docs/             Self-hosting, method runtime docs, ADRs (docs/dev/ADR), deployment
CONTEXT.md        The project's vocabulary — start here if a term is unclear
```

## Documentation

- [`docs/getting-started.md`](docs/getting-started.md) — from the clone to an API token, step by step
- [`CONTEXT.md`](CONTEXT.md) — project vocabulary
- [`docs/dev/ADR/`](docs/dev/ADR/) — architecture decision records
- [`docs/METHOD_RUNTIME_API.md`](docs/METHOD_RUNTIME_API.md) — the method runtime
- [`docs/self-hosting.md`](docs/self-hosting.md) — running your own instance with the appliance
- [`docs/deployment.md`](docs/deployment.md) — running Relica on servers, as a worked example: PM2, CI/CD, nginx, backups
- [thinking.relica.io](https://thinking.relica.io) — essays on the ideas behind it

## Contributing

Issues, questions, and discussion are welcome. Pull requests require signing a Contributor License Agreement — see [CONTRIBUTING.md](CONTRIBUTING.md).

Until the open-source release (2026-12-07) the project used a private issue tracker, numbered #1 to #1473. Issue numbers in commits from before that date, and in code and docs that describe work from before it, refer to that tracker, not to this repository's issues. `git blame` shows when a line was written.

## License

[GNU Affero General Public License v3.0](LICENSE) © Ad Specmentis Foundation, except the Gellish dictionary-taxonomy files in `seed_xls/`, which are Andries van Renssen's work under their own terms. See [NOTICE](NOTICE).

If you run a modified version of Systema Relica as a network service, the AGPL requires you to make your modified source available to its users. For commercial licensing outside the AGPL, contact xtof@relica.io.
