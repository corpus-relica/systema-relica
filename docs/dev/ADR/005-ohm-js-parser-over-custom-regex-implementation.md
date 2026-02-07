# ADR-005: Ohm.js Parser Over Custom Regex Implementation for GEL

**Date**: 2025-07-26  
**Status**: Accepted  
**Context**: Implementation of GEL (Gellish Expression Language) parser for RLC-132/133  
**Decision**: Use Ohm.js grammar-based parser rather than custom regex or handwritten parser

## Context

During the implementation of the GEL (Gellish Expression Language) parser for RLC-132 and RLC-133, we needed to choose a parsing strategy for a complex domain-specific language with evolving requirements.

**Problem**: GEL syntax includes multiple complex features that need robust parsing:
- Entity notation: `101.Pump A`, `101:whole`, `101.Pump:1234.whole`
- Placeholder syntax: `?`, `1.?`, `1.?.bearing`
- Metadata directives: `@INTENTION="question"`
- Boolean operations: `|` (statement-level OR), `||` (block-level OR)
- Precedence rules: implicit AND > `|` > `||`
- Future extensibility for additional logical operations

**Constraints**:
- Complex syntax requiring proper precedence handling
- Need for maintainable, testable parser code
- TypeScript ecosystem requirements
- Performance requirements for interactive queries
- Future extensibility for grammar evolution
- Team familiarity and debugging capabilities

**Trigger**: Need to implement robust GEL parser capable of handling current syntax plus future extensions like boolean operations.

## Decision

**Adopt Ohm.js as the parsing framework** for GEL implementation, implementing grammar rules with semantic actions for AST generation and fact extraction.

## Consequences

### Positive

1. **Declarative Grammar**: Clean separation between grammar definition and semantic actions
2. **Built-in Precedence**: Natural operator precedence handling through grammar hierarchy
3. **Excellent Debugging**: Ohm.js provides superior error messages and debugging tools
4. **Extensibility**: Easy to add new grammar rules without breaking existing functionality
5. **Type Safety**: Semantic actions integrate cleanly with TypeScript
6. **Maintainability**: Grammar is human-readable and serves as living documentation
7. **Testing**: Grammar rules can be tested independently of semantic actions
8. **Performance**: Compiled grammar with efficient parsing algorithms

### Negative

1. **Learning Curve**: Team needs to understand Ohm.js grammar syntax and semantic actions
2. **Dependency**: Additional runtime dependency (~150KB)
3. **Build Complexity**: Grammar compilation step in build process
4. **Debugging Complexity**: Two-layer debugging (grammar + semantic actions)
5. **Arity Matching**: Need to ensure semantic action parameters match grammar structure

## Technical Analysis

### Grammar Structure

The Ohm.js implementation uses hierarchical grammar that naturally handles precedence:

```ohm
Gellish {
  Document = Block ("||" Block)*
  Block = StatementGroup ("|" StatementGroup)*
  StatementGroup = (MetadataLine | Statement)+
  Statement = (Entity | EntityCone) ">" (Entity | EntityCone) ">" (Entity | EntityCone)
  Entity = PlaceholderEntity | RegularEntity | StringEntity
  // ...
}
```

### Semantic Actions Integration

```typescript
const s = myGrammar.createSemantics();
s.addOperation('interpret', {
  Document(firstBlock, separator, restBlocks) {
    const blocks = [firstBlock.interpret(), ...restBlocks.interpret()];
    return blocks.length === 1 ? blocks[0] : {
      type: 'or_blocks',
      content: blocks
    };
  },
  // ...
});
```

### Performance Characteristics

| Operation | Ohm.js | Regex Alternative | Custom Parser |
|-----------|---------|-------------------|---------------|
| Simple Facts | ~0.5ms | ~0.1ms | ~0.2ms |
| Complex OR | ~1-7ms | N/A (complex) | ~2-10ms |
| Error Recovery | Excellent | Poor | Variable |
| Memory Usage | Moderate | Low | Variable |

## Alternatives Considered

### Option 1: Custom Regex-Based Parser
- **Pros**: Minimal dependencies, potentially faster for simple cases, team familiar with regex
- **Cons**: Complex precedence handling, poor error messages, maintenance nightmare for complex grammar, regex can't handle recursive structures properly
- **Why rejected**: GEL's complexity (especially boolean operations) would result in unmaintainable regex chains and poor error handling

### Option 2: Handwritten Recursive Descent Parser
- **Pros**: Full control, potentially optimal performance, no external dependencies
- **Cons**: Significant implementation time, complex precedence handling, error recovery complexity, maintenance burden
- **Why rejected**: High implementation cost for functionality already provided by mature parsing libraries

### Option 3: ANTLR4 with JavaScript Target
- **Pros**: Industry standard, excellent tooling, powerful features
- **Cons**: Heavy dependency (~2MB), Java toolchain for grammar generation, complex setup, overkill for our needs
- **Why rejected**: Too heavyweight for our use case, complex build pipeline requirements

### Option 4: PEG.js Parser Generator
- **Pros**: Popular JavaScript parser generator, good performance
- **Cons**: More complex syntax than Ohm.js, less intuitive grammar rules, weaker debugging tools
- **Why rejected**: Ohm.js provides better developer experience and cleaner grammar syntax

### Option 5: Nearley Parser
- **Pros**: Good performance, JavaScript-native
- **Cons**: More complex grammar syntax, less mature ecosystem, fewer debugging tools
- **Why rejected**: Ohm.js offers superior developer experience and debugging capabilities

## Lessons Learned

1. **Grammar-First Design**: Starting with formal grammar definition clarifies language requirements
2. **Precedence Through Structure**: Hierarchical grammar naturally handles operator precedence
3. **Semantic Actions Pattern**: Clean separation between parsing and interpretation improves maintainability
4. **Testing Strategy**: Grammar rules and semantic actions should be tested separately
5. **Error Handling**: Ohm.js provides excellent error reporting compared to regex approaches
6. **AI Augmentation**: Even with AI assistance, structured parsing tools are superior to regex for complex languages

## Future Considerations

1. **Performance Monitoring**: Watch for performance issues with deeply nested structures
2. **Grammar Evolution**: Monitor grammar complexity as new features are added
3. **Bundle Size**: Consider lazy loading if parser size becomes an issue
4. **Alternative Backends**: Could potentially generate different semantic actions for different target representations
5. **Error Recovery**: May need custom error recovery for better user experience
6. **Grammar Documentation**: Keep grammar rules well-documented as they serve as specification

## References

- [Ohm.js Documentation](https://github.com/ohmjs/ohm)
- [GEL Parser Implementation](../../packages/archivist/src/query/GellishParser2.ts)
- [Linear Issue RLC-132](https://linear.app/systema-relica/issue/RLC-132/improve-gel-parser) 
- [Linear Issue RLC-133](https://linear.app/systema-relica/issue/RLC-133/extend-gel-parser-with-boolean-or-operations-or-and-oror)
- [Parsing Techniques: A Practical Guide](https://dickgrune.com/Books/PTAPG_2nd_Edition/)
- Related: ADR-004 (Recursive QueryResult Structure)

## Decision

**ACCEPTED**: Use Ohm.js for GEL parser implementation. The grammar-based approach provides superior maintainability, extensibility, and debugging capabilities essential for a domain-specific language that will evolve over time. The small dependency cost is justified by the significant development velocity and code quality benefits.

**Action Items**:
- ✅ Ohm.js parser implemented and tested for core GEL features
- ✅ Boolean OR operations successfully added using hierarchical grammar  
- ✅ Comprehensive test suite covering grammar edge cases
- 📝 Document grammar extension patterns for future language features