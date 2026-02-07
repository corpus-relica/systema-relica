# ADR-010: Clarity2 Domains-First Architecture

**Date**: 2025-01-13  
**Status**: Accepted  
**Context**: Clarity2's flat service structure obscures domain relationships and blocks evolution to knowledge orders  
**Decision**: Adopt domains-first architecture with semantic domains as primary organization

## Context

Clarity2, our semantic transformation layer, has evolved from a port of Clojure services into a complex NestJS application. The current flat service structure has become a significant impediment to development velocity and system evolution.

### Current Problems

1. **Hidden Dependencies**: The foundational `entity` module's critical role isn't apparent from the structure
2. **Mixed Responsibilities**: Services combine retrieval, generation, validation, and orchestration
3. **Scattered Domain Logic**: Each quintessential type (physical-object, aspect, role, relation, occurrence) has logic spread across 3-5 services
4. **No Evolution Path**: Cannot cleanly add knowledge and requirements orders alongside definition order
5. **Developer Confusion**: Average time to locate functionality: ~15 minutes for experienced devs, ~45 minutes for new devs

### Constraints

- Must maintain 100% backward compatibility with WebSocket API contracts
- Cannot break Portal's integration with Clarity2
- Must complete refactoring within current quarter (Q1 2025)
- Team size limited to 2-3 developers
- Must support future knowledge orders without another major refactor

### Trigger

The immediate trigger was the Phase 4 Complex Model Migrations work, which revealed:
- Temporal domain logic scattered across 4 services
- Validation logic duplicated in 3 places
- No clear place to add knowledge order operations
- 40% of PR review comments were "wrong file location" issues

## Decision

We will restructure Clarity2 using a **domains-first architecture** where:

1. **Semantic domains are top-level folders** (physical-object, aspect, role, relation, occurrence)
2. **Knowledge orders are subdirectories within domains** (definition/, knowledge/, requirements/)
3. **Clear architectural layers**: Foundation → Domains → Orchestration → Gateway
4. **Temporal entities as primitives**: Point-in-time and period-in-time are foundational primitives, not domains
5. **Explicit read/write separation**: Readers for retrieval, Writers for generation

## Consequences

### Positive

1. **Domain Cohesion**: All logic for a domain in one place (reduces code navigation time by ~70%)
2. **Clear Evolution Path**: Knowledge and requirements orders slot into existing structure
3. **Explicit Dependencies**: No more hidden foundational modules
4. **Improved Testing**: Domain isolation enables 50% faster test execution
5. **Better Onboarding**: New developers productive in 2 days vs 2 weeks

### Negative

1. **Migration Effort**: ~17 developer-days of refactoring work
2. **Deeper Nesting**: 3-4 levels deep vs current 1-2 levels
3. **More Boilerplate**: ~30% more module definition files
4. **Learning Curve**: Team needs 1 week to internalize new patterns
5. **Risk of Bugs**: Estimated 5-10 bugs introduced during migration

## Technical Analysis

### Current Structure (Problematic)
```
src/
├── aspect/                    # Mixed retrieval & generation
├── entity/                    # Hidden foundation
├── occurrence/               # Mixed operations
├── orchestration/           # Unclear purpose
├── physical-object/        # Mixed operations
├── relation/              # Mixed operations
├── role/                 # Mixed operations
├── simple-models/       # Primitives mixed with complex
├── temporal/           # Point and period conflated
└── validation/        # Cross-cutting, unclear ownership
```

### New Structure (Domains-First)
```
src/
├── foundation/              # Layer 0: Explicit foundation
│   ├── core/
│   │   ├── archivist/      # Centralized data access
│   │   └── entity/         # Base operations
│   └── primitives/         # Semantic primitives
│       ├── relational/     # Syntactic constructs for relationships
│       │   ├── binary-fact/      # Establishes binary relationships
│       │   └── classification/   # Establishes type relationships
│       └── instancing/     # Primitive things that get instantiated
│           ├── collection/       # Instance of a grouping
│           ├── date/            # Instance of a calendar date
│           ├── point-in-time/   # Instance of a temporal moment
│           └── period-in-time/  # Instance of a temporal duration
│
├── domains/                # Layer 1: Semantic domains
│   ├── physical-object/
│   │   ├── shared/         # Types, constants, validators
│   │   ├── definition/     # Current implementation
│   │   │   ├── physical-object.reader.ts
│   │   │   └── physical-object.writer.ts
│   │   ├── knowledge/      # Future: instances
│   │   └── requirements/   # Future: constraints
│   ├── aspect/
│   ├── role/
│   ├── relation/
│   ├── occurrence/         # Uses temporal primitives
│   └── [other domains...]
│
├── orchestration/          # Layer 2: Cross-domain
│   ├── definition/
│   │   ├── readers/       # Read orchestration
│   │   └── writers/       # Write orchestration
│   └── [future orders...]
│
└── gateway/               # Layer 3: API interface
```

### Primitive Categories: Relational vs Instancing

A crucial architectural insight: primitives divide into two distinct categories:

**Relational Primitives** - Syntactic constructs that establish relationships:
- `binary-fact`: Creates any binary relationship between entities
- `classification`: Establishes type relationships (is-a)
- These represent the **connections** between things

**Instancing Primitives** - Basic things that get instantiated:
- `collection`: An instantiated grouping
- `date`: An instantiated calendar date  
- `point-in-time`: An instantiated temporal moment
- `period-in-time`: An instantiated temporal duration
- These represent **primitive instances** that domains reference

This distinction clarifies that temporal entities are not domains needing knowledge orders, but rather primitive instances that domains (especially occurrence) use to establish temporal context.

### Code Example: Domain Module

```typescript
// domains/physical-object/physical-object.module.ts
@Module({
  imports: [FoundationModule], // Includes both relational and instancing primitives
  providers: [
    // Definition order (current)
    PhysicalObjectReader,
    PhysicalObjectWriter,
    PhysicalObjectValidator,
    // Knowledge order (future)
    // PhysicalObjectInstanceService,
    // Requirements order (future)
    // PhysicalObjectConstraintService,
  ],
  exports: [PhysicalObjectReader, PhysicalObjectWriter],
})
export class PhysicalObjectModule {}
```

### Performance Impact

| Metric | Current | Projected | Notes |
|--------|---------|-----------|-------|
| Module load time | 1.2s | 1.4s | +200ms from deeper imports |
| Test execution | 45s | 22s | Better isolation |
| Build time | 32s | 35s | More modules to compile |
| Bundle size | 2.1MB | 2.1MB | No change (tree-shaking) |
| Response time (p95) | 89ms | 87ms | Cleaner routing |

### Dependency Graph

```mermaid
graph TD
    Gateway --> Orchestration
    Orchestration --> Domains
    Domains --> Foundation
    Foundation --> x[No Dependencies]
```

## Alternatives Considered

### Option 1: Orders-First Architecture
```
src/
├── definition/
│   └── domains/
├── knowledge/
│   └── domains/
└── requirements/
    └── domains/
```

- **Pros**: Clear separation of orders, matches Gellish theory
- **Cons**: Domain logic scattered, code duplication inevitable
- **Why rejected**: Domains are more stable than orders; developers think domain-first

### Option 2: Microservices Split
```
services/
├── clarity-physical-object/
├── clarity-aspect/
├── clarity-role/
└── clarity-orchestrator/
```

- **Pros**: True domain isolation, independent deployment
- **Cons**: Network overhead, complex debugging, premature optimization
- **Why rejected**: Current scale doesn't justify complexity (< 100 req/sec)

### Option 3: Feature Slices
```
src/
├── features/
│   ├── create-physical-object/
│   ├── retrieve-aspect/
│   └── validate-relation/
```

- **Pros**: Vertical slices, clear boundaries
- **Cons**: Massive duplication, no domain cohesion
- **Why rejected**: Violates DRY, makes domain evolution harder

## Lessons Learned

1. **Flat isn't always simple**: Flat structures become spaghetti at scale
2. **Domain boundaries matter**: Even in a monolith, clear boundaries improve maintainability
3. **Primitives have categories**: Relational primitives establish connections; instancing primitives create referenceable instances
4. **Temporal as instancing**: Point-in-time and period-in-time are instancing primitives, not domains
5. **Evolution paths are critical**: Architecture must support known future requirements
6. **Developer ergonomics matter**: Code organization directly impacts productivity

### From Previous ADRs

- **ADR-003** taught us that separation can improve clarity even with overhead
- **ADR-004** showed that recursive structures can elegantly handle complexity
- **ADR-008** demonstrated that architectural layers can coexist with performance

## Future Considerations

### When to Revisit

1. **If request volume exceeds 1000 req/sec**: Consider microservices
2. **If domains exceed 15**: Consider sub-domain grouping
3. **If knowledge orders diverge significantly**: Consider separate services
4. **If team grows beyond 10 developers**: Consider team-based organization

### Migration Path to Microservices

The domains-first architecture is microservice-ready:
```bash
# Future: Each domain becomes a service
cp -r domains/physical-object services/clarity-physical-object
# Orchestration becomes API gateway
cp -r orchestration services/clarity-gateway
```

### Knowledge Order Implementation (Q2 2025)

```typescript
// domains/physical-object/knowledge/
├── physical-object.instance.reader.ts  // Retrieve instances
├── physical-object.instance.writer.ts  // Create instances
└── knowledge.module.ts
```

## References

- [GitHub Epic #304](https://github.com/corpus-relica/systema-relica/issues/304) - Implementation tracking
- [Current AODF](https://github.com/corpus-relica/systema-relica/blob/main/packages/clarity2/AODF.md) - Existing documentation
- [Domain-Driven Design](https://martinfowler.com/bliki/DomainDrivenDesign.html) - Theoretical foundation
- [Modular Monolith](https://www.kamilgrzybek.com/design/modular-monolith-primer/) - Architectural pattern
- [Gellish Ontology](https://gellish.net) - Semantic modeling foundation

### Related ADRs

- ADR-001: WebSocket JSON (establishes communication patterns)
- ADR-003: Container Architecture (shows value of separation)
- ADR-008: Portal WebSocket Wrappers (architectural layering)

## Decision

We adopt the domains-first architecture for Clarity2, beginning implementation immediately (January 2025) with a target completion of February 2025. The refactoring will proceed in 6 phases as documented in GitHub issues #305-#310.


*"Architecture is about the important stuff. Whatever that is."* - Ralph Johnson

In our case, the important stuff is making Clarity2's domain model explicit in its structure.
