# ADR-024: Defensive Deployment Hardening — Artifact-Only Deploy, Per-Service Secrets

**Date**: 2026-04-13
**Status**: Proposed
**Context**: Pre-alpha hardening of the production deployment against source exfiltration and secret leakage
**Decision**: Preemptively reduce the production droplet's exposure surface via a phased plan: build in CI and ship an artifact-only payload, split per-service env scopes, and move runtime secrets to GitHub Actions — without re-containerizing services or introducing new secret-management vendors

## Context

### Why now

The production deployment (per ADR-020) is an expedient V1.0 shape: rsync the repository to a DigitalOcean droplet, build on the droplet, run services under PM2, keep databases in Docker. It prioritized velocity over containment and explicitly deferred secrets management to future work (ADR-020, Future Considerations §3).

The project is pre-alpha. There are no known attackers, no known users of the staging URL, and DigitalOcean automated droplet backups are currently disabled. But the runtime surface is wider than it needs to be, and the cost of narrowing it is bounded and tractable. This ADR captures the reasoning for doing that narrowing **now**, while the cost is low and the project can absorb the work, rather than after an incident.

Triggering discussion: #632.

### What the current deploy exposes

Audited as of 2026-04-13:

- **Source tree on prod.** `.github/workflows/deploy-prod.yml` rsyncs the whole repository (minus `.git`, `node_modules`, `.env*`, `dist`, `.github`) to `/opt/systema-relica`. `scripts/deploy-cd.sh` then runs `yarn install` + a full `yarn workspace <pkg> build` chain on the droplet. As a result, the droplet holds all TypeScript sources, every `AODF.md`, `SERVICE_DEPENDENCY_DIAGRAMS.md`, `CLAUDE.md`, the method DSL, tests, scratchpad remnants, and a full dev toolchain.
- **Shared secrets file.** `.env.stage` sits on the droplet as a plaintext file. `ecosystem.config.js` loads it via `dotenv` at the top, so every PM2-managed service inherits every secret. A compromised Archivist process can read Shutter's JWT signing key via its own `process.env`.
- **Viewfinder source maps** ship to production by default.
- **Dev toolchain** (`tsc`, `vite`, `jest`, `eslint`, devDependencies) is required on the box because builds happen there.

### Threat model

Pre-alpha, the realistic concerns are narrow but real:

1. **Source obfuscation.** The main concern articulated by the project owner: the droplet shouldn't be a convenient place for a casual attacker to walk away with the design of the semantic platform, the method DSL, internal architecture docs, or unreleased business logic.
2. **Per-service blast radius.** If any single service is compromised via the public API (RCE in a parser, a malicious fact, a dependency vulnerability), the shared-env posture means the compromised process immediately has every service's secrets in its own environment. That is an architectural problem, not a vendor problem.
3. **Rotation ergonomics.** Today, rotating a secret requires SSHing to the droplet to edit `.env.stage`. The absence of a fast rotation path means any leaked secret is effectively permanent, which defeats the "secrets alone = API-bounded data access" property that narrow source exposure would otherwise provide.

Explicitly **out of the current threat model**:

- Laptop or workstation theft (low concern per owner).
- DO droplet backup exfiltration (backups are off; revisit before enabling).
- Host-root compromise. Accepted as irreducible — no secret manager or container boundary meaningfully protects against root on the runtime host.
- Targeted supply-chain attacks on GitHub Actions. Same risk as today; pinning actions to SHAs is a future follow-up but not a blocker.

### Constraints

- **Focus is the scarce resource.** ADR-020's entire justification was that containers pulled attention away from building the semantic platform. This ADR must not repeat that mistake. Every choice here is measured against "does this add orthogonal cognitive surface?" If yes, it is deferred or rejected.
- **Dev loop must remain untouched.** `yarn start:dev` continues to work exactly as today. All changes are limited to the production path.
- **No new vendors without a strong reason.** GH Actions secrets already exist and are already in use for `DO_SSH_KEY` / `DO_PROD_HOST`. Extending that is free. Adopting SOPS, Doppler, 1Password Secrets Automation, or Vault is not free; each was evaluated and rejected for the current phase.

## Decision

Hardening proceeds in three phases plus an explicit deferred pile. The three phases map to three GitHub issues that can be read as a unit:

### Phase 1 — Artifact-only deploy + source scrub (#675)

Builds move from the droplet to GitHub Actions. The deploy workflow produces a release tarball containing `packages/*/dist/`, per-package production `package.json` files, a pruned production `node_modules`, `ecosystem.config.js`, nginx config templates, and the minimum runtime scripts. The tarball ships to `/opt/systema-relica-release-<sha>/`; a `current` symlink flips on each deploy; rollback is a single symlink flip back.

Production droplet stops containing: TypeScript sources, internal docs (AODFs, architecture diagrams, CLAUDE.md), tests, `tsc`, `vite`, `jest`, `eslint`, and dev dependencies. Viewfinder ships without source maps.

Collapses #632 points 1, 2, and 7 into one atomic issue because they can't cleanly be split without feature-flagging the deploy pipeline.

### Phase 2a — Per-service env split (#676)

Pure architectural refactor of `ecosystem.config.js`. Each PM2 app's `env` block is bounded to exactly the keys that service reads (audited by grepping `process.env.` per package). `.env.stage` remains the source of values in this issue — nothing about secret delivery changes. A compromised Archivist process loses the ability to read Shutter's JWT signing key via its own environment, even though the values themselves still live in the same flat file.

This is the cheap architectural win and it is independent of Phase 1. Could land in a day.

### Phase 2b — Secrets to GH Actions (#677)

Depends on Phase 1 (#675) and Phase 2a (#676). Secret values move from `.env.stage` on the droplet to GitHub Actions secrets. The deploy workflow injects per-service secret bundles into the PM2 reload invocation via environment variables, not via a rendered flat file. `ecosystem.config.js` stops loading `dotenv`. `.env.stage` gets deleted from the droplet. Rotation becomes "update GH secret + trigger redeploy" — no SSH ritual.

Honest caveat documented in the issue: this does **not** protect secrets from a host-root compromise. Root on the droplet can read `/proc/<pid>/environ`. The win is eliminating the persistent on-disk plaintext file and making rotation ergonomic enough to actually use when a secret leaks.

### Phase 3 — Deferred until threat justifies it

Two #632 points are explicitly deferred rather than scheduled:

- **Envelope encryption for fact data (#632 point 4).** Real project, touches Archivist's schema, requires deciding what to encrypt and where the master key lives. Deferred until there is data worth encrypting and someone who would want to steal it. Pre-alpha, "encrypt nothing, ship faster, revisit when the threat model changes" is the right call.
- **High-value logic off-box (#632 point 5).** Requires first answering "what is actually high-value?" — probably the method DSL, canonical specs, and semantic modelling work, not the boilerplate CRUD services. Separate scoping exercise, not a ticket yet.

### Explicit non-actions

Recorded here so future revisitation has a clear record of what was considered and rejected, and why:

- **Re-containerization of services.** Not scheduled. ADR-020 removed stale Dockerfiles because they were causing dev-loop overhead and orthogonal cognitive load without advancing the product. Those constraints still apply. Docker's main win in the current threat model is inter-service filesystem isolation, but Phase 2a delivers the equivalent architectural property (bounded per-service env) at a fraction of the operational cost. Re-containerization only becomes interesting once inter-service *filesystem* isolation becomes a binding constraint, which it isn't.
- **Vault, cloud KMS, Doppler, Infisical, SOPS+age, 1Password Secrets Automation.** Each considered and rejected for the current phase. GH Actions secrets are sufficient for the current threat model. The win from a more sophisticated secret store is marginal compared to the cognitive tax of adopting it, and that tax is exactly the kind of orthogonal attention-drain ADR-020 is meant to prevent. Revisit if the threat model changes or if GH Actions secrets stop fitting.
- **Backup hardening (#632 point 6).** Moot while DO automated droplet backups are disabled. Revisit **before** re-enabling them — not after.
- **Strategic asymmetry / code-isn't-the-whole-company (#632 point 8).** Not a ticket. It's a strategic stance, not an operational change.

## Consequences

### Positive

1. **Source exfiltration becomes meaningfully harder.** After Phase 1, a droplet compromise no longer yields the method DSL, canonical specs, internal architecture docs, method-runtime tests, or CLAUDE.md. It yields only compiled bundles, which are readable but substantially higher effort to reverse-engineer.
2. **Blast radius is bounded per service.** After Phase 2a, a compromised Archivist cannot read Shutter's JWT signing key via its own environment. This is true regardless of where secrets live.
3. **Rotation becomes a one-step CI operation.** After Phase 2b, rotating a leaked secret is "edit GH secret, trigger redeploy." This is the enabler that makes "secrets leak = API-bounded data access, source stays safe" hold over time rather than just at a point in time.
4. **The droplet becomes recoverable.** Artifact-only deploys with retained prior releases give a real rollback mechanism — a property ADR-020 explicitly lists as a negative of the current shape.
5. **Dev loop is untouched.** None of the phases change `yarn start:dev`, touch package layouts, or introduce new tools developers have to learn.
6. **No new vendors.** The entire hardening plan uses infrastructure already in place (GitHub Actions, PM2, rsync, nginx).

### Negative

1. **GH Actions becomes a more concentrated supply-chain risk.** After Phase 2b, a compromised Actions workflow or malicious third-party action could exfiltrate every production secret. The existing exposure for `DO_SSH_KEY` is already this shape; Phase 2b extends it. Pinning actions to commit SHAs is a follow-up worth doing but not a blocker.
2. **Host-root compromise still yields everything.** None of these phases are a defense against root on the droplet. Protecting against that requires Phase 3 (envelope encryption with off-host keys) or moving high-value logic off the box — both explicitly deferred.
3. **Deploy pipeline gets more intricate.** Phase 1 replaces a conceptually simple rsync-and-build with a tarball-and-flip. The moving parts grow and the deploy script becomes more script-like than it is today. The hope is this is offset by the runtime droplet becoming dramatically simpler.
4. **PM2 `save`/resurrect decision surfaces a known tradeoff.** Phase 2b has to pick between disabling PM2's resurrect-on-reboot feature (more fragile on unexpected reboots) or accepting `~/.pm2/dump.pm2` as an on-disk secret artifact (undermines part of the Phase 2b property). Decision is deferred to the implementing PR but must be documented there.

## Technical Analysis

### Why Phase 1 is one issue, not two

The obvious split — "CI-side build" vs. "droplet-side artifact consumption" — is tightly coupled. Shipping a tarball-producing CI pipeline without also teaching the droplet to unpack it breaks deploys. Splitting them requires a feature-flagged deploy path during the transition, which is more work than the split saves for a solo dev. A cheaper-quick-win split — "exclude more files from the current rsync now" — is also rejected: ~100KB of AODFs off prod is marginal, and Phase 1 proper deletes all of it anyway.

### Why Phase 2 is two issues, not one

The architectural change (per-service env scoping) is risk-free and self-contained. The delivery change (GH secrets → PM2 env) is high-risk because it changes where every runtime secret comes from. Landing 2a first gives 2b a clean, bounded target to work against and lets us sanity-check each service's env surface in isolation. Bundling them would mask failures: a per-service smoke test would fail ambiguously ("is this because the env block is wrong, or because the GH secret is wrong?").

A further property: **2a alone delivers meaningful defense-in-depth even if 2b never ships**, because cross-service secret leakage via `process.env` is bounded regardless of where the values originate. That makes 2a a complete, shippable unit on its own terms.

### Ordering

Phase 1 and Phase 2a are independent. Phase 2b depends on both.

The cleanest sequential path is **Phase 1 → Phase 2a → Phase 2b**. But Phase 2a is a valid "first win" if Phase 1 feels daunting and a quick architectural ship is preferable. The two orderings are equivalent from a dependency standpoint.

### Relationship to ADR-020

This ADR **amends** ADR-020, it does not supersede it. PM2 stays the runtime. Databases-in-Docker stays. rsync stays as the transport (the payload changes). What changes is:

- Where builds happen: CI, not the droplet.
- What gets shipped: a tarball, not a tree.
- How secrets reach the runtime: injected per-service from GH Actions, not inherited from a shared dotenv.
- Whether source and internal docs sit on the production host: no.

ADR-020's `.env.stage` future-work item (§3 of Future Considerations) is retired by Phase 2b. ADR-020's blue-green future-work item (§2) is partially addressed by Phase 1's symlink-flip rollback mechanism, though true zero-downtime deploys remain out of scope.

## Alternatives Considered

### Re-containerize services for filesystem isolation

- **Pros**: Per-container filesystem boundaries prevent a compromised service from directly reading sibling services' code or config files. Industry-standard hardening pattern.
- **Cons**: Reintroduces exactly the dev-loop overhead, runtime overhead, and operational discipline that ADR-020 deliberately removed. Delivers marginal isolation value on top of what Phase 2a provides architecturally. And the prior container shape demonstrably rotted because no one used it in the dev loop — any reintroduction would need a story for devs actually running containers locally, or a CI job that builds and smoke-tests them on every PR, to avoid the same fate.
- **Why rejected**: Wrong cost/benefit for pre-alpha. The isolation property Phase 2a delivers is enough for the current threat model. Revisit if and only if inter-service filesystem isolation becomes a binding constraint.

### Adopt SOPS + age for encrypted-at-rest secrets

- **Pros**: No vendor, no subscription, encrypted secrets checked into the repo with git-based audit trail. Cleanest "tier-above-GH-Actions" option with no third-party dependency.
- **Cons**: Introduces a new tool (age, sops) and a key-management workflow on the droplet (`~/.config/sops/age/keys.txt` — still on-disk, still host-root readable). Real cognitive surface area. Provides no meaningful advantage over GH Actions secrets for the current threat model.
- **Why rejected for now**: The marginal benefit over GH Actions secrets doesn't justify the cognitive tax at pre-alpha. Revisit if the "GH secret → PM2 env at deploy time" flow from Phase 2b proves unergonomic, or if encrypted-at-rest provenance in git becomes a requirement.

### Adopt Doppler, Infisical, 1Password Secrets Automation, or similar SaaS secret manager

- **Pros**: Clean fetch-at-boot model, rotation UIs, audit logs, free tiers exist for small projects. Industry-standard pattern once team scale justifies it.
- **Cons**: New vendor account, new network dependency at deploy time, trust surface expands to include the vendor's security posture. Adds a moving part the project owner does not already use and does not have time to operate.
- **Why rejected for now**: Overkill for pre-alpha with no existing investment in any of these tools. 1Password Secrets Automation would be the friendliest upgrade **if** the owner were already a 1Password user; they are not. Revisit if team size grows or if secrets management becomes a first-class operational concern.

### HashiCorp Vault or cloud KMS

- **Pros**: Real envelope encryption, short-lived tokens, fine-grained policies. The "correct" answer at enterprise scale.
- **Cons**: Running Vault is a second job. Cloud KMS requires committing to a specific cloud (AWS/GCP/Azure), which the project is not on. Setup cost vastly exceeds pre-alpha benefit.
- **Why rejected**: Wrong scale. Not on the roadmap.

### Do nothing and revisit when there is a real threat

- **Pros**: Zero cost, zero focus drain, ship the semantic platform instead.
- **Cons**: Each phase's cost is low and bounded **now**. Post-incident hardening is always more expensive and more urgent than preemptive hardening, and the "attention cost" argument weakens as the project gets more complex. There is also no credible path where Phase 1's acceptance criteria (no source on prod, build in CI) become harder to implement later than they are today — the work only grows.
- **Why rejected**: Asymmetric. Low cost now, high cost later, and the scoping in this ADR has been disciplined enough to stay within pre-alpha's tolerance for infrastructure work. Doing Phases 1 and 2 now is cheap insurance.

## Lessons Learned

1. **Phase boundaries should be drawn by risk, not by technology.** The temptation was to group Phase 2 as "the secrets issue" and call it one ticket. Splitting it by risk (architectural refactor vs. delivery-path change) produces two clean issues where the first delivers real value even if the second never ships.
2. **Attention is a first-order constraint in pre-alpha, not a nice-to-have.** ADR-020 was right to reject containers for focus reasons, and this ADR inherits that principle as a binding rule when evaluating every alternative. "Is this a distraction from building the semantic platform?" is a valid rejection criterion.
3. **"Do nothing" is a serious option worth evaluating explicitly.** It got rejected here, but only after weighing it against each phase's cost. Writing it down as an alternative forces the cost/benefit to be concrete.
4. **Cleanup decisions can mask strategic decisions.** #443 was labelled `cleanup` but the underlying driver was focus economics. Future ADRs should surface that kind of reasoning when it applies, so the `cleanup` label doesn't hide a strategic tradeoff.

## Future Considerations

1. **Re-evaluate Phase 3 (envelope encryption + off-box logic) once there is real data or a real threat model.** The right trigger is "someone other than the author uses the system" or "Phase 1/2 land and stabilize and there's bandwidth for bigger work."
2. **Pin GitHub Actions to commit SHAs.** Phase 2b concentrates supply-chain risk in the deploy workflow. Action pinning closes the obvious hole and is small enough to be a follow-up issue after Phase 2b.
3. **Revisit backup hardening before enabling DO automated backups.** Automated droplet backups are unencrypted at rest. Enabling them undoes part of Phase 1 unless addressed first.
4. **Watch for PM2 resurrect/dump bite.** Phase 2b makes a decision about `~/.pm2/dump.pm2`; whichever way it goes, operational friction may surface later. Revisit if it does.
5. **If the deploy pipeline grows past the comfort zone of a shell script**, consider a small, vendor-free tool like [Kamal](https://kamal-deploy.org) or similar. Don't adopt it preemptively.

## References

- Discussion: #632 (defensive deployment)
- Phase 1 issue: #675 (artifact-only deploy, source scrub)
- Phase 2a issue: #676 (per-service env split)
- Phase 2b issue: #677 (secrets to GH Actions, remove `.env.stage`)
- Prior deployment decision: ADR-020 (PM2 + rsync CD, database-only Docker)
- Prior containerization decisions: ADR-002 (PM2 unified backend), ADR-003 (revert to individual containers)
- Archived cleanup scratchpad that informed this ADR's understanding of ADR-020's motivations: `docs/dev/cc-archive/202602041925-443-remove-service-containerization/SCRATCHPAD_443.md`

## Decision

Systema Relica will preemptively harden its production deployment in three phases: (1) build in CI and ship an artifact-only tarball to the droplet with source and dev toolchain removed; (2a) split `ecosystem.config.js` env blocks per-service so no service inherits another's secrets; (2b) move runtime secrets from `.env.stage` on the droplet to GitHub Actions secrets injected at PM2 start time. Phase 3 (envelope encryption, off-box high-value logic) is deferred until the threat model justifies it. Re-containerization, new secret-management vendors, and backup hardening are explicit non-actions for the current phase. All work is constrained to the production path — the dev loop remains untouched.
