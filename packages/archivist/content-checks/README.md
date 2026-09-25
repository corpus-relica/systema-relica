# Content checks

These check the **content** of the graph: whether specific methods stored on
dev (`requalify`, `setDeadline`, …) behave as intended on real data. They are
not platform tests and are **not** part of `yarn test` or `yarn test:e2e` (#1056).

- Run on demand: `yarn workspace @relica/archivist content:check`. It refreshes
  the E2E template from dev first, so it checks dev as it is now;
  `content:check:fast` reuses the current template.
- Each file runs on its own throwaway clone of that template (#1048), like an
  E2E spec, and shares the E2E run lock: never run it alongside `test:e2e`.
- A check installs nothing. It resolves the methods and vocabulary it needs by
  name and fails loudly when one is missing: a missing or changed definition is
  exactly what it exists to catch. Fixture individuals go through FactService
  (`test/e2e/harness.ts`), and the isolation policy applies here too.
- A failure is a finding about dev content, not a platform regression.
  Platform behavior belongs in `src/**` tests, with `fx_` fixture methods.
