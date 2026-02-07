# 🔀 Extend GEL Parser with Boolean OR Operations (| and ||) - #133

## Issue Details
- **Linear URL**: https://linear.app/systema-relica/issue/RLC-133/extend-gel-parser-with-boolean-or-operations-or-and-oror
- **Status**: Todo
- **Priority**: Medium-High
- **Labels**: None
- **GitHub Issue**: #186

## Description

Extend the GEL (Gellish Expression Language) parser to support boolean OR operations using single pipe (`|`) and double pipe (`||`) notation, building on the comprehensive parser foundation established in PR #185 (RLC-132).

Following the successful implementation of the core GEL parser (RLC-132), we now need to implement the boolean OR operations as specified in the full GEL specification. This feature enables complex queries with alternative conditions and multi-statement logic.

## Background Context

✅ **Completed in RLC-132**:
- Phase 1: Basic Facts (UID-only, with names, mixed notation)
- Phase 2: Queries (?, placeholders)
- Phase 3: Metadata (@INTENTION, etc)
- Phase 4: Numbered placeholders (N.?)
- Phase 5: Roles (entity:role syntax including complex role UIDs)

❌ **Missing**: Boolean OR operations (`|` and `||`)

## Requirements

### 1. Single Pipe OR (`|`) - Statement-level OR
Support OR conditions between individual statements:
```gel
# Inline OR
101.Pump A > ? > 201.Impeller | 201.Impeller > ? > 101.Pump A

# End-of-line OR (equivalent)
101.Pump A > ? > 201.Impeller | 
201.Impeller > ? > 101.Pump A

# Multiple OR conditions
101.Pump A > 1731.color > "red" | 
101.Pump A > 1731.color > "blue" | 
101.Pump A > 1731.color > "green"
```

### 2. Double Pipe OR (`||`) - Block-level OR
Support OR conditions between blocks of statements:
```gel
# Find pumps that either have bearings as parts OR use bearings
101.Pump A > 1190.has as part > 1.?
1.? > 5935.is classified as > 40043.bearing
||
101.Pump A > 1191.uses > 1.?
1.? > 5935.is classified as > 40043.bearing
```

### 3. Operator Precedence
Implement correct precedence (highest to lowest):
1. Implicit AND between adjacent lines
2. `|` (OR between statements)
3. `||` (OR between blocks)

## Branch Strategy
- **Base branch**: develop-ts
- **Feature branch**: feature/rlc-133-extend-gel-parser-with-boolean-or-operations-and
- **Current branch**: feature/rlc-133-extend-gel-parser-with-boolean-or-operations-and ✅

## Precision Implementation Checklist

- [ ] **Phase 1: Analysis & Design**
  - [x] Review existing GEL parser implementation
  - [x] Analyze current grammar structure and semantic actions
  - [ ] Design new grammar rules for OR operations
  - [ ] Define return type strategy for logical operations
  - [ ] Plan precedence and associativity rules

- [ ] **Phase 2: Grammar Extension**
  - [ ] Update Ohm.js grammar to support `|` and `||` operators
  - [ ] Implement proper precedence and associativity
  - [ ] Add semantic actions for OR operations
  - [ ] Test grammar with simple OR cases

- [ ] **Phase 3: Parser Logic Updates**
  - [ ] Decide on return type approach (structured vs flattened)
  - [ ] Update parser class to handle OR operations
  - [ ] Maintain metadata state across OR operations
  - [ ] Implement logical structure handling

- [ ] **Phase 4: Comprehensive Testing**
  - [ ] Add test cases for single pipe OR operations
  - [ ] Add test cases for double pipe OR operations
  - [ ] Test operator precedence scenarios
  - [ ] Test complex nested OR expressions
  - [ ] Test edge cases (empty blocks, metadata across blocks)
  - [ ] Verify backward compatibility with existing tests

- [ ] **Phase 5: Integration & Performance**
  - [ ] Ensure compatibility with existing parser consumers
  - [ ] Performance testing with complex OR expressions
  - [ ] Update type definitions if needed
  - [ ] Error handling for malformed OR syntax

- [ ] **Phase 6: Documentation & Cleanup**
  - [ ] Update parser documentation
  - [ ] Add usage examples for OR operations
  - [ ] Code review and cleanup
  - [ ] Final integration testing

## Technical Implementation Notes

### Current Parser Architecture Analysis

**File**: `packages/archivist/src/query/GellishParser2.ts`

**Current Grammar Structure**:
```
Document = (MetadataLine | Statement)*
Statement = (Entity | EntityCone) ">" (Entity | EntityCone) ">" (Entity | EntityCone)
```

**Current Return Type**: `Fact[]` - Simple array of facts

**Key Classes/Functions**:
- `GellishParser` class with `parse(queryString: string): Fact[]` method
- `parseGellish(input)` helper function
- Semantic actions in `s.addOperation('interpret', {...})`

### Proposed Grammar Changes

**New Hierarchical Structure**:
```
Document → Block ('||' Block)*
Block → StatementGroup ('|' StatementGroup)*
StatementGroup → (MetadataLine | Statement)+
Statement → (Entity | EntityCone) ">" (Entity | EntityCone) ">" (Entity | EntityCone)
```

### Return Type Decision

**Decision**: Extend return type to support logical structure while maintaining backward compatibility.

**Option A - Structured Approach** (Recommended):
```typescript
interface QueryResult {
  type: 'facts' | 'or_blocks' | 'or_statements';
  content: Fact[] | QueryResult[];
}
```

**Option B - Enhanced Fact Array** (Simpler):
```typescript
interface Fact {
  // ... existing fields
  or_group_id?: string;
  or_block_id?: string;
}
```

### Test Cases to Implement

1. **Basic OR Operations**
   - Simple statement OR: `101 > 1190 > 201 | 102 > 1190 > 202`
   - Block OR with multiple statements

2. **Complex Nested OR**
   - Mixed operators with proper precedence
   - OR with metadata changes across blocks

3. **Edge Cases**
   - OR with placeholder references spanning blocks
   - Empty blocks and statements
   - Malformed OR syntax

## Work Log

### Phase 1: Analysis & Design

**✅ Task: Design new grammar rules for OR operations** (COMPLETED)

**Grammar Design Decision**:
Implemented hierarchical structure with correct precedence:

```
Document = Block ("||" Block)*           // Highest level: blocks separated by ||
Block = StatementGroup ("|" StatementGroup)*  // Statement groups separated by |  
StatementGroup = (MetadataLine | Statement)+  // Adjacent statements (implicit AND)
Statement = (Entity | EntityCone) ">" (Entity | EntityCone) ">" (Entity | EntityCone)
```

**Precedence (highest to lowest)**:
1. **Implicit AND** (adjacent lines within StatementGroup) - **highest**
2. **Single pipe `|`** (between StatementGroups) - **medium** 
3. **Double pipe `||`** (between Blocks) - **lowest**

**✅ Task: Define return type strategy for logical operations** (COMPLETED)

**🎯 ARCHITECTURAL DECISION FROM LINEAR COMMENTS**: 

**Option A - Recursive QueryResult Structure** (SELECTED):

```typescript
interface QueryResult {
  type: 'facts' | 'or_blocks' | 'or_statements';
  content: Fact[] | QueryResult[];
}
```

**Key Points from Decision**:
- **Breaking Change**: `parse(input): Fact[]` → `parse(input): QueryResult`
- **Rationale**: Structural honesty, controlled consumer base, clean pipeline integration
- **No backward compatibility layer needed** - parser integration was already broken
- **Natural mapping**: OR blocks → Cypher UNION, OR statements → Cypher OR clauses
- **Type-driven development** with recursive handling

**✅ Task: Plan precedence and associativity rules** (COMPLETED)

**Precedence Rules Finalized**: Implicit AND > `|` > `||` as designed in grammar structure.

### Phase 2: Grammar Extension

**✅ Task: Update Ohm.js grammar to support | and || operators** (COMPLETED)

**Grammar Implementation**:
- Updated grammar with hierarchical structure: `Document → Block → StatementGroup → Statement`
- Added support for `||` (block-level OR) and `|` (statement-level OR)
- Implemented semantic actions for new grammar rules
- Updated parser to return `QueryResult` instead of `Fact[]`
- Added fact UID generation and metadata handling

**Key Changes**:
- New `QueryResult` interface with recursive structure
- Grammar supports precedence: AND (implicit) > `|` > `||`
- Breaking change implemented as per Linear decision
- All compilation passes ✅

## Questions/Blockers

1. ~~**Return Type Strategy**: Should we maintain `Fact[]` return type for backward compatibility or introduce a new structured return type?~~ ✅ **RESOLVED**: Using Option A - Recursive QueryResult Structure
2. **Metadata Handling**: How should metadata (@INTENTION, etc.) behave across OR operations?
3. **Performance**: What's acceptable performance for complex OR expressions with many alternatives?

## Related Files

- `packages/archivist/src/query/GellishParser2.ts` - Main parser implementation
- `packages/archivist/src/query/GellishParser2.spec.ts` - Test suite  
- `packages/types/src/index.ts` - Type definitions (may need updates)

## Dependencies

- **Builds on**: RLC-132 (completed GEL parser foundation) ✅
- **Enables**: Advanced query capabilities for modelling interfaces
- **Supports**: RLC-125 epic (form-based modelling interface restoration)

---

**Ready to begin implementation with Phase 1: Analysis & Design**