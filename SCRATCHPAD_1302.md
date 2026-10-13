# Review where each graph method is mounted (stage D) - #1302

## Issue Details
- **Repository:** corpus-relica/systema-relica
- **GitHub URL:** https://github.com/corpus-relica/systema-relica/issues/1302
- **State:** open
- **Labels:** Archivist, search-ingestion-arc
- **Linear:** RLC-788
- **Related Issues:**
  - Parent: #956 (stage D, guided ingestion)
  - Split out of: #1298 (show → visual display unit, migration 019)
  - Precedent: #1271 (migration 017, method hygiene), #1266 (Submit's check on invokes; its sweep found the role mismatches)
  - Related: #1300 (`GET /method/list/:uid` double wrap), #1081 (seeded-method specs move to content checks)

## Description
A method's mount is the menu an agent sees for a kind. Many methods were mounted where it was convenient, and Relica's methods mix ones meant to last with ones made for a demo or a test. Review each mount and decide, per method: remount on the kind it's about; mint (or import) that kind; keep, with the reason written down; retire, for a dev-only method.

Full mount table (dev, 2026-10-12) is in the issue body.

## Acceptance Criteria
- [x] Each method has a decision: remount, mint, keep or retire (posted on the issue)
- [x] Decisions carried out with a migration and seeds, as in #1271/#1298
- [x] Each content check and `docs/METHOD_RUNTIME_API.md` row follows its method

## Evidence (planner, read-only on dev 2026-10-12)

Raw data in the session scratchpad: `methods.tsv` (mount dump), `parsed.json` (parsed DSL), roles/players SQL.

### Relations and who may play their roles
| Relation | Role 1 players | Role 2 players |
|---|---|---|
| 1388 temporal sequence | occurrence | occurrence |
| 1922 / 4671 / 4672 cause of begin/end | **occurrence only** (cause) | state (caused) |
| 2026 triggering | 1341 creation or termination (⊂ occurrence; 0 individuals, 0 facts) | 1341 |
| 4872 / 4871 in / within period | occurrence **and state** (009) | period |
| 1199 change of state | state | state |
| 5448 being in state | physical object | state |
| 1487 connection | **connection assembly 340022** | physical object |
| 4692 containment | physical object | physical object |
| 1190 part of whole | individual object | physical object |
| 5138 location | material | individual object |
| 5644 + involvements | **occurrence** (involver) | individual object |
| 4907 ownership | anything | anything |
| 1727 aspect possession | individual object 730067 | aspect |

### Mounts the roles don't support
- On state, but `self` must be an occurrence: `occursBefore`, `occursAfter` (1388), `causeBeginOf`, `causeEndOf` (4671/4672), `getEffects` (1922 read), `isTriggeringOf`, `isTriggeredBy` (2026, strictly 1341).
- On physical object, but `self` must be a connection assembly: `connect`, `getConnected` (1487). All 23 dev 1487 facts: doorway/archway → room.
- Stray physical-object wirings of `addInvolvement` (2000000498) / `removeInvolvement` (2000000500): the body treats `self` as the occurrence; no caller uses them; the occurrence wirings stay.
- Moving a method from state to occurrence removes it from pure states only (55 on dev); occurrences (187) keep everything on state. No Relica DSL calls the moved methods on a pure state.

### Everything else keeps (roles allow the mount)
Anchors, setOccurrence*, reanchor*, deadlines (4872/4871 legal on states since 009), transitions, state readers, intended subject, causedBy*/relateCause/getCauses/unrelateCause (caused end = state), the other physical-object methods, information, aspect, role, relation, period, point, date, communication, vehicle, social entity, visual display unit, individual object.

### Other findings
- Duplicate wirings (aspect ×4 on 730067 + 730044 + 790123, `create` ×3, `createKind` ×5): inert for menus (deduped by name); 3 content checks and one e2e look them up by exact mount.
- `getDescriptions` wiring 2000002523 stores 730000's name as "something" (a library synonym); seed 099 row 673 already says "anything" → UPDATE the live name only.
- `disconnect`, `removePart`, `takeOut`, `unrelateCause` are `deprecate: $factUid` with no relation check → follow-up issue, not a mount question.
- `MethodRegistry` ignores 2069 vs 1727 (kinds are offered instance methods and vice versa) → platform question, out of scope here.
- Cheeseburger set: 2 cheeseburger + 2 patty individuals (2026-07-01), in seed 099 (rows 638-641) and bak/100 (191-194); used by `cheeseburger-two-pass.e2e` and `seed-method-definitions.e2e`.
- City set: Sightcone `recordWeather` cron (off by default; last weather state 2026-07-24); seed 099 only; `city-methods.content.spec.ts`.

### Callers that depend on mounts
- NOUS importer menu (`packages_py/nous/src/services/importer/menu.py`): `occursBefore`, `addInvolvement` read their kind live; after the move they read "occurrence (193671)", already shown. No code change expected.
- `packages/archivist/src/method-runtime/resolution/__tests__/method-resolution.e2e.spec.ts:177-182` looks up `connect` on 730044 and silently SKIPS when not found → re-point if `connect` moves.
- `content-checks/ownership-methods.content.spec.ts:49-57` (ownership on anything; owner fixture is a PO kind).
- `content-checks/remove-exact-relation.content.spec.ts:49-50` (`removeInvolvement` on occurrence, `removeOwnership` on anything).
- `methods/__tests__/involvement-methods.e2e.spec.ts:285-312` "PO-side addInvolvement" case, looks stale already.
- Sightcone calls none of the candidate methods.

### Seed coordinates (1-based sheet rows of the wiring row)
| Method | 099 | bak/100 |
|---|---|---|
| occursAfter | 556 | 110 |
| causeBeginOf | 557 | 111 |
| causeEndOf | 558 | 112 |
| isTriggeringOf | 561 | 115 |
| isTriggeredBy | 562 | 116 |
| getEffects | 593 | 147 |
| occursBefore | 643 | absent |
| connect | 533 | 87 |
| getConnected | 574 | 128 |
| addInvolvement (PO wiring) | 566 | 120 |
| removeInvolvement (PO wiring) | 568 | 122 |
| owns / removeOwnership / getOwned / getOwner | 691 / 693 / 695 / 697 | absent |

Wiring fact UIDs: occursAfter 2000000488, causeBeginOf 2000000489, causeEndOf 2000000490, isTriggeringOf 2000000493, isTriggeredBy 2000000494, getEffects 2000000525, occursBefore 2000000574, connect 2000000465, getConnected 2000000506; ownership 2000002664 (owns), 2000002666 (removeOwnership), 2000002668 (getOwned), 2000002670 (getOwner).

## Branch Strategy
- **Base branch:** develop-ts
- **Feature branch:** 1302-review-method-mounts
- **Current branch:** develop-ts

## Implementation Checklist

### Setup
- [x] Fetch latest from develop-ts
- [x] Create and checkout feature branch

### Implementation Tasks
- [x] Post the decision table on #1302 (every method: remount / keep / retire, with the reason)
  - Why: "each method has a decision" is the first done-when item
- [x] Migration `db/migrations/020_method_mounts_review.sql` (idempotent, report SELECTs after COMMIT)
  - UPDATE wiring lh for the approved remounts, fact UIDs kept (template: 017, 019)
  - DELETE the PO wirings of `addInvolvement` / `removeInvolvement`
  - UPDATE wiring 2000002523's lh name to "anything"
  - retirements (if any): DELETE the 1225 + wiring facts and their `entity_embeddings` rows; data they wrote stays
  - rolled-back trial first (ctx `1271-…/archive/scripts/trial.sql` pattern), then apply on dev
  - Files: `db/migrations/020_method_mounts_review.sql`, `db/migrations/README.md`
- [x] Seed patch: `seed_xls/099` + `seed_xls_bak/100` (adapt ctx `1298-…/scripts/patch-seeds.cjs`: in-place LH cells, guarded on the old value, other-cells diff at the loader view); deleted rows (PO involvement wirings, retirements) need a row-shift-safe approach checked at the loader's read path
  - Files: the two seed workbooks; script in ctx `1302-review-method-mounts/scripts/`
- [x] Specs and content checks follow their methods
  - re-point `method-resolution.e2e.spec.ts:177-182` if `connect` moves
  - `ownership-methods.content.spec.ts` if ownership moves (owner fixture → social entity kind)
  - review `involvement-methods.e2e.spec.ts:285-312`
  - new `content-checks/method-mounts.content.spec.ts`: each moved method found on its new kind and not on the old one
- [x] Docs: `docs/METHOD_RUNTIME_API.md` (move the rows; fix stale involvement rows), migrations README section for 020
- [x] NOUS: run importer tests (`./venv/bin/python -m pytest` in `packages_py/nous`), re-read `USES` for `occursBefore` / `addInvolvement`
- [x] New issue: the method runtime treats 2069 (individuals) and 1727 (the kind) alike, so kind menus list individual methods and vice versa (verify against `method-registry.ts:44-70`, `method-runtime.service.ts:314-318, 399-420, 972-1005` first)
- [x] Follow-up issue: `disconnect` / `removePart` / `takeOut` / `unrelateCause` delete any fact UID without checking its relation

### Quality Checks
- [x] Audits: `docs/dev/fact-names.check.sql`, `modelling-expressions.check.sql` (0 rows)
- [x] `content:check:fast` (serial, `NODE_OPTIONS='--max-old-space-size=512'`)
- [x] Affected e2e specs one at a time (method-resolution, involvement-methods)
- [x] Live check as benson (user 36), dry runs: menus for a pure state, an occurrence, a doorway, a room, a person, a chair; each moved method once on its new kind
- [x] Prettier on changed specs

### Documentation
- [ ] PROJECT_LORE (at archive): extend the #1271 mount invariant — mount on the relation's role player; occurrence-only relations go on occurrence, not state

## Technical Notes

### Architecture Considerations
- Data only (graph facts + seeds + checks/docs); no Archivist code. `MethodRegistry` reads mounts per lookup, so no restart.
- Stage auto-deploys on merge, but migrations are applied by hand (scp + docker exec); 020 is independent of the deploy.

### Potential Challenges
- Seed row DELETION is riskier than #1298's in-place patch (row shift, temp mappings, `@{N}` tokens). Prefer re-pointing over deleting where a duplicate wiring is harmless.
- `method-resolution.e2e` skips silently when a lookup fails — a moved `connect` would turn it vacuous, not red.

## Questions/Blockers

### Clarifications Needed
- none

### Blocked By
- none

### Decisions Made
2026-10-12

**Q: Event-only methods offered on every state?**
**A:** Move all 7 to occurrence 193671: `occursBefore`, `occursAfter`, `causeBeginOf`, `causeEndOf`, `getEffects`, `isTriggeringOf`, `isTriggeredBy`.
**Rationale:** 1388 is occurrence-only on both sides; the cause side of 1922/4671/4672 is occurrence-only; events keep everything on state (occurrence ⊂ state). Ordering plain states (1199 change, 5815 succession) stays with #1191; granting states these roles would go against Gellish and pre-empt #1191. Triggering pair on occurrence rather than 1341 (no worse than today; narrow when used).

**Q: `connect` / `getConnected` on physical object?**
**A:** Move to connection assembly 340022. `getConnections` and `disconnect` stay on physical object.

**Q: Cheeseburger set?**
**A:** Keep as a shipped example (mounted on the kinds they're about).

**Q: Ownership on anything?**
**A:** `owns`, `getOwned`, `removeOwnership` → social entity 990157; `getOwner` stays on anything.

**Q: City / weather set?**
**A:** Keep.

**Q: Runtime ignores 2069 vs 1727 (kind "car" offered getDriver; Zephyr's car offered addSynonym)?**
**A:** File as its own issue; #1302 stays data-only.

**Plan approved** 2026-10-12.

**Also (no question needed):** delete the PO wirings of `addInvolvement`/`removeInvolvement` (occurrence ones stay); fix `getDescriptions` wiring's name to "anything"; duplicate aspect/create wirings stay (inert); file a follow-up for the four any-fact-UID deleters.

## Work Log

### 2026-10-12 - Session
- Branch `1302-review-method-mounts` from develop-ts (f021af36).
- Decisions posted on #1302 (comment 6136209268).
- Migration 020 (`db/migrations/020_method_mounts_review.sql`): rolled-back trial on dev (UPDATE 7/2/3, DELETE 2, UPDATE 1; 56,365 facts before and after), applied on dev (56,365 → 56,363), second run changes nothing. README entry.
- Seeds: ctx `1302-review-method-mounts/scripts/patch-seeds.cjs` (in-place LH cells; the 2 PO involvement wiring rows deleted, cells shifted up). 099: 12 moves + 2 rows removed; bak/100: 8 moves (no occursBefore, no ownership rows there) + 2 rows removed. `verify-loader-view.js` runs Prism's `xlsToCsv` over old and new: only those 12/8 moves and 2 removals. On a reseed the facts after the deleted rows get fact UIDs 2 lower; entity UIDs don't move (the deleted rows introduce no temps).
- Specs and checks:
  - new `content-checks/method-mounts.content.spec.ts` (7 tests: mounts, menus of a plain state / occurrence / doorway / chair / person, Submit's check on the moved methods' dry runs);
  - `ownership-methods` (owner and the lonely one are persons, plus a test that a plain object isn't offered owns) and `remove-exact-relation` (owner a person; removeOwnership required on social entity);
  - `method-resolution.e2e` looks `connect` up on 340022 (8/8, no skip);
  - `involvement-methods.e2e`: the two PO-side tests removed (they invoked the methods on a physical object, with params the bodies no longer take); 5/5.
- Baseline failures, not from 020 (bodies only, unaffected by mounts): `occurrence-write-methods.e2e` "creates a single 1388 fact…" expects the later occurrence on the LH, but occursAfter writes the predecessor first (1388 role 1); `temporal-read-methods.e2e` "returns period anchor…" expects getPoint to return a 4872 period, but getPoint queries `=4800` since #1015. Left alone (seeded-method specs, #1081).
- NOUS: `test_importer_prompt.py::test_the_menu_lists…` was failing on develop-ts since #1298 (build_menu also counts the methods' kinds as shown); expectation fixed. Importer tests 28/28.
- Docs: `METHOD_RUNTIME_API.md` rows moved (Occurrence gets the event methods + the real involvement rows; new Connection Assembly section; Social Entity gets the owner side; Anything gets getOwner).
- Audits: fact-names 0 rows, modelling-expressions 0 rows. `content:check:fast` 22/22 suites, 193 tests. Prettier clean.
- Live check as benson (ctx `scripts/live.py`): 12/12, nothing written (menus of state/occurrence/PO/doorway/person; occursBefore+causeEndOf, connect, owns dry-run ok and valid; occursBefore on a state, connect on a room, owns on an artefact → "No method").
- Filed #1304 (kind vs individual menus, 2069/1727) and #1305 (the four delete-any-fact-UID methods).

---
**Generated:** 2026-10-12
**By:** Issue Setup Skill
**Source:** https://github.com/corpus-relica/systema-relica/issues/1302
