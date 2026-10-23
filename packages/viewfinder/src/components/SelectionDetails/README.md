# SelectionDetails - Panel Routing and State Management

This document describes the new panel routing system implemented in RLC-153, part of the larger RLC-147 enhancement.

## Overview

The SelectionDetails component now supports unified routing for different selection types:
- Single entity selection (existing functionality)
- Single fact/edge selection (new)
- Multi-entity selection (new)
- Multi-fact selection (new) 
- Mixed selections (new)

## Architecture

### Core Components

- **SelectionDetails/index.tsx** - Main router component that determines which panel to show
- **useSelectionState hook** - Manages selection state from react-admin stores
- **Panel components** - Individual panels for different selection types

### Selection State Management

The system uses react-admin's `useStore` pattern extended with multi-selection support:

```typescript
// Single selections (existing)
selectedNode: number | null
selectedEdge: number | null

// Multi-selections (new) 
selectedNodes: number[]
selectedEdges: number[]
```

### Panel Types

```typescript
enum PanelType {
  NONE = 'none',                   // No selection
  ENTITY = 'entity',               // Single node
  FACT = 'fact',                   // Single edge  
  MULTI_ENTITY = 'multi-entity',   // Multiple nodes
  MULTI_FACT = 'multi-fact',       // Multiple edges
  MIXED = 'mixed',                 // Mixed selection
  INCOMPATIBLE = 'incompatible'    // Error state
}
```

## Data Flow

1. **Selection Input** - User selects nodes/edges in graph
2. **State Update** - Selection stored in react-admin stores
3. **State Processing** - `useSelectionState` hook processes stores into unified state
4. **Panel Routing** - Router determines appropriate panel type
5. **Panel Rendering** - Specific panel component renders with data

## File Structure

```
SelectionDetails/
├── index.tsx                    // Main router component
├── types/
│   └── selection-state.ts       // TypeScript interfaces
├── hooks/
│   ├── useSelectionState.ts     // Selection state management
│   ├── useEntityDetails.ts      // Entity data fetching
│   ├── useFactDetails.ts        // Fact data fetching
│   ├── useCollections.ts        // Collection operations
│   └── index.ts                 // Hook exports
├── panels/
│   ├── NullPanel.tsx           // No/incompatible selection
│   ├── MinimalMixedPanel.tsx   // Mixed selection display
│   └── index.ts                // Panel exports
├── shared/                      // Shared components (from RLC-152)
├── KindDetails/                 // Existing entity panels
├── IndividualDetails/           // Existing entity panels
└── __tests__/
    └── useSelectionState.test.ts // Unit tests
```

## Panel Routing Logic

The router uses a switch statement based on `activePanel`:

```typescript
switch (activePanel) {
  case PanelType.NONE:
    return <NullPanel message="No entity selected" />;
    
  case PanelType.ENTITY:
    // Route to KindDetails or IndividualDetails based on entity type
    
  case PanelType.FACT:
    // TODO: Future implementation in RLC-156
    
  case PanelType.MULTI_ENTITY:
    // TODO: Future implementation in RLC-157
    
  case PanelType.MULTI_FACT:
    // TODO: Future implementation in RLC-158
    
  case PanelType.MIXED:
    return <MinimalMixedPanel />; // Minimal implementation
    
  default:
    return <NullPanel message="Incompatible selection" />;
}
```

## Data Integration

### Clarity2 Semantic Models

All panels consume data from Clarity2's semantic model API:

- **Entities**: `ClarityActions.MODEL_GET` / `MODEL_GET_BATCH`
- **Facts**: Same API - facts are also semantic models in Clarity2
- **Types**: `SemanticModel` from `@relica/clarity2/src/types/semantic-models`

### Data Fetching Hooks

- `useEntityDetails(uid)` - Single entity semantic model
- `useEntityDetailsBatch(uids)` - Multiple entities
- `useFactDetails(factUid)` - Single fact semantic model  
- `useFactDetailsBatch(factUids)` - Multiple facts
- `useEntityCollections(entityUid)` - Entity's collections
- `useAllCollections()` - All available collections

## Implementation Status

### ✅ Completed (RLC-153)
- Panel routing infrastructure
- State management system
- Multi-selection store support
- NullPanel for empty/incompatible states
- MinimalMixedPanel for mixed selections
- Hook structure for data fetching
- Smooth loading state transitions

### 🔄 Future Implementation
- **RLC-154**: Enhanced entity panels with new chrome
- **RLC-155**: Restore commented functionality, add copy-to-clipboard
- **RLC-156**: Fact Panel for edge selection
- **RLC-157**: Multi-Entity Panel
- **RLC-158**: Multi-Fact Panel  
- **RLC-159**: Mixed Selection Panel (detailed)
- **RLC-160**: Collection management integration
- **RLC-161**: Performance optimization and testing

## Usage Examples

### Basic Entity Selection
```typescript
// User clicks single node in graph
// selectedNode store updated
// Router shows KindDetails or IndividualDetails
```

### Mixed Selection (Current)
```typescript
// User selects nodes and edges
// Router shows MinimalMixedPanel with UID chips
// Detailed mixed panel comes in RLC-159
```

### Future Multi-Selection
```typescript
// User selects multiple nodes
// Router will show MultiEntityPanel (RLC-157)
// Rich comparison and batch operations
```

## Testing

Unit tests verify the panel routing logic:
```bash
yarn workspace @relica/viewfinder test useSelectionState
```

Integration testing will expand in RLC-161.

## Migration Notes

### From Old SelectionDetails
- Existing entity panels (KindDetails, IndividualDetails) work unchanged
- New routing layer is additive, not destructive
- Same data sources and contracts maintained

### For Future Development
- Panel components should extend shared chrome from RLC-152
- Use Clarity2 semantic models consistently
- Follow established patterns for data fetching hooks

## Troubleshooting

### Panel Not Showing
1. Check selection state in React DevTools
2. Verify store values: `selectedNode`, `selectedEdge`, etc.
3. Debug `useSelectionState` hook output

### Wrong Panel Type
1. Review `determinePanelType` logic
2. Check selection combination edge cases
3. Ensure stores are initialized properly

### Data Not Loading
1. Verify Clarity2 socket connection
2. Check WebSocket contract alignment
3. Review semantic model API responses

---

**Related Issues**: RLC-147, RLC-152  
**Next Issues**: RLC-154 through RLC-161  
**Implementation**: RLC-153 - Panel routing and selection state management