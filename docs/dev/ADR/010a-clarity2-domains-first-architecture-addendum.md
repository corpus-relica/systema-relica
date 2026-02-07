# ADR-010 Addendum: Architectural Refinements

**Date**: 2025-01-13  
**Parent ADR**: ADR-010  
**Status**: Accepted  

## External Review Insights

Following external architectural review, we're incorporating these refinements to strengthen the domains-first architecture.

## Critical Refinements to Adopt

### 1. Enforce Boundaries with Tooling (MUST HAVE)

**Problem**: Architectural boundaries are suggestions without enforcement.

**Solution**: Add import rules via ESLint and dependency-cruiser:

```javascript
// .eslintrc.js
module.exports = {
  plugins: ['boundaries'],
  rules: {
    'boundaries/element-types': [
      'error',
      {
        default: 'disallow',
        rules: [
          {
            from: 'gateway',
            allow: ['orchestration', 'types']
          },
          {
            from: 'orchestration',
            allow: ['domains', 'foundation', 'types']
          },
          {
            from: 'domains',
            allow: ['foundation', 'types']
          },
          {
            from: 'foundation',
            allow: ['types'] // Foundation has no service dependencies
          }
        ]
      }
    ]
  }
};
```

```javascript
// .dependency-cruiser.js
module.exports = {
  forbidden: [
    {
      name: 'no-cross-domain',
      from: { path: 'domains/([^/]+)/' },
      to: { path: 'domains/(?!$1)[^/]+/' }
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true }
    }
  ]
};
```

**Implementation**: Add to Phase 1 (Foundation Setup)

### 2. Refined Domain Structure (SHOULD HAVE)

**Problem**: `shared/` folders risk becoming junk drawers.

**Solution**: More explicit structure:

```
domains/physical-object/
├── domain/              # Pure domain logic (no NestJS)
│   ├── types.ts        # Domain types
│   ├── invariants.ts   # Business rules
│   └── validators.ts   # Pure validation functions
├── definition/         # Definition order implementation
│   ├── physical-object.reader.ts
│   ├── physical-object.writer.ts
│   └── definition.module.ts
├── adapters/          # I/O adapters for this domain
│   └── archivist.adapter.ts
└── index.ts          # Public API (barrel export)
```

**Rule**: Orders (definition/knowledge/requirements) import from `domain/`, never reverse.

**Implementation**: Apply during Phase 2 (Domain Migration)

### 3. Explicit CQRS Pattern (SHOULD HAVE)

**Problem**: Reader/Writer split is CQRS but not named as such.

**Solution**: Adopt CQRS terminology and rules:

```typescript
// Rename for clarity
export class PhysicalObjectQueryHandler { // was: Reader
  // No side effects, only queries
}

export class PhysicalObjectCommandHandler { // was: Writer
  // Commands that change state
}
```

**Rules**:
- Query handlers CANNOT modify state
- Command handlers CAN query but through read models
- Events emitted from command handlers

**Implementation**: Consider during Phase 2, apply if team agrees

### 4. Orchestration Charter (MUST HAVE)

**Problem**: Orchestration can become "misc glue" without clear boundaries.

**Solution**: Define orchestration as **"cross-domain use cases only"**:

```typescript
// ✅ GOOD: Cross-domain use case
class CreateRelationshipUseCase {
  constructor(
    private physicalObjectDomain: PhysicalObjectDomain,
    private relationDomain: RelationDomain,
    private roleDomain: RoleDomain
  ) {}
  
  async execute(relationship: RelationshipDTO) {
    // Orchestrates across multiple domains
  }
}

// ❌ BAD: Single domain operation (belongs in domain)
class ValidatePhysicalObjectUseCase {
  // This should be in physical-object domain
}
```

**Implementation**: Document in Phase 3 (Orchestration Layer)

### 5. Temporal Domain Validation (MUST HAVE)

**Problem**: Temporal split might be premature optimization.

**Key Question**: Do most operations need both point AND period simultaneously?

**Analysis Needed**:
```typescript
// Analyze current usage patterns
const temporalUsageAnalysis = {
  pointOnly: [], // Operations using only point-in-time
  periodOnly: [], // Operations using only period-in-time  
  both: [], // Operations needing both
  crossDomain: [] // Domains consuming temporal logic
};
```

**Decision Tree**:
- If `both.length > pointOnly.length + periodOnly.length`: Keep unified temporal
- If many domains use same temporal logic: Keep as separate domains
- Otherwise: Embed temporal in each domain as `domain/temporal/`

**Implementation**: Analyze before Phase 2, adjust structure accordingly

## Additional Improvements

### 6. Public API Surfaces (SHOULD HAVE)

Each domain exports only through `index.ts`:

```typescript
// domains/physical-object/index.ts
export { PhysicalObjectQueryHandler } from './definition/physical-object.reader';
export { PhysicalObjectCommandHandler } from './definition/physical-object.writer';
export type { PhysicalObject, PhysicalObjectId } from './domain/types';
// Internal implementations not exported
```

### 7. Test Structure Mirrors Code

```
test/
├── foundation/        # Unit tests for foundation
├── domains/          # Unit tests for domain logic
│   └── physical-object/
│       ├── domain/   # Pure logic tests
│       └── definition/ # Integration tests
├── orchestration/    # Use case tests
└── e2e/             # End-to-end tests
```

### 8. CODEOWNERS for Domain Ownership

```
# CODEOWNERS
/packages/clarity2/src/domains/physical-object/ @physical-object-team
/packages/clarity2/src/domains/aspect/ @aspect-team
/packages/clarity2/src/domains/relation/ @relation-team
/packages/clarity2/src/orchestration/ @architects
```

## Revised Implementation Priority

### Phase 1 Additions:
- ✅ Set up ESLint boundaries plugin
- ✅ Configure dependency-cruiser
- ✅ Add CI check for circular dependencies

### Phase 2 Modifications:
- ✅ Use `domain/` folder for pure logic
- ✅ Temporal entities moved to foundation/primitives/instancing
- ✅ Create barrel exports (index.ts)

### Phase 3 Clarifications:
- ✅ Document orchestration charter
- ✅ Implement cross-domain use cases only
- ✅ Move single-domain logic to domains

## Risk Mitigation Updates

| Risk | Original Mitigation | Enhanced Mitigation |
|------|---------------------|---------------------|
| Boundary violations | Code reviews | Automated ESLint rules |
| Shared folder bloat | Guidelines | Explicit domain/ structure |
| Temporal over-engineering | None | Recognized as primitives, not domains |
| Orchestration scope creep | Documentation | Strict charter + examples |

## Success Metrics Updates

Add these metrics:
- Zero cross-domain import violations (automated check)
- <5% of code in `shared/` folders
- 100% of public APIs through index.ts
- Zero circular dependencies (automated check)

## Three Critical Actions

If we do only three things from this feedback:

1. **Enforce import rules** - Prevents architecture decay
2. **Isolate invariants in domain/** - Maintains domain integrity  
3. **Define orchestration charter** - Prevents scope creep

## Temporal Architecture Decision

After architectural analysis, temporal entities (point-in-time, period-in-time) are recognized as **instancing primitives** rather than domains. They belong in `foundation/primitives/instancing/` because:

1. **No knowledge orders**: They don't have definition/knowledge/requirements variations
2. **Compositional nature**: They're used BY domains (especially occurrence) to establish temporal context
3. **Instance creation**: Like collections and dates, they represent primitive instances that get created and referenced
4. **Not relationship syntax**: Unlike binary-fact and classification, they're things that exist, not connections between things

This places them alongside other instancing primitives (collection, date) rather than as separate domains.

## Conclusion

These refinements strengthen our architecture without fundamentally changing the plan. The key insight is that **boundaries need enforcement, not just documentation**. By adding tooling and tightening definitions, we prevent the new architecture from degrading into the same problems we're solving.

The temporal split question is the only potential structural change, and we'll validate it with data before committing.