# Occurrence Domain

## Overview

The Occurrence domain handles events, activities, and happenings in the system. This domain uniquely integrates with temporal primitives (point-in-time and period-in-time) to provide temporal context for events.

## Structure

```
occurrence/
├── shared/                  # Cross-order utilities
│   └── occurrence.utils.ts
├── definition/              # Definition order operations
│   ├── occurrence-reader.service.ts
│   └── occurrence-writer.service.ts
├── knowledge/               # Knowledge order (future)
└── requirements/            # Requirements order (future)
```

## Services

### OccurrenceReader
Retrieves occurrence models with temporal data from the knowledge graph.

**Key Operations:**
- `getOccurrence(uid: number)` - Retrieve complete occurrence with temporal data
- `searchOccurrences(criteria)` - Search by time range, participants, or type
- `getOccurrenceTimeline(startDate, endDate)` - Get occurrences in time range
- `getParticipants(occurrenceUid)` - Get involved entities

### OccurrenceWriter
Creates occurrences with integrated temporal primitive support.

**Key Operations:**
- `create(occurrenceModel)` - Create occurrence with temporal references
- `addParticipant(occurrenceUid, entityUid, role)` - Add participant
- `linkTemporalPrimitive(occurrenceUid, temporalUid)` - Link to temporal
- `createRecurring(pattern, templateModel)` - Create recurring occurrences

## Temporal Integration

Occurrences use temporal primitives for time representation:

```typescript
class OccurrenceWriterService {
  constructor(
    private pointInTime: PointInTimePrimitive,
    private periodInTime: PeriodInTimePrimitive,
    private archivist: ArchivistService
  ) {}

  async create(occurrence: OccurrenceModel) {
    // Create occurrence facts
    const occurrenceFacts = this.generateOccurrenceFacts(occurrence);
    
    // Handle temporal data
    if (occurrence.temporal_data) {
      if (occurrence.temporal_data.start && occurrence.temporal_data.end) {
        // Create period primitive for duration
        const period = this.periodInTime.create(
          occurrence.temporal_data.start,
          occurrence.temporal_data.end
        );
        const temporalFact = this.periodInTime.toFact(period);
        // Link: occurrence has location in time -> period
      } else if (occurrence.temporal_data.start) {
        // Create point primitive for instant
        const point = this.pointInTime.create(occurrence.temporal_data.start);
        const temporalFact = this.pointInTime.toFact(point);
        // Link: occurrence has location in time -> point
      }
    }
  }
}
```

## Gellish UIDs

Common occurrence classifications:
- `970002` - Occurrence (base)
- `970003` - Activity
- `970004` - Event
- `5027` - has location in time (relation)

## Usage Examples

### Creating an Occurrence with Duration

```typescript
const meetingModel = {
  name: 'Sprint Planning',
  category: 'occurrence',
  nature: 'individual',
  temporal_data: {
    start: '2025-01-15T09:00:00Z',
    end: '2025-01-15T12:00:00Z'
  },
  participants: [
    { uid: 123456, role: 'organizer' },
    { uid: 234567, role: 'attendee' }
  ]
};

const result = await occurrenceWriter.create(meetingModel);
// Returns:
{
  uid: 800001,
  name: 'Sprint Planning',
  location_in_time: [{
    type: 'period-in-time',
    start: '2025-01-15T09:00:00Z',
    end: '2025-01-15T12:00:00Z',
    duration: 10800000, // 3 hours in ms
    uid: 900001
  }],
  participants: [...]
}
```

### Creating an Occurrence with Instant

```typescript
const eventModel = {
  name: 'System Alert',
  category: 'occurrence',
  temporal_data: {
    start: '2025-01-14T14:30:00Z' // Point in time only
  }
};

const result = await occurrenceWriter.create(eventModel);
// Returns:
{
  uid: 800002,
  name: 'System Alert',
  location_in_time: [{
    type: 'point-in-time',
    timestamp: '2025-01-14T14:30:00Z',
    uid: 900002
  }]
}
```

### Searching Occurrences by Time Range

```typescript
const occurrences = await occurrenceReader.getOccurrenceTimeline(
  '2025-01-01T00:00:00Z',
  '2025-01-31T23:59:59Z'
);
// Returns all occurrences in January 2025
```

## Integration Points

### With Physical Object Domain
Physical objects participate in occurrences:
```typescript
// Car involved in trip
involvementFact = { 
  lh: tripOccurrenceUid, 
  rel: 4757, // involves
  rh: carUid 
}
```

### With Role Domain
Entities play roles in occurrences:
```typescript
// Person plays organizer role in meeting
roleFact = { 
  lh: personUid, 
  rel: 4756, // plays role
  rh: organizerRoleUid,
  context: meetingOccurrenceUid
}
```

### With Temporal Primitives
All temporal aspects use primitives:
```typescript
// Meeting has location in time
temporalFact = { 
  lh: meetingUid, 
  rel: 5027, // has location in time
  rh: periodInTimeUid 
}
```

## Testing

Tests are located in `test/unit/domains/occurrence/`:
- `occurrence-reader.service.spec.ts`
- `occurrence-writer.service.spec.ts`
- `occurrence-temporal.spec.ts` (temporal integration tests)

Run domain tests:
```bash
yarn test packages/clarity2/test/unit/domains/occurrence
```

## Best Practices

1. **Always include temporal data** - Occurrences should have time context
2. **Use appropriate primitive** - Point for instants, period for durations
3. **Track participants** - Record all involved entities with roles
4. **Validate temporal logic** - Ensure start < end for periods
5. **Consider recurrence** - Use patterns for repeating occurrences

## Common Patterns

### Recurring Occurrences
```typescript
const recurringModel = {
  name: 'Daily Standup',
  recurrence: {
    pattern: 'daily',
    startDate: '2025-01-01',
    endDate: '2025-12-31',
    time: '09:00:00'
  }
};

const occurrences = await occurrenceWriter.createRecurring(
  recurringModel.recurrence,
  recurringModel
);
```

### Nested Occurrences
```typescript
// Sprint contains multiple meetings
parentFact = { 
  lh: standupUid, 
  rel: 1190, // is part of
  rh: sprintUid 
}
```

### Temporal Relationships
```typescript
// Meeting A before Meeting B
beforeFact = { 
  lh: meetingAUid, 
  rel: 5028, // occurs before
  rh: meetingBUid 
}
```

## Performance Considerations

- **Batch temporal operations** - Create multiple temporal primitives together
- **Index by time** - Optimize timeline queries with temporal indexes
- **Cache recurring patterns** - Reuse templates for recurring events
- **Lazy load participants** - Load involvement details on demand