# Relation Domain

## Overview

The Relation domain manages binary and n-ary relationships between entities in the system. This domain handles the creation, validation, and traversal of relationships that connect entities across all other domains.

## Structure

```
relation/
├── shared/                  # Cross-order utilities
│   └── relation.utils.ts
├── definition/              # Definition order operations
│   ├── relation-reader.service.ts
│   └── relation-writer.service.ts
├── knowledge/               # Knowledge order (future)
└── requirements/            # Requirements order (future)
```

## Services

### RelationReader
Retrieves and traverses relationships in the knowledge graph.

**Key Operations:**
- `getRelation(uid: number)` - Retrieve complete relation model
- `getRelatedEntities(entityUid, relationType)` - Get related entities
- `getRelationPath(fromUid, toUid)` - Find relation path between entities
- `getRelationsByType(relationType)` - Get all relations of type

### RelationWriter
Creates and manages relationships between entities.

**Key Operations:**
- `createBinaryRelation(lhUid, relationUid, rhUid)` - Create binary relation
- `createNaryRelation(entities, relationModel)` - Create n-ary relation
- `validateRelation(relation)` - Validate relation constraints
- `deleteRelation(relationUid)` - Remove relation

## Gellish Relation Types

Common relation UIDs:
- `1146` - is a specialization of
- `1190` - is part of
- `1826` - has as part
- `4756` - plays role
- `4757` - involves
- `5025` - is classified as
- `5027` - has location in time
- `5520` - has as aspect

## Usage Examples

### Creating a Binary Relation

```typescript
const relation = {
  lh_object_uid: 123456,    // Car
  rel_type_uid: 5520,        // has as aspect
  rh_object_uid: 789012,     // Red color
  partial_definition: 'Car has red color as aspect'
};

const result = await relationWriter.createBinaryRelation(relation);
// Returns:
{
  uid: 999001,
  type: 'binary-relation',
  lh: { uid: 123456, name: 'Car' },
  relation: { uid: 5520, name: 'has as aspect' },
  rh: { uid: 789012, name: 'Red color' }
}
```

### Creating an N-ary Relation

```typescript
const assemblyRelation = {
  name: 'Assembly Configuration',
  type: 'n-ary',
  participants: [
    { uid: 123456, role: 'whole' },
    { uid: 234567, role: 'part', quantity: 4 },
    { uid: 345678, role: 'part', quantity: 1 }
  ],
  constraints: {
    assembly_order: ['345678', '234567'],
    total_parts: 5
  }
};

const result = await relationWriter.createNaryRelation(assemblyRelation);
```

### Traversing Relations

```typescript
// Find all parts of a car
const parts = await relationReader.getRelatedEntities(123456, 1826); // has as part
// Returns:
[
  { uid: 234567, name: 'Engine', relation: 'has as part' },
  { uid: 345678, name: 'Wheels', relation: 'has as part', quantity: 4 },
  { uid: 456789, name: 'Chassis', relation: 'has as part' }
]
```

### Finding Relation Paths

```typescript
// Find how two entities are related
const path = await relationReader.getRelationPath(123456, 789012);
// Returns:
{
  path: [
    { from: 123456, relation: 1190, to: 234567 }, // is part of
    { from: 234567, relation: 5520, to: 789012 }  // has as aspect
  ],
  distance: 2
}
```

## Relation Categories

### Structural Relations
- **Composition**: is part of, has as part
- **Classification**: is classified as, is a kind of
- **Specialization**: is a specialization of

### Temporal Relations
- **Sequence**: occurs before, occurs after
- **Duration**: has location in time
- **Synchronization**: occurs simultaneously with

### Functional Relations
- **Involvement**: involves, is involved in
- **Role playing**: plays role, has player
- **Possession**: has as aspect, possesses

### Spatial Relations
- **Position**: is located at, contains
- **Direction**: is north of, is adjacent to
- **Distance**: is near, is far from

## Validation Rules

Relations must follow domain constraints:

```typescript
const validationRules = {
  'has as aspect': {
    lh_must_be: ['physical-object', 'occurrence'],
    rh_must_be: ['aspect']
  },
  'is part of': {
    lh_must_be: ['physical-object'],
    rh_must_be: ['physical-object'],
    constraints: ['no-circular-reference']
  },
  'plays role': {
    lh_must_be: ['physical-object', 'person'],
    rh_must_be: ['role']
  }
};
```

## Testing

Tests are located in `test/unit/domains/relation/`:
- `relation-reader.service.spec.ts`
- `relation-writer.service.spec.ts`
- `relation-validation.spec.ts`

Run domain tests:
```bash
yarn test packages/clarity2/test/unit/domains/relation
```

## Best Practices

1. **Validate constraints** - Check relation rules before creation
2. **Avoid circular references** - Detect and prevent cycles
3. **Use appropriate cardinality** - Binary for simple, n-ary for complex
4. **Include semantics** - Provide meaningful partial definitions
5. **Maintain consistency** - Ensure bidirectional integrity

## Common Patterns

### Hierarchical Relations
```typescript
// Build hierarchy
const hierarchy = {
  root: companyUid,
  relations: [
    { parent: companyUid, child: divisionUid, type: 1826 },
    { parent: divisionUid, child: departmentUid, type: 1826 },
    { parent: departmentUid, child: teamUid, type: 1826 }
  ]
};
```

### Transitive Relations
```typescript
// If A is part of B, and B is part of C, then A is part of C
const transitiveRelation = await relationReader.getTransitiveClosure(
  entityUid,
  1190 // is part of
);
```

### Inverse Relations
```typescript
// has as part ←→ is part of
const inverseRelations = {
  1190: 1826, // is part of ←→ has as part
  1146: 1147, // is specialization of ←→ has as specialization
  4756: 4758  // plays role ←→ is played by
};
```

### Qualified Relations
```typescript
// Relation with additional properties
const qualifiedRelation = {
  lh: personUid,
  relation: 4756, // plays role
  rh: managerRoleUid,
  qualifiers: {
    start_date: '2025-01-01',
    end_date: '2025-12-31',
    department: 'Engineering',
    level: 'Senior'
  }
};
```

## Performance Considerations

- **Index relations** - Create indexes on relation types
- **Cache paths** - Store frequently traversed paths
- **Batch operations** - Create multiple relations together
- **Limit depth** - Set maximum traversal depth
- **Use projections** - Return only needed relation properties