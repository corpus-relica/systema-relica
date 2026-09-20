# Graph-layout epic integration evidence — #1027

Validated against epic head `0dd7ece8f719cdcab338beb28ffd6f853d931390` on
`issue/1027-epic-integration-validation`, 2026-09-08 (local date).
The validation code/docs are uncommitted at this report's initial handoff.

**The automated and synthetic-renderer checks pass; authenticated end-to-end
acceptance remains incomplete.** The available in-app Viewfinder session has no
access token. Portal is reachable, and unauthenticated metadata access returns
401, but these do not establish a successful credentialed Portal → Archivist →
Viewfinder interaction. User sign-in was requested while independent work continued.

## Acceptance matrix

| Area | Evidence obtained | Remaining acceptance work |
| --- | --- | --- |
| Collection-scoped metadata | Portal HTTP/scope tests, client/contract tests, real connection-local PostgreSQL fixture: all roots, kinds, individuals, qualifications, nested categories, hidden ancestry, empty scope and batching | Successful live authenticated requests with representative visible entities and differing users; observe actual host network/fact membership |
| Menus/load/unload | New tests use real host individual/kind menus, unload hook, FactDataStore and graph reconciliation; both layouts retain shared endpoints and remove orphans, route × callback by UID, send explicit cone actions and retrieve subtype choices | Real Portal/Aperture delivery, subtype/classified dialog submission, cone results and actual mouse picking/× clicking in authenticated Viewfinder |
| Fact edits and palette | Host store rename, same-count endpoint/type edits, self-loop↔binary changes, selection preservation, late palette mutation; existing graph/raycast regressions | Full live editing/picking/menu matrix on disposable data in both layouts |
| Lifecycle/camera | Existing independent-user/canvas/checkpoint/late-response/reduced-motion/transition/camera tests; native WebGL full-stack fit and rapid switches preserve selected UID1 and 217 facts with one metadata batch; clean fixture console | Authenticated logout/environment/navigation flows, actual drag/wheel interruption and selection-panel resize |
| Third strategy | Existing App test registers `fixture`, changes coordinates and node/edge formatting, reconciles updated facts and disposes without host-loading changes; renderer tests consume generic output | No new production extension mechanism needed; App test stubs WebGL, so it is not itself pixel evidence |
| Performance/retention | Real solver/publication timings; real WebGL submissions/frame gaps; GC heap samples, repeated controller/view cycles, native idle/unmount frame counts | Full GPU duration and exact allocation traces were not measured; single browser windows are observations, not statistical guarantees |
| Build/review checks | Full build, focused suites, read-only changed-test lint and diff checks pass; type and broader failures recorded below | Repository-wide checks are not green |
| Architecture | Specification updated to implemented API/lifetimes, final cross-plane forces/defaults and deferred work | User may choose further ergonomic work separately |
| Integration/roll-up | #1022–#1026 merged into epic, fixed-origin diff and child table below | #1027 still needs live acceptance; roll-up/discard is the user's decision |

The focused host runner now uses ts-jest's explicit transpilation mode so these
integration tests execute the real legacy FactDataStore rather than replacing it
with a test double. Production type-check remains a separate required check;
existing FactDataStore/menu type diagnostics have not been silently claimed fixed.
The new test is excluded from the production host compilation like the existing
focused suites. Existing MUI className warnings from IndividualContextMenu remain.

## Performance methodology and results

Run [the checked-in tools](../scripts/README.md). CPU comparisons pin the original
pre-epic source at `6ad8403b406fb638694c61cb716fc28f79332721`; current runtime source
is the integrated epic head above. Node v22.11.0, Intel Core i9-14900K. Identical
seeded topology and installed dependencies; two warmups and five measured CPU runs.
Final CPU run was made after builds/tests and active browser measurements finished.

Each step includes actual solver and position publication (current code uses the
real LayoutOutput). It excludes the controller, React and GPU. The first 60 steps
cannot count as settled, followed by 30 consecutive stable verdicts; 1800 steps
is a budget, not convergence. Full raw runs, heap deltas and environment details:
[cpu-and-retention.json](validation-1027/cpu-and-retention.json).

| Nodes | Variant | Setup median ms | Step median ms | Step p95 ms (median across runs) | End state |
| --- | --- | ---: | ---: | ---: | --- |
| 24 | before-sphere | 0.675 | 0.016 | 0.038 | stable |
| 24 | after-sphere | 0.353 | 0.008 | 0.012 | stable |
| 24 | after-planes | 2.289 | 0.008 | 0.009 | stable |
| 113 | before-sphere | 1.434 | 0.088 | 0.099 | budget |
| 113 | after-sphere | 0.940 | 0.063 | 0.071 | budget |
| 113 | after-planes | 2.448 | 0.043 | 0.049 | budget |
| 1000 | before-sphere | 5.222 | 1.328 | 1.699 | budget |
| 1000 | after-sphere | 3.753 | 1.142 | 1.508 | budget |
| 1000 | after-planes | 5.493 | 0.882 | 1.018 | budget |

The current sphere's solver/publication cost is lower in these samples. The new
planes have no pre-epic equivalent. Both sphere versions and planes exhaust the
budget on the 113/1000-node fixture; the experiment does not establish convergence
for those graphs. Every sampled final coordinate is finite; plane positions satisfy
fixed category Y and the circular bound.

Browser: Chrome 152, 1280×720 viewport, DPR1, 1000×650 graph container, Vite dev
mode. Each row is one ten-second active window after initial compilation/font
loading. A cloned render camera gives both versions the same full-scene frustum;
native billboard orientation, fog, formatting and solved arrangements still differ.
See [browser.json](validation-1027/browser.json) for exact timings and configuration.

| Fixture | Rendered frames/sec observed | Submission CPU median ms | Submission CPU p95 ms | Render-gap p95 ms | Last draw calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| fixed-before-113 | 60.0 | 1.7 | 3.0 | 17.4 | 230 |
| fixed-after-113 | 60.0 | 2.3 | 5.2 | 17.9 | 266 |
| fixed-before-1000 | 57.0 | 13.2 | 16.3 | 21.1 | 2003 |
| fixed-after-1000 | 56.5 | 13.8 | 15.7 | 19.8 | 2336 |
| fixed-planes-1000 | 54.4 | 14.3 | 16.7 | 20.7 | 2344 |

Submission duration times actual `gl.render`, not GPU completion or total
React/physics frame cost. Frame gaps come from actual render timestamps. The
outlined individual treatment increases scene geometry/draws; binary links still
use their shared instanced path. These samples show roughly 54–57 rendered frames
per second at 1000 nodes, not a promised 60 FPS threshold. In this fixture rendering
submission is more expensive than the measured solver step; worker/dependency work
remains separate under #909. The old historical performance test that generates
numbers with a formula and Math.random was not used as evidence.

### Memory and idle behavior

CPU measurements include sampled heap peaks and GC-retained deltas over 20
construction/step/disposal cycles. Peaks are not precise allocation counts; JIT/GC
noise can make retained deltas negative. Baseline teardown explicitly clears its
solver/cache, so this does not prove the old global cache's app lifetime was safe.

The real current controller was additionally mounted/disposed 12 times at 113 and
1000 nodes, switching eight named/options layouts each time while retaining one
logical view. Maximum checkpoints: 3. Maximum saved position entries: 339 / 3000.
After pause/disposal: zero pending scheduler callbacks and no attached old lease.
At 1000 nodes, post-GC heap changed by 14,792 bytes from cycle3 to cycle12;
clearing the view then reduced heap from 9,238,320 to 8,691,032 bytes.
The noisy samples support bounded retained state in this run, not a universal
memory-byte ceiling or proof of no browser/GPU leaks.

Actual native WebGL idle checks rendered **zero frames over three seconds** after
113-node planes reached `budget`, and again after graph unmount (`mounted: 0`).
On the settled native 24-node sphere, focus-only camera motion produced 54 renders
within a three-second observation (submission median 0.5ms, p95 1.5ms), with
physics still `stable`; the following three-second window rendered zero frames.
Switching that fixture to planes produced 165 renders in three seconds (submission
median 0.9ms, p95 1.7ms). That window includes the transition and resumed physics,
which was still `running`; it is not an isolated transition CPU measurement.

Browser `performance.memory` readings are preserved as unforced observations and
are not used to claim a before/after retained-memory improvement.

## UI evidence

Synthetic 113-node / 217-fact fixture using the actual GraphRenderer, native camera
and metadata resolver fixture. It includes all category labels, kind/individual
styling and crossing facts; it does not claim authenticated Portal coverage.
Plane switching retained selection and did not change metadata batch/fact counts.

![Native spherical fixture](validation-1027/sphere.png)

![Native quintessential fixture with retained selection](validation-1027/planes.png)

Detailed labels require zoom at full-stack fit. Further taxonomy/nature arrangement,
plane proportions and menu ergonomics are future choices. The fixed-camera timing
mode is deliberately unsuitable for picking tests; native mode is used above.

## Verification commands and limits

| Command/check | Result |
| --- | --- |
| `yarn build` | PASS, 54.23s; graph declarations/library and host included |
| `yarn workspace @relica/3d-graph-ui test:cov --runInBand` | PASS, 79 tests /12 suites; 78.95% statements /80.44% lines |
| `yarn workspace @relica/viewfinder test:metadata --runInBand` | PASS, 9 tests /4 suites, including three new host-action cases |
| Portal entities tests (exact command below) | PASS, 11 tests /1 suite |
| `ENTITY_METADATA_PG_TEST=1 yarn workspace @relica/archivist test --runInBand --testPathPattern=entity-metadata` | PASS, 8 tests /2 suites; PostgreSQL tests actually enabled, using a connection-local TEMP facts table |
| `yarn workspace @relica/websocket-contracts test --runInBand --testPathPattern=entity-metadata` | PASS, 10 tests /1 suite |
| websocket-clients test run | PASS, 25 tests /4 suites; see runner note below |
| `yarn workspace @relica/viewfinder type-check` | 216 diagnostics, same normalized messages as #1026; no additions/removals, not type-clean |
| Changed test ESLint `--no-fix`; script `node --check`; `git diff --check` | PASS |
| `yarn lint --no-fix` | Stops in unchanged Aperture: 97 errors /83 warnings |
| `yarn test:cov` | Stops in Archivist: 7 failed,64 passed,1 skipped suites; 18 failed,907 passed,4 skipped tests |
| Live metadata POST without authentication | 401, expected; successful authenticated path still unverified |

Portal command:

```sh
yarn workspace @relica/portal test --runInBand --testPathPattern='entities.controller|entities.service'
```

Jest versions differ: the first contracts/client command used plural
`--testPathPatterns=entity-metadata`, which these installed runners did not filter.
The broader contracts run reported 2 failed suites /1 failed test,126 passed tests
(including unrelated gateway/shared-module failures). The corrected singular
contracts command above passed. The client command ran all four suites and passed;
it also emitted an unrelated Prism connection warning. Do not report the accidental
broad contracts run as a clean full-workspace result.

Full root failures were not all reproduced on a clean baseline database; counts
vary across sessions. No unrelated backend repair is included. Raw command logs
are retained in `/tmp/1027-*.log` and summarized in the scratchpad for archival.
The type comparison uses the same workspace-local compiler and normalized messages
against the #1026 archive, not a counts-only claim. Test coverage/measurements are
historical evidence, not proof of every unperformed acceptance step.

## Integrated scope and decision boundary

The pre-#1027 epic diff from pinned origin contains 79 files,7330 insertions and
1296 deletions. #1027 adds verification tests/tooling/results and reconciles docs;
it does not change runtime layout forces, metadata APIs or user loading semantics.

| Issue | Merged PR | Epic merge SHA |
| --- | --- | --- |
| #1022 metadata API | [#1028](https://github.com/corpus-relica/systema-relica/pull/1028) | f87236cd |
| #1023 resolver/individual styling | [#1029](https://github.com/corpus-relica/systema-relica/pull/1029) | 9d28556f |
| #1024 strategy/controller | [#1030](https://github.com/corpus-relica/systema-relica/pull/1030) | f2c54e7d |
| #1025 eight planes | [#1031](https://github.com/corpus-relica/systema-relica/pull/1031) | 8596efc5 |
| #1026 transitions/camera/force/palette refinements | [#1032](https://github.com/corpus-relica/systema-relica/pull/1032) | 0dd7ece8 |

All five PRs were verified merged into `epic/graph-layout-strategies`; develop-ts
has not received them. The API migration removes graph category-cone injection in
favor of the injected batched resolver and adds optional named layout/viewState
props. Portal adds the scoped batch metadata endpoint; no database schema migration
or dependency upgrade is introduced by this epic.

Before a roll-up decision, finish the pending authenticated rows above using a
disposable test environment/data set. Preserve the user's existing graph while
checking loads/unloads and real editing. Record visible scope, before/after fact
UID sets, requests/events, picking and disposal observations, and restore the fixture.
No request is made here to merge the epic or delete branches. #1027's own PR targets
the epic; acceptance/discard remains the user's explicit decision.
