# Shared Selection Details Components

This directory contains the foundational shared components and architecture for the unified selection details panel system, created as part of RLC-152.

## Component Overview

### Core Layout
- **PanelChrome**: Consistent header/layout wrapper with title, subtitle, actions, and close button
- **EntityBadge**: Type-colored entity chips with category icons and nature-based typography
- **UIDChip**: Copyable UID display with click-to-copy functionality and feedback

### Content Display
- **FactTriple**: Consistent LH→REL→RH fact display with entity badges and interaction
- **DefinitionDisplay**: Enhanced definition formatting with edit mode and pagination
- **PropertyList**: Key-value property display with inline editing and flexible types
- **CollectionChips**: Collection assignment management with add/remove functionality
- **RelatedFactsTable**: Sortable/filterable facts table with search and pagination

### Status & Feedback
- **ValidationIndicator**: Status display with loading/success/error/warning states

## Architecture Principles

### Consistent Theming
All components follow the established dark theme (`#515151` background) with:
- Entity category color coding (physical-object: green, aspect: blue, etc.)
- Nature-based typography (kind: bold, individual: italic, qualification: underlined)
- Status color system (loading: amber, success: green, error: red, warning: orange)

### Flexible Data Handling
Components are designed to handle the diverse entity types from `@relica/clarity2`:
- `EntityBadge` adapts to different nature/category combinations
- `PropertyList` supports text/number/uid/list property types
- `FactTriple` handles entity relationships with proper typing

### Interaction Patterns
- Click-to-copy for UIDs and technical data
- Edit/display mode toggles for editable content
- Hover states and visual feedback
- Accessibility support with ARIA labels and tooltips

## Usage Examples

### Basic Entity Display
```typescript
import { EntityBadge, UIDChip } from '../shared';

<EntityBadge 
  entity={{
    uid: 12345,
    name: 'Car',
    nature: 'kind',
    category: 'physical-object'
  }}
  size="medium"
  showIcon={true}
/>

<UIDChip uid={12345} label="Entity" copyable={true} />
```

### Fact Relationships
```typescript
import { FactTriple } from '../shared';

<FactTriple
  leftEntity={{ uid: 12345, name: 'Car' }}
  relation={{ uid: 1146, name: 'is a specialization of' }}
  rightEntity={{ uid: 67890, name: 'Vehicle' }}
  factUid={999001}
  onEntityClick={(uid) => console.log('Navigate to entity:', uid)}
/>
```

### Panel Layout
```typescript
import { PanelChrome, ValidationIndicator } from '../shared';

<PanelChrome
  title="Entity Details"
  subtitle="Physical Object"
  actions={[
    <ValidationIndicator status="success" tooltip="Data validated" />
  ]}
  onClose={() => console.log('Panel closed')}
>
  {/* Panel content */}
</PanelChrome>
```

### Property Display
```typescript
import { PropertyList } from '../shared';

<PropertyList
  properties={[
    { key: 'Name', value: 'Car', type: 'text' },
    { key: 'UID', value: 12345, type: 'uid' },
    { key: 'Categories', value: ['Vehicle', 'Transport'], type: 'list' },
  ]}
  onPropertyUpdate={(key, value) => console.log('Update:', key, value)}
/>
```

## Integration with Existing Components

### Phase 1: Gradual Adoption (Recommended)
1. Start using shared components in new implementations
2. Replace individual display elements (UIDs, entity names) with shared components
3. Gradually refactor existing components to use shared patterns

### Phase 2: Full Integration
1. Update `KindDetails` and `IndividualDetails` to use `PanelChrome`
2. Replace existing definition display with `DefinitionDisplay`
3. Integrate `CollectionChips` for collection management
4. Use `PropertyList` for entity property display

### Example Integration
```typescript
// Before: Custom entity display
<Typography>{entity.name}</Typography>

// After: Using shared component
<EntityBadge 
  entity={entity} 
  size="small" 
  showIcon={true} 
/>
```

## File Structure
```
shared/
├── index.ts                 # Main exports
├── types.ts                 # TypeScript interfaces
├── styles.ts                # Styling system
├── PanelChrome.tsx         # Layout wrapper
├── EntityBadge.tsx         # Entity display
├── UIDChip.tsx             # UID display
├── FactTriple.tsx          # Fact relationships
├── CollectionChips.tsx     # Collection management
├── DefinitionDisplay.tsx   # Definition formatting
├── ValidationIndicator.tsx # Status display
├── PropertyList.tsx        # Property display
├── RelatedFactsTable.tsx   # Facts table
└── README.md               # This file
```

## Next Steps

This shared architecture is designed to support:
1. **RLC-153**: Panel routing and selection state management
2. **RLC-154**: Enhanced entity panels with new chrome and features
3. **RLC-155**: Restored functionality with copy-to-clipboard
4. **RLC-156-159**: New panel types (Fact, Multi-Entity, Multi-Fact, Mixed)
5. **RLC-160**: Collection management integration
6. **RLC-161**: Performance optimization and testing

## Development Notes

- All components use Material-UI's `sx` prop for styling consistency
- Components are designed to be tree-shakeable for optimal bundle size  
- TypeScript interfaces support the full semantic model type hierarchy
- Accessibility features are built into interactive components
- Error boundaries and loading states are handled consistently

The shared architecture provides a solid foundation for the unified selection details panel system while maintaining flexibility for future enhancements.