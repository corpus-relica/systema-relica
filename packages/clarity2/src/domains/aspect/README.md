# Aspect Domain

## Overview

The Aspect domain handles qualities, properties, and characteristics of entities. Aspects represent the qualitative and quantitative properties that describe physical objects, occurrences, and other entities in the system.

## Structure

```
aspect/
├── shared/                  # Cross-order utilities
│   └── aspect.utils.ts
├── definition/              # Definition order operations
│   ├── aspect-reader.service.ts
│   └── aspect-writer.service.ts
├── knowledge/               # Knowledge order (future)
└── requirements/            # Requirements order (future)
```

## Services

### AspectReader

Retrieves aspect models and their relationships from the knowledge graph.

**Key Operations:**

- `getAspect(uid: number)` - Retrieve complete aspect model
- `getAspectsOfEntity(entityUid: number)` - Get all aspects of an entity
- `searchAspects(criteria)` - Search by type, value, or classification
- `getAspectHierarchy(uid: number)` - Get specialization hierarchy

### AspectWriter

Creates and manages aspects and their relationships.

Writes the Define Kind of Aspect form's `kind-of-aspect` payload (#1111) and the Individual Aspect form's `individual-aspect` payload (#1118). An aspect of an individual is an individual of its own, written by the shared `domains/individual-aspect.ts` as `addQualifiedAspect` / `addQuantitativeAspect` write it: `aspect > 1225 > aspect kind`, `owner > 1727 > aspect`, and `aspect > 5020 > quality` or `aspect > 5025 > number` with the unit on that fact. A new quality also becomes `new > 1726 > aspect kind`; a number is interned by its text among the values of 928234. `checkModel` refuses an owner that isn't an individual, a role, information kind or value as the kind, a quality that isn't a value of the kind (or a supertype), a new quality the kind already has, text that isn't a number, and a unit that isn't on a scale (1733).

**Key Operations:**

- `createAspect(model)` - Create new aspect with classification
- `attachToEntity(aspectUid, entityUid)` - Attach aspect to entity
- `createQualitativeAspect(name, value)` - Create quality aspect
- `createQuantitativeAspect(name, value, unit)` - Create measured aspect

### QualifyAspectWriter

Writes the Qualify Aspect form's `qualify-aspect` payload (#1122): new values of an existing kind of aspect, each `value > 1726 > aspect` with the library's definition split ("between green and blue" / "is a colour between green and blue"), through the shared `domains/qualification.ts`. `checkModel` refuses information kinds (Qualify Information's, written by the information domain's `QualifyInformationWriter` with the same shared code, #1123), roles (no values) and values, and a name the aspect already has. Listing and deleting values stay direct in the form; Archivist refuses deleting a value that another fact still uses.

## Gellish UIDs

Common aspect classifications:

- `551008` - Aspect (base)
- `551009` - Qualitative aspect
- `551010` - Quantitative aspect
- `5520` - has as aspect (relation)

## Usage Examples

### Creating a Qualitative Aspect

```typescript
const colorAspect = {
  name: 'Red Color',
  category: 'aspect',
  nature: 'quality',
  classification: 'color',
  value: 'red'
};

const result = await aspectWriter.createQualitativeAspect(colorAspect);
// Returns:
{
  uid: 456789,
  name: 'Red Color',
  type: 'qualitative-aspect',
  value: 'red'
}
```

### Creating a Quantitative Aspect

```typescript
const temperatureAspect = {
  name: 'Operating Temperature',
  category: 'aspect',
  nature: 'quantity',
  value: 75,
  unit: 'celsius',
  range: { min: -20, max: 100 }
};

const result = await aspectWriter.createQuantitativeAspect(temperatureAspect);
// Returns:
{
  uid: 456790,
  name: 'Operating Temperature',
  type: 'quantitative-aspect',
  value: 75,
  unit: 'celsius',
  range: { min: -20, max: 100 }
}
```

### Attaching Aspects to Entities

```typescript
// Attach color to car
const carUid = 123456;
const colorAspectUid = 456789;

await aspectWriter.attachToEntity(colorAspectUid, carUid);
// Creates fact: car has as aspect -> red color
```

### Retrieving Entity Aspects

```typescript
const aspects = await aspectReader.getAspectsOfEntity(123456);
// Returns:
[
  { uid: 456789, name: "Red Color", type: "qualitative", value: "red" },
  {
    uid: 456790,
    name: "Weight",
    type: "quantitative",
    value: 1500,
    unit: "kg",
  },
  { uid: 456791, name: "Brand", type: "qualitative", value: "Toyota" },
];
```

## Integration Points

### With Physical Object Domain

Aspects describe physical objects:

```typescript
// Car has color aspect
aspectFact = {
  lh: carUid,
  rel: 5520, // has as aspect
  rh: redColorUid,
};
```

### With Occurrence Domain

Aspects can describe occurrences:

```typescript
// Meeting has priority aspect
aspectFact = {
  lh: meetingUid,
  rel: 5520, // has as aspect
  rh: highPriorityUid,
};
```

### With Role Domain

Aspects can qualify roles:

```typescript
// Manager role has authority level aspect
aspectFact = {
  lh: managerRoleUid,
  rel: 5520, // has as aspect
  rh: authorityLevelUid,
};
```

## Aspect Types

### Qualitative Aspects

Non-numeric properties:

- Colors (red, blue, green)
- States (active, inactive, pending)
- Categories (small, medium, large)
- Descriptors (smooth, rough, transparent)

### Quantitative Aspects

Measurable properties:

- Dimensions (length, width, height)
- Physical properties (weight, temperature, pressure)
- Performance metrics (speed, efficiency, capacity)
- Counts (quantity, frequency, rate)

### Composite Aspects

Complex properties with multiple components:

```typescript
const locationAspect = {
  name: "GPS Location",
  type: "composite",
  components: {
    latitude: 51.5074,
    longitude: -0.1278,
    altitude: 100,
    accuracy: 5,
  },
};
```

## Testing

Tests are located in `test/unit/domains/aspect/`:

- `aspect-reader.service.spec.ts`
- `aspect-writer.service.spec.ts`

Run domain tests:

```bash
yarn test packages/clarity2/test/unit/domains/aspect
```

## Best Practices

1. **Use appropriate type** - Choose qualitative vs quantitative correctly
2. **Include units** - Always specify units for quantitative aspects
3. **Validate ranges** - Check min/max for quantitative values
4. **Reuse aspects** - Share common aspects across entities
5. **Maintain hierarchy** - Use specialization for aspect inheritance

## Common Patterns

### Aspect Inheritance

```typescript
// Bright red is specialization of red
specFact = {
  lh: brightRedUid,
  rel: 1146, // is a specialization of
  rh: redUid,
};
```

### Aspect Constraints

```typescript
const constrainedAspect = {
  name: "Status",
  type: "qualitative",
  allowedValues: ["active", "inactive", "pending"],
  default: "pending",
};
```

### Aspect History

```typescript
// Track aspect changes over time
const aspectChange = {
  entityUid: 123456,
  aspectType: "color",
  oldValue: "red",
  newValue: "blue",
  changedAt: "2025-01-14T10:00:00Z",
};
```

## Performance Considerations

- **Cache common aspects** - Reuse frequently used aspects
- **Batch aspect creation** - Create multiple aspects together
- **Index by type** - Optimize searches by aspect type
- **Lazy load values** - Load detailed values on demand
