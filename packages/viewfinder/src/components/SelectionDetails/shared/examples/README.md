# Integration Examples

This directory contains examples demonstrating how to integrate existing SelectionDetails components with the new shared architecture.

## EnhancedIndividualName.tsx

Enhanced version of the original `display/IndividualName.tsx` component showcasing shared component integration:

### Key Improvements

1. **Shared Component Usage**:
   - `UIDChip` for consistent UID display with copy functionality
   - `ValidationIndicator` for loading/success/error states
   - `panelStyles` for consistent theming

2. **Enhanced UX**:
   - Loading states during async operations
   - Error handling with user feedback
   - Improved accessibility with proper labels
   - Better visual feedback and states

3. **Code Quality**:
   - Proper TypeScript typing
   - Consistent styling patterns
   - Error boundary handling
   - Cleaner component structure

### Comparison

| Feature | Original IndividualName | Enhanced Version |
|---------|-------------------------|------------------|
| UID Display | None | Shared UIDChip with copy |
| Loading States | None | ValidationIndicator |
| Error Handling | Basic | User-friendly with states |
| Styling | Inline Grid system | Shared panelStyles |
| Accessibility | Limited | Improved labels/feedback |
| TypeScript | Basic props | Comprehensive typing |

### Usage

```typescript
import EnhancedIndividualName from './shared/examples/EnhancedIndividualName';

<EnhancedIndividualName
  uid={12345}
  name="Car"
  editable={true}
/>
```

## Integration Strategy

This example demonstrates the **gradual adoption** approach recommended for integrating shared components:

1. **Start Small**: Begin with utility components (UIDChip, ValidationIndicator)
2. **Add Styling**: Use shared styles for consistency
3. **Enhance UX**: Add loading states and better error handling
4. **Improve Accessibility**: Better labels and ARIA support
5. **Full Replacement**: Eventually replace entire component with shared patterns

## Next Steps

Similar enhancement patterns can be applied to:
- `display/Definition.tsx` → Enhanced with `DefinitionDisplay`
- `display/Collection.tsx` → Enhanced with `CollectionChips`
- `display/Classification.tsx` → Enhanced with `EntityBadge`
- Panel components → Enhanced with `PanelChrome`

The shared architecture provides the foundation for consistent, feature-rich components across all selection detail panels.