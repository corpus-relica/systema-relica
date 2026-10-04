# Physical Object Domain

## Overview

The Physical Object domain handles all entities that have physical existence - from tangible objects like vehicles and buildings to abstract physical concepts. This domain implements the Gellish concept of physical objects as the foundation for modeling real-world entities.

## Structure

```
physical-object/
├── shared/                  # Cross-order utilities and helpers
│   └── physical-object.utils.ts
├── definition/              # Definition order operations
│   ├── physical-object-reader.service.ts
│   └── physical-object-writer.service.ts
├── knowledge/               # Knowledge order (future)
└── requirements/            # Requirements order (future)
```

## Services

### PhysicalObjectReader

Retrieves physical object models, hierarchies, and relationships from the knowledge graph.

**Key Operations:**

- `getPhysicalObject(uid: number)` - Retrieve complete physical object model
- `searchPhysicalObjects(criteria)` - Search by properties
- `getPhysicalObjectHierarchy(uid: number)` - Get specialization hierarchy
- `validatePhysicalObjectRelations(uid: number)` - Validate relationships

### PhysicalObjectWriter

Writes the Modelling forms' payloads (see `docs/dev/modelling-expressions.md`):

- `kind-of-physical-object` (#1110): a kind's definition model.
- `individual-physical-object` (#1117): one physical object. A 1225 per kind with the description in both columns; synonyms, abbreviations and codes; each aspect row as a new aspect the object owns (`domains/individual-aspect.ts`, as Individual Aspect writes it); each involvement `occurrence > R > object` (R under 4767, participant by default); and `object > 1190 "is a part of" > whole`.

`checkModel` gives each payload's content checks (`PhysicalObjectValidator.checkKindOfPhysicalObject`, `checkIndividualPhysicalObject`). An untagged individual is refused.

## Gellish UIDs

Common physical object classifications:

- `730044` - Physical object (base)
- `730000` - Individual physical object
- `970001` - Kind of physical object

## Usage Examples

### Creating a Physical Object

The Individual Physical Object form sends a `PayloadOf<"individual-physical-object">` (`@relica/types`) to the preview; see the writer's spec `__tests__/individual-physical-object-payload.spec.ts` for the facts a sample becomes.

### Retrieving with Hierarchy

```typescript
const object = await physicalObjectReader.getPhysicalObject(123456);
const hierarchy = await physicalObjectReader.getPhysicalObjectHierarchy(123456);

// Returns:
{
  uid: 123456,
  name: 'Car',
  type: 'physical-object',
  parents: [730044], // Physical object
  children: [234567, 345678], // Specific car types
}
```

## Integration Points

### With Aspect Domain

Physical objects have aspects (qualities, properties):

```typescript
// Red color is an aspect of the car
carFact = { lh: carUid, rel: 5520, rh: redColorUid }; // has as aspect
```

### With Role Domain

Physical objects can play roles:

```typescript
// Car plays role of transport vehicle
roleFact = { lh: carUid, rel: 4756, rh: transportRoleUid }; // plays role
```

### With Occurrence Domain

Physical objects participate in occurrences:

```typescript
// Car involved in trip occurrence
involvementFact = { lh: tripUid, rel: 4757, rh: carUid }; // involves
```

## Testing

Tests are located in `test/unit/domains/physical-object/`:

- `physical-object-reader.service.spec.ts`
- `physical-object-writer.service.spec.ts`

Run domain tests:

```bash
yarn test packages/clarity2/test/unit/domains/physical-object
```

## Best Practices

1. **Always validate classifications** - Ensure objects are properly classified
2. **Use hierarchies** - Leverage specialization for inheritance
3. **Include aspects** - Physical objects should have relevant properties
4. **Check relationships** - Validate parts and roles before creation

## Common Patterns

### Part-Whole Relationships

```typescript
// Engine is part of car
partFact = {
  lh: engineUid,
  rel: 1190, // is part of
  rh: carUid,
};
```

### Specialization Hierarchy

```typescript
// Sports car is specialization of car
specFact = {
  lh: sportsCarUid,
  rel: 1146, // is a specialization of
  rh: carUid,
};
```
