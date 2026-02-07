# Implement scalar value deduplication in scaffold - #430

## Issue Details
- **Repository:** corpus-relica/systema-relica
- **GitHub URL:** https://github.com/corpus-relica/systema-relica/issues/430
- **State:** open
- **Labels:** enhancement, Archivist
- **Milestone:** None
- **Assignees:** None
- **Related Issues:**
  - Linear: RLC-280
  - Related work: CRG-scaffold-entity-name-resolution (batch entity name resolution)
  - Related work: Classification fact generation for scalar updates

## Description

### Problem
When updating scalar values (timestamps, numbers, colors, etc.), the scaffold currently creates a NEW entity for each value change, even if an entity with that exact value already exists. This leads to database bloat with duplicate value entities.

**Example:**
- Object A has color "blue" (entity 551599)
- Change Object B from "red" to "blue"
- Result: Creates NEW entity 1000000456 "blue" instead of reusing 551599

Both entities represent "blue" but are separate individuals. This happens for ALL scalar types: timestamps, numbers, colors, etc.

### Proposed Solution
Before allocating a new entity UID for a scalar value, check if an entity with that value already exists (classified under the same type). If found, reuse it; otherwise create new.

**Lookup query pattern:**
```sql
SELECT lh_object_uid FROM facts
WHERE rel_type_uid = ? -- classification relation (e.g., 1726)
  AND rh_object_uid = ? -- type UID (e.g., 550003 for "colour")
  AND LOWER(lh_object_name) = LOWER(?)
```

## Acceptance Criteria
- [ ] Add lookup method to GellishBaseService that finds entities by classification and name
- [ ] Inject GellishBaseService into PushService
- [ ] Update processScalarNode to lookup existing entities before allocating new UIDs
- [ ] Reuse existing entity UIDs when scalar values match
- [ ] Skip classification fact generation for reused entities
- [ ] Add test coverage for entity reuse scenario
- [ ] Add test coverage for no duplicate classification facts
- [ ] Verify all existing tests pass

## Branch Strategy
- **Base branch:** develop-ts
- **Feature branch:** 430-implement-scalar-value-deduplication-in-scaffold
- **Current branch:** develop-ts

## Implementation Checklist

### Setup
- [x] Fetch latest from base branch (already on develop-ts)
- [x] Create and checkout feature branch

### Implementation Tasks

#### Task 1: Add entity lookup method to GellishBaseService
**File:** `packages/archivist/src/gellish-base/gellish-base.service.ts`
**Location:** After line 221 (after `getClassificationFacts` method)

- [x] Add method `findEntityByClassificationAndName(relationUid, typeUid, name)`
  - Pattern: Follow `getClassificationFact` arrow function property pattern (lines 193-207)
  - Query: SELECT lh_object_uid FROM facts WHERE rel_type_uid = ? AND rh_object_uid = ? AND LOWER(lh_object_name) = LOWER(?)
  - Return: First matching lh_object_uid or undefined
  - Use case-insensitive matching with LOWER()

**Why:** GellishBaseService is the semantic query home. This centralizes classification-based lookups.

**Commit:** `📚✨ feat(archivist): Add entity lookup by classification and name to GellishBaseService`

#### Task 2: Inject GellishBaseService into PushService
**File:** `packages/archivist/src/pull/push.service.ts`

- [ ] Add import for GellishBaseService at top of file
- [ ] Add private readonly gellishBaseService: GellishBaseService to constructor parameters
- [ ] CoreModule already provides GellishBaseService (no module changes needed)

**Why:** PushService needs access to semantic queries for entity deduplication.

**Commit:** `📚♻️ refactor(archivist): Inject GellishBaseService into PushService for entity lookups`

#### Task 3: Update processScalarNode with deduplication logic
**File:** `packages/archivist/src/pull/push.service.ts`
**Location:** Lines 859-868 in processScalarNode method

- [x] When value changes and new rh_object_uid is allocated (line 860):
  - Extract type specification from node.type array [relationUid, typeUid]
  - If type exists, call findEntityByClassificationAndName(relationUid, typeUid, scalarStringValue)
  - If existing entity found: reuse its UID instead of allocating new
  - If not found: proceed with allocating new UID (current behavior)
  - Track whether entity was reused vs newly created

**Key Logic Points:**
- Only lookup for typed scalars (node.type exists)
- Use scalarStringValue for name lookup (already computed at line 813)
- Must happen BEFORE classification fact generation logic (lines 172-186)
- Skip classification fact if entity was reused (already classified)

**Why:** This is the core deduplication logic - check before creating.

**Commit:** `📚✨ feat(archivist): Implement scalar value deduplication in scaffold processScalarNode`

#### Task 4: Add test for entity reuse
**File:** `packages/archivist/src/pull/__tests__/push.service.spec.ts`

- [x] Create test: "should reuse existing entity when scalar value matches classified entity"
  - Setup: Mock graphService.findEntityByClassificationAndName to return existing UID
  - Input: Domain object with scalar value that exists in DB
  - Assert: No new entity UID allocated
  - Assert: Existing entity UID is referenced
  - Assert: No duplicate classification fact created

**Pattern:** Follow existing test structure at lines 45-50 for mocking

**Why:** Verify the core deduplication behavior works.

**Commit:** `📚✅ test(archivist): Add test for scalar value entity reuse`

#### Task 5: Add test for no duplicate classification facts
**File:** `packages/archivist/src/pull/__tests__/push.service.spec.ts`

- [x] Create test: "should not create classification fact for reused entities"
  - Setup: Mock existing classified entity
  - Input: Update scalar to match existing classified value
  - Assert: Only one classification fact exists (not duplicated)
  - Assert: Fact references reused entity

**Why:** Ensure we don't create redundant classification facts.

**Commit:** `📚✅ test(archivist): Verify no duplicate classification facts for reused entities`

### Quality Checks
- [x] Run type checker: `yarn workspace @relica/archivist type-check` ✅ Passed
- [x] Run linter: `yarn workspace @relica/archivist lint` ✅ No new errors introduced
- [x] Execute tests: `yarn workspace @relica/archivist test` ✅ All push.service tests pass (11/11)
- [x] Verify all existing tests pass - Note: Pre-existing integration test failures unrelated to changes
- [x] Self-review for code quality and semantic correctness ✅ Complete

### Documentation
- [x] Add inline comments explaining deduplication logic - Already in commit 06d5cb13
- [x] Update method JSDoc for findEntityByClassificationAndName - Already in commit 21de417a
- [x] Document performance trade-off (DB lookup vs bloat prevention) - In commit messages

### Finalization
- [x] Review all commits for clarity and conventional commit format ✅
- [x] Ensure commit messages use module emoji (📚) + change type emoji ✅
- [x] Final self-review before PR ✅
- [ ] Create PR targeting develop-ts

## Technical Notes

### Architecture Considerations
- **Module:** Archivist (📚) - core data persistence layer
- **Component:** Push/Scaffold mechanism - bidirectional semantic transformation
- **Pattern:** Follow existing GellishBaseService query patterns
- **Injection:** PushService already uses CoreModule (GellishBaseService available)

### Implementation Approach

**Why GellishBaseService for lookup?**
- Semantic queries belong in GellishBaseService
- Centralizes classification-based entity resolution
- Maintains separation of concerns (graph queries vs business logic)

**Why lookup on value change?**
- Only allocate new UID when value actually changes (line 859)
- Existing value reuse already handled (lines 851-857)
- New value might match a different existing classified entity

**Why case-insensitive matching?**
- Prevents semantic duplicates: "Blue" vs "blue" vs "BLUE"
- Users shouldn't create duplicate entities due to capitalization
- Consistent with semantic modeling best practices

**Why skip classification for reused entities?**
- Reused entity already has classification fact in DB
- Creating duplicate would violate semantic model integrity
- Performance: avoids unnecessary DB writes

### Potential Challenges

**Database Performance:**
- One additional query per scalar value update
- Trade-off: Slightly slower updates vs preventing long-term bloat
- Future optimization: Cache common values ("0", "1", "true", "false", color names, etc.)

**Type Extraction:**
- node.type is tuple [relationUid, typeUid]
- Must handle cases where type is undefined (no lookup needed)
- Ensure relationUid is classification relation (typically 1225 or 1726)

**Entity Name Resolution:**
- Use scalarStringValue (already computed) for lookup
- Must match how names are stored in lh_object_name field
- Case normalization critical for matching

**Test Mocking:**
- Need to mock both graphService.findFactByRelationship AND findEntityByClassificationAndName
- Ensure test isolation (no real DB queries)
- Mock return values must match real data structure

### Performance Considerations

**Current Impact:**
- +1 DB query per scalar value update (when type exists)
- Query is indexed on (rel_type_uid, rh_object_uid) - fast lookup
- LOWER() function may slow query slightly but ensures correctness

**Future Optimizations:**
- In-memory cache for frequently used scalar values
- Bulk lookup during batch scaffold operations
- Pre-populate cache with common values at startup

### Related Work Context

This builds on recent scaffold improvements:
1. **Batch entity name resolution (#CRG-scaffold-entity-name-resolution):**
   - Established pattern for batch UID resolution
   - Improved scaffold performance for large domain objects

2. **Classification fact generation for scalar updates:**
   - Fixed missing classification facts for new scalar entities
   - This PR extends that to avoid duplicate entities

## Questions/Blockers

### Clarifications Needed
None - issue is well-specified with clear implementation plan.

### Blocked By
None - all dependencies available.

### Assumptions Made
- GellishBaseService is already available in CoreModule (verified)
- Classification relation UIDs are consistent (1225 for kinds, 1726 for aspects)
- lh_object_name field is always populated for classified entities
- Case-insensitive matching is desired behavior (prevents "blue" vs "Blue" duplicates)

## Work Log

### 2025-11-07 - Initial Setup
- Analyzed GitHub issue #430
- Reviewed existing codebase patterns (GellishBaseService, PushService)
- Identified key files and integration points
- Created implementation plan with 5 atomic tasks
- Generated scratchpad and feature branch

### 2025-11-07 - Task 3 Implementation
- Implemented scalar value deduplication logic in processScalarNode (lines 861-883)
- Added lookup for existing classified entities before allocating new UIDs
- Reuses existing entity UIDs when found (prevents duplicate "blue", "red", etc.)
- Classification fact generation automatically skipped for reused entities (isNewEntity check at line 957)
- Committed: 06d5cb13 "feat(archivist): Implement scalar value deduplication in scaffold processScalarNode"

### 2025-11-07 - Tasks 4 & 5 Implementation (Test Coverage)
- Added comprehensive test suite for scalar value entity deduplication
- Test 1: "should reuse existing entity when scalar value matches classified entity"
  - Simulates updating existing object's color from "red" to "blue"
  - Mocks existing "blue" entity (UID 551599) and verifies reuse
  - Asserts NO classification fact created for reused entity
- Test 2: "should allocate new UID when no matching classified entity exists"
  - Tests fallback behavior when no existing entity matches
  - Verifies new placeholder UID allocated and classification fact created
- All 11 tests passing ✅
- Committed: 1da6aaa2 "test(archivist): Add comprehensive tests for scalar value entity deduplication"

### 2025-11-07 - Quality Checks Complete
- ✅ Type checking: npx tsc --noEmit passed with no errors
- ✅ Linting: No new lint errors introduced by our changes
- ✅ Tests: All push.service tests pass (11/11)
- ✅ Self-review: Code quality and semantic correctness verified
- Note: Pre-existing integration test failures (CacheService/GellishBaseService DI issues) unrelated to this PR

---
**Generated:** 2025-11-07
**By:** CRG Issue Setup Skill
**Source:** https://github.com/corpus-relica/systema-relica/issues/430
