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
  (`test/e2e/harness.ts`), and the isolation policy applies here too. The one
  exception is `cheeseburger-two-pass`, whose scenario defines four domain
  methods on the clone (pass 1) to check that the seeded ones compose (#1081).
- A check builds its services with `buildMethodServices`
  (`test/e2e/method-services.ts`) and calls methods through `runtime.invoke`,
  so the writes pass Submit's real check (#1266). Never run a method body
  through the interpreter with a stubbed validator: it approves every role.
- A failure is a finding about dev content, not a platform regression.
  Platform behavior belongs in `src/**` tests, with `fx_` fixture methods.
