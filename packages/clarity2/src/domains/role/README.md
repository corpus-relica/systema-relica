# Role Domain

## Overview

The Role domain manages roles, responsibilities, and involvements of entities within the system. Roles represent the functions or positions that entities (particularly physical objects) can play in various contexts.

## Structure

```
role/
├── shared/                  # Cross-order utilities
│   └── role.utils.ts
├── definition/              # Definition order operations
│   ├── role-reader.service.ts
│   └── role-writer.service.ts
├── knowledge/               # Knowledge order (future)
└── requirements/            # Requirements order (future)
```

## Services

### RoleReader
Retrieves role models and involvement relationships.

**Key Operations:**
- `getRole(uid: number)` - Retrieve complete role model
- `getRolesOfEntity(entityUid: number)` - Get all roles played by entity
- `getEntitiesInRole(roleUid: number)` - Get entities playing a role
- `getInvolvements(context)` - Get involvements in context

### RoleWriter
Creates and manages roles and involvement relationships.

**Key Operations:**
- `createRole(model)` - Create new role definition
- `assignRole(entityUid, roleUid, context)` - Assign role to entity
- `createInvolvement(entityUid, roleUid, occurrenceUid)` - Create involvement
- `revokeRole(entityUid, roleUid)` - Remove role assignment

## Gellish UIDs

Common role classifications:
- `160170` - Role (base)
- `4756` - plays role (relation)
- `4757` - involves (relation for occurrences)

## Usage Examples

### Creating a Role

```typescript
const managerRole = {
  name: 'Project Manager',
  category: 'role',
  nature: 'kind',
  responsibilities: [
    'Planning',
    'Coordination',
    'Reporting'
  ],
  requirements: {
    experience: '5 years',
    certification: 'PMP'
  }
};

const result = await roleWriter.createRole(managerRole);
// Returns:
{
  uid: 567890,
  name: 'Project Manager',
  type: 'role',
  responsibilities: [...],
  requirements: {...}
}
```

### Assigning Role to Entity

```typescript
const personUid = 123456;
const managerRoleUid = 567890;
const projectUid = 789012; // Context

await roleWriter.assignRole(personUid, managerRoleUid, projectUid);
// Creates fact: person plays role -> project manager (in context of project)
```

### Creating Involvement in Occurrence

```typescript
const meetingUid = 800001;
const participantUid = 123456;
const attendeeRoleUid = 567891;

await roleWriter.createInvolvement(participantUid, attendeeRoleUid, meetingUid);
// Creates facts:
// - participant plays role -> attendee
// - meeting involves -> participant
```

### Retrieving Entity Roles

```typescript
const roles = await roleReader.getRolesOfEntity(123456);
// Returns:
[
  { 
    uid: 567890, 
    name: 'Project Manager',
    context: { uid: 789012, name: 'Project Alpha' }
  },
  { 
    uid: 567891, 
    name: 'Team Member',
    context: { uid: 789013, name: 'Project Beta' }
  }
]
```

## Integration Points

### With Physical Object Domain
Physical objects play roles:
```typescript
// Machine plays role of manufacturer
roleFact = { 
  lh: machineUid, 
  rel: 4756, // plays role
  rh: manufacturerRoleUid 
}
```

### With Occurrence Domain
Roles define involvement in occurrences:
```typescript
// Person involved in meeting as organizer
involvementFact = { 
  lh: meetingUid, 
  rel: 4757, // involves
  rh: personUid,
  role: organizerRoleUid
}
```

### With Aspect Domain
Roles can have aspects:
```typescript
// Manager role has authority level
aspectFact = { 
  lh: managerRoleUid, 
  rel: 5520, // has as aspect
  rh: authorityLevelUid 
}
```

## Role Types

### Organizational Roles
- Manager, Director, Executive
- Developer, Designer, Analyst
- Coordinator, Administrator

### Functional Roles
- Producer, Consumer
- Sender, Receiver
- Controller, Processor

### Contextual Roles
- Participant, Observer
- Owner, Operator
- Buyer, Seller

## Testing

Tests are located in `test/unit/domains/role/`:
- `role-reader.service.spec.ts`
- `role-writer.service.spec.ts`

Run domain tests:
```bash
yarn test packages/clarity2/test/unit/domains/role
```

## Best Practices

1. **Define clear responsibilities** - Each role should have clear purpose
2. **Use context** - Roles often make sense only in context
3. **Track temporal aspects** - Role assignments may have time bounds
4. **Validate prerequisites** - Check requirements before assignment
5. **Manage transitions** - Handle role changes properly

## Common Patterns

### Role Hierarchy
```typescript
// Senior Manager is specialization of Manager
specFact = { 
  lh: seniorManagerUid, 
  rel: 1146, // is a specialization of
  rh: managerUid 
}
```

### Temporal Roles
```typescript
const temporalRole = {
  entityUid: 123456,
  roleUid: 567890,
  startDate: '2025-01-01T00:00:00Z',
  endDate: '2025-12-31T23:59:59Z',
  context: projectUid
};
```

### Role Transitions
```typescript
// Track role changes
const transition = {
  entityUid: 123456,
  fromRole: juniorDeveloperUid,
  toRole: seniorDeveloperUid,
  transitionDate: '2025-01-14T00:00:00Z',
  reason: 'Promotion'
};
```

### Multiple Roles
```typescript
// Entity can play multiple roles simultaneously
const roles = [
  { role: developerUid, context: projectAlphaUid },
  { role: reviewerUid, context: projectBetaUid },
  { role: mentorUid, context: teamUid }
];

await roleWriter.assignMultipleRoles(entityUid, roles);
```

## Performance Considerations

- **Cache role definitions** - Reuse common role models
- **Index by context** - Optimize context-based searches
- **Batch assignments** - Assign multiple roles together
- **Lazy load details** - Load role details on demand