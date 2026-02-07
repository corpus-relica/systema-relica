# ADR-004: Recursive QueryResult Structure for GEL OR Operations

**Date**: 2025-07-26  
**Status**: Accepted  
**Context**: Implementation of Boolean OR operations in GEL Parser (RLC-133)  
**Decision**: Implement recursive QueryResult structure in parser rather than flat Fact[] with application-level composition

## Context

During implementation of Boolean OR operations for the GEL (Gellish Expression Language) parser, we faced a critical architectural decision: how to represent logical operations in the parser's return type.

**Problem**: The existing parser returned `Fact[]` - a simple array of facts. OR operations introduce logical structure that needs representation:

```gel
# Statement-level OR (|)
101.Pump A > 1731.color > "red" | 101.Pump A > 1731.color > "blue"

# Block-level OR (||)
101.Pump A > 1190.has as part > 1.?
1.? > 5935.is classified as > 40043.bearing
||
101.Pump A > 1191.uses > 1.?
1.? > 5935.is classified as > 40043.bearing
```

**Constraints**:
- Limited consumer base (primarily Archivist query builders)
- All consumers in same codebase - can be updated atomically
- NOT a general-purpose library
- Specialized component in GEL→Fact→Cypher pipeline

**Trigger**: Linear issue comment provided explicit architectural guidance favoring structural honesty over backward compatibility.

## Decision

**Implement recursive QueryResult structure within the parser**, replacing simple `Fact[]` return type with structured representation that preserves logical operations.

```typescript
interface QueryResult {
  type: 'facts' | 'or_blocks' | 'or_statements';
  content: Fact[] | QueryResult[];
}
```

**Breaking Change**: `parse(input): Fact[]` → `parse(input): QueryResult`

## Consequences

### Positive

1. **Structural Honesty**: Return type reflects actual complexity of OR operations
2. **Type-Driven Development**: TypeScript compiler enforces proper recursive handling
3. **Clean Pipeline Integration**: Natural mapping to Cypher queries (OR blocks → UNION, OR statements → OR clauses)
4. **Explicit Complexity**: Forces consumers to consciously handle logical structure
5. **Extensibility**: Pattern scales naturally for future logical operations (AND groups, NOT, etc.)
6. **Parser Semantics**: Grammar structure directly maps to return structure

### Negative

1. **Breaking Change**: All existing consumers must be updated
2. **Increased Complexity**: Consumer code must handle recursive structure
3. **Type Complexity**: More complex TypeScript types for consumers
4. **Learning Curve**: Developers must understand recursive QueryResult handling
5. **Processing Overhead**: Recursive structure requires more complex traversal

## Technical Analysis

### Grammar-to-Structure Mapping

The recursive structure directly mirrors the hierarchical grammar:

```
Document → Block ('||' Block)*           // or_blocks
Block → StatementGroup ('|' StatementGroup)*  // or_statements  
StatementGroup → (MetadataLine | Statement)+  // facts
```

### Example Transformations

**Simple Facts** (backward compatible):
```typescript
// Input: "101 > 1190 > 201"
// Output:
{
  type: 'facts',
  content: [{ lh_object_uid: 101, rel_type_uid: 1190, rh_object_uid: 201, ... }]
}
```

**Statement-level OR**:
```typescript
// Input: "101 > 1190 > 201 | 102 > 1190 > 202"
// Output:
{
  type: 'or_statements',
  content: [
    { type: 'facts', content: [{ lh_object_uid: 101, ... }] },
    { type: 'facts', content: [{ lh_object_uid: 102, ... }] }
  ]
}
```

**Complex Nested OR**:
```typescript
// Input: Complex mixed | and || operations
// Output: Deeply nested QueryResult structure preserving precedence
{
  type: 'or_blocks',
  content: [
    { type: 'or_statements', content: [...] },
    { type: 'or_statements', content: [...] }
  ]
}
```

### Performance Data

| Metric | Simple Facts | OR Statements (5) | OR Chain (50) | Change |
|--------|-------------|-------------------|---------------|--------|
| Parse Time | 0.47ms | 1.11ms | 6.68ms | ~14x linear |
| Structure Depth | 1 level | 3 levels | 3 levels | +2 levels |
| Memory Usage | Minimal | ~3x facts | ~50x facts | Linear growth |

### Consumer Integration Pattern

```typescript
function buildCypherFromStructure(result: QueryResult): string {
  switch (result.type) {
    case 'facts':
      return buildFactsQuery(result.content as Fact[]);
    case 'or_blocks':
      return buildORBlocksQuery(result.content as QueryResult[]); // UNION
    case 'or_statements': 
      return buildORStatementsQuery(result.content as QueryResult[]); // OR
  }
}
```

## Alternatives Considered

### Option A: Flat Fact[] with Metadata
- **Pros**: Backward compatible, simpler consumer code
- **Cons**: Hidden complexity, loses structural information, "magic" behaviors
- **Why rejected**: Doesn't preserve logical structure needed for proper Cypher generation

### Option B: Separate Parser Methods
- **Pros**: Backward compatibility for existing consumers
- **Cons**: API fragmentation, inconsistent behavior, doesn't solve core problem
- **Why rejected**: Avoids the problem rather than solving it

### Option C: Application-Level Composition
- **Pros**: Keeps parser simple, flexibility in composition
- **Cons**: Pushes complexity to every consumer, risk of inconsistent implementations
- **Why rejected**: Against structural honesty principle, harder to maintain correctness

## Lessons Learned

1. **Structural Honesty Over Compatibility**: When dealing with inherently complex logic, represent it honestly rather than hiding complexity
2. **Controlled Breaking Changes**: In systems with limited, known consumers, clean breaks are preferable to compatibility layers
3. **Grammar-Structure Alignment**: Parser return types should mirror grammar structure for maintainability
4. **Type-Driven Design**: Complex recursive types help catch integration errors at compile time
5. **Pipeline Thinking**: Consider the entire processing pipeline when designing intermediate representations

## Future Considerations

1. **Performance Monitoring**: Watch for performance issues with deeply nested OR operations
2. **Consumer Patterns**: Monitor how consumers handle the recursive structure - may need helper utilities
3. **Grammar Extensions**: Future logical operations (AND, NOT) should follow same recursive pattern
4. **Error Handling**: Ensure error messages remain clear for deeply nested structures
5. **Testing Complexity**: Recursive structures require more sophisticated test cases

## References

- [Linear Issue RLC-133](https://linear.app/systema-relica/issue/RLC-133/extend-gel-parser-with-boolean-or-operations-or-and-oror)
- [GitHub Issue #186](https://github.com/corpus-relica/systema-relica/issues/186)
- [Linear Decision Comment](https://linear.app/systema-relica/issue/RLC-133/extend-gel-parser-with-boolean-or-operations-or-and-oror#comment-592a5ac7-cbae-4339-a8ad-f17530081bbe)
- Implementation PR: `feature/rlc-133-extend-gel-parser-with-boolean-or-operations-and`
- Related: ADR-001 (WebSocket JSON Communication)

## Decision

**ACCEPTED**: Implement recursive QueryResult structure in GEL parser with breaking change to return type. All consumers will be updated to handle the new structure. The structural honesty and type safety benefits outweigh the compatibility costs in this controlled ecosystem.

**Action Items**:
- ✅ Parser implementation complete (23/23 tests passing)
- ✅ Consumer code stubbed for clean builds  
- 🔄 Consumer integration deferred to future sprint
- 📝 Update consumer integration guide when needed