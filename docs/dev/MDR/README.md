# Modelling Decision Records (MDRs)

## Purpose

Modelling Decision Records capture decisions about semantic modelling AND its technical implementation in Systema Relica. These records document:

- **Ontological choices** in representing domain knowledge
- **Semantic patterns** for expressing relationships and concepts
- **Technical enablement** of semantic modelling capabilities
- **Data representation** choices that affect semantic expressiveness
- **System design decisions** that directly support semantic features
- **Knowledge representation trade-offs** between semantic purity and technical pragmatism

## When to Create an MDR

Create an MDR when:
- Establishing a new semantic pattern or modelling convention
- Choosing between different ways to represent domain knowledge
- Defining how to express complex relationships in Gellish
- **Deciding how to technically implement semantic concepts** (e.g., time representation)
- **Choosing data types or formats** for semantic properties
- **Designing system features** that enable semantic modelling
- Making decisions about ontological hierarchies or taxonomies
- Resolving ambiguities in semantic representation
- **Bridging semantic models with technical constraints**

## MDR vs ADR

- **ADR (Architecture Decision Record)**: Pure technical choices, system design, infrastructure
- **MDR (Modelling Decision Record)**: Semantic modelling AND semantic-enabling technical decisions

### Example Distinctions

**Clear ADR**: "Use Neo4j for graph storage" (infrastructure choice)
**Clear MDR**: "Model 'part-of' relationships using Gellish composition relations (1190)" (pure semantic)

**MDR (Technical-Semantic)**:
- "Represent 550023:point-in-time as UNIX epoch milliseconds" (semantic concept + technical format)
- "Store fact certainty as float32 confidence values" (semantic property + data type)
- "Implement bi-temporal versioning for fact history" (semantic capability + technical approach)

**Rule of thumb**: If it affects HOW we model semantics or ENABLES semantic modelling, it's an MDR.

## Quick Creation Guide

To create a new MDR with Claude:

```
Create MDR: "How to model temporal aspects of facts"
```

Or with context:

```
Create MDR: "Representing uncertainty in semantic relations"
Context: We've been discussing probability weights on facts
```

## MDR Types

### Pure-Semantic
Ontological patterns, relationship modelling, concept hierarchies

### Technical-Semantic
Data representations, storage formats, or system features that directly enable semantic capabilities

### Hybrid
Decisions that equally involve semantic patterns AND their technical realization

## Structure

Each MDR contains:
1. **Modelling Question**: The semantic/technical challenge being addressed
2. **Ontological Context**: Relationship to Gellish and existing patterns
3. **Decision**: The chosen approach (semantic and/or technical)
4. **Implementation**: Both semantic structure AND technical realization
5. **Rationale**: Why this representation/implementation was chosen
6. **Consequences**: Semantic expressiveness AND technical impacts

## Index of MDRs

| Number | Title | Type | Status | Date | Tags |
|--------|-------|------|--------|------|------|
| 001 | [Point-in-time representation using UNIX timestamps](MDR-001-point-in-time-unix-timestamps.md) | Technical-Semantic | Decided | 2025-08-03 | time, point in time |
| 002 | [Canonical fact expressions shared by the forms and the methods](MDR-002-canonical-fact-expressions.md) | Pure-Semantic | Decided | 2026-09-28 | orientation, modelling forms, methods |
| 003 | [A number's UID is its written value](MDR-003-gellish-number-uids.md) | Technical-Semantic | Decided | 2026-12-08 | numbers, UIDs, quantities |

## Common Modelling Patterns

### Documented Patterns
- Point in time as epoch milliseconds: MDR-001
- One expression per construct for forms and methods (see [modelling-expressions.md](../modelling-expressions.md)): MDR-002
- A number as a `#` UID computed from its written value: MDR-003

### Gellish Relation Types Frequently Used
- 1146: `is a kind of` (specialization)
- 1190: `is a part of` (composition)
- 1225: `is classified as a` (classification of an individual)
- 1727: `has as aspect` (possession of an aspect)
- The full list, with orientation and required roles: [modelling-expressions.md](../modelling-expressions.md)

## References

- [Gellish Ontological Modelling Language Documentation]
- [Systema Relica Semantic Layer (Clarity) Documentation](../../packages/clarity/AODF.md)
- [Architecture Decision Records](../ADR/README.md)