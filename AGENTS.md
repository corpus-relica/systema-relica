# Repository Guidelines

## Project Structure & Module Organization
- Monorepo using Yarn workspaces; primary code in `packages/` (TypeScript services and UI).
- Python components live in `packages_py/` (e.g., `nous`).
- Service examples: `packages/portal` (API gateway), `packages/archivist` (data), `packages/clarity2` (semantic), `packages/viewfinder` (React UI).
- Tests usually live alongside source (`src/**` with `*.spec.ts`) or under `src/**/__tests__` depending on package.
- Docker orchestration at `docker-compose.yml`; env templates in `.env.example`.

## Build, Test, and Development Commands
- Install: `yarn install`
- Build all packages: `yarn build`
- Type check: `yarn type-check` (every package, one at a time)
- Lint and format: `yarn lint`, `yarn lint:fix`, `yarn format`
- Test (all workspaces, one at a time; skips packages without tests): `yarn test`; per package: `yarn workspace @relica/<pkg> test` (`test:watch`, `test:cov` where the package has them)
- Start dev services: `yarn start:dev` (databases via Docker; needs tmux: it opens the tmux session `systema-relica` with a pane per service; without tmux, run each `scripts/start-*.sh` in its own terminal), or only DBs: `yarn start:databases`
- Per-package example: `yarn workspace @relica/portal start:dev`

## Coding Style & Naming Conventions
- Language: TypeScript (strict). Indentation: 2 spaces; use semicolons and single quotes.
- Linting: ESLint; formatting: Prettier (run `yarn lint:fix` and `yarn format`).
- Package names: `@relica/<package>`; files in `src/` (`kebab-case.ts`), tests `*.spec.ts`.
- Actions and topics follow `domain/action` (e.g., `setup/get-status`).

## Testing Guidelines
- Backend/services: Jest (`yarn test`, `yarn test:cov`).
- Prefer unit tests near code: `src/**.spec.ts` or `src/**/__tests__/*.test.ts`.
- Coverage: aim ≥ 80% overall; `@relica/websocket-contracts` enforces 90% via Jest config.
- Include contract validation tests (Zod schemas) and WebSocket handler paths.

## Commit & Pull Request Guidelines
- Conventional Commits with optional emojis; scope by package.
  - Examples: `✨ feat(portal): add related-entity endpoint`, `🐛 fix(types): correct aspect schema`, `♻️ refactor(clarity2): extract temporal module`.
- PRs must include: clear description, linked issue (`Closes #123`), screenshots for UI, reproduction steps for bugs, and notes on migrations/config changes.
- Ensure `yarn build`, `yarn type-check`, `yarn test`, and linters pass before review.

## Security & Configuration Tips
- Never commit secrets. Copy `.env.example` to `.env` and override locally.
- Use `yarn docker:up`/`yarn docker:down` to run infra; check logs with `docker-compose logs -f`.
- For auth/credentials, prefer per-service env vars and rotate keys in production.

