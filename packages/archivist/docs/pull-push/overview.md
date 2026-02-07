## Overview

### Purpose

The Pull/Push mechanism is Archivist's **bidirectional semantic transformation system** that bridges the gap between Relica's graph-based fact storage and application-layer object representations:

- **Pull**: Transforms fact graph data into structured objects using declarative specifications
- **Push**: Transforms structured objects back into fact drafts for persistence

This architecture enables:
- **Declarative data access** - Specify what you want, not how to retrieve it
- **Type-safe transformations** - Maintain consistency between graph and object layers
- **Efficient graph traversal** - Single-query recursive retrieval with PostgreSQL CTEs
- **Automatic fact management** - CREATE vs UPDATE detection, UID allocation, classification facts

### Mental Model

Think of Pull/Push as a **bidirectional object-relational mapper (ORM) for semantic graphs**:

```
Application Layer (Objects)
        ↕ PullSpec (Declarative Schema)
   Pull/Push Mechanism
        ↕ Fact Triples (Graph)
   Knowledge Graph (PostgreSQL)
```

**Pull Direction:**
```
User provides: PullSpec + rootUid
System returns: Structured object matching spec shape
```

**Push Direction:**
```
User provides: PullSpec + object data
System returns: Fact drafts ready for persistence
```

### Key Abstractions

1. **PullSpec** - Declarative specification defining object structure
   - Fields: Direct fact columns (e.g., `rh_object_name`, `partial_definition`)
   - Nodes: Related entities traversed via relationships (`_via`, `_reverse`, `_array`)
   - Type directives: Classification requirements (`_type`)

2. **Fact Triple** - Atomic semantic statement
   ```
   (lh_object_uid, rel_type_uid, rh_object_uid)
   subject ----[predicate]----> object
   ```

3. **Placeholder UIDs** - Temporary identifiers (1-99 range)
   - Used during Push scaffold phase
   - Resolved to real UIDs before persistence
   - Clear separation from real UIDs (100+)

4. **Relation Key** - Unique identifier for indexed facts
   ```
   Format: "{direction}:{parentUid}:{relTypeUid}"
   Example: "F:500123:1146" (forward traversal)
            "R:500123:1726" (reverse traversal)
   ```

### Core Concepts

**Declarative Specifications:**
Pull/Push uses a unified spec format for both operations. The spec defines the object shape, and the mechanism handles the transformation details.

**Fact Indexing:**
Pull operations index retrieved facts by relation keys for O(1) lookup during recursive resolution. This enables efficient tree building without nested queries.

**UID Resolution:**
Push operations use a two-phase approach:
1. **Scaffold**: Generate drafts with placeholder UIDs (1-99)
2. **Resolve**: Convert placeholders to real UIDs from UIDService

**Auto-detection:**
Push automatically detects CREATE vs UPDATE operations by checking if facts already exist in the database, enabling declarative object updates without explicit operation specification.

---

