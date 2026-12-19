# Contributing to Systema Relica

Thanks for your interest. The project is early and largely built by one person, so outside eyes are genuinely valuable — including "I don't get it."

## Issues and discussion

Open a [GitHub issue](https://github.com/corpus-relica/systema-relica/issues) for bugs, questions, confusing docs, or ideas. No CLA is needed for issues or discussion.

Until the open-source release (2026-12-07) the project used a private issue tracker, numbered #1 to #1473. Issue numbers in commits from before that date, and in code and docs that describe work from before it, refer to that tracker, not to this repository's issues. `git blame` shows when a line was written.

Report a security weakness privately, as [`SECURITY.md`](SECURITY.md) says, never in a public issue. A known weakness filed as a public issue gets a line in `SECURITY.md` and its number in `KNOWN_WEAKNESSES` in `packages_py/nous/tests/unit/test_security_policy.py`, and its fix removes both in the same commit.

For anything larger than a small fix, please open an issue before writing code. The model's semantics are deliberate and some things that look like oversights aren't; it's cheaper to talk first.

## Pull requests and the CLA

Systema Relica is licensed under the [AGPL-3.0](LICENSE). Ad Specmentis Foundation also offers it under commercial terms, which funds the work. To keep that possible, **every pull request requires a signed Contributor License Agreement** granting the Foundation the right to distribute your contribution under both the AGPL and other licenses. You keep the copyright to your work.

The CLA process is being set up. Until it is in place, pull requests can be opened and discussed but won't be merged. If you'd like to contribute, open an issue or email xtof@relica.io and you'll be contacted when signing is available.

## Working in the codebase

- Read [`CONTEXT.md`](CONTEXT.md) for the project's vocabulary.
- Check [`docs/dev/ADR/`](docs/dev/ADR/) before changing anything architectural.
- Run `yarn lint`, `yarn type-check`, and `yarn test` before opening a PR.
- Never commit secrets. `.env` files are ignored; use `.env.example` for templates.
