# Shared Component Tests

This directory contains unit tests for the shared selection details components.

## Test Coverage

### Implemented Tests
- **EntityBadge.test.tsx**: Tests entity display, sizing, nature styling, and icon rendering
- **UIDChip.test.tsx**: Tests UID display, clipboard functionality, success feedback, and error handling
- **ValidationIndicator.test.tsx**: Tests all status states, ARIA labels, messages, and tooltips

### Test Structure
Each test file follows consistent patterns:
- Component rendering tests
- Props variation tests  
- Interaction behavior tests
- Accessibility tests (ARIA labels, roles)
- Error handling tests

### Running Tests
Viewfinder runs every `*.test.ts(x)` under `src`, so a new file here needs no setup
beyond `import "@testing-library/jest-dom"` when it uses its matchers.

```bash
# Run all shared component tests
yarn workspace @relica/viewfinder test SelectionDetails/shared

# Run specific component tests
yarn workspace @relica/viewfinder test EntityBadge
yarn workspace @relica/viewfinder test UIDChip
yarn workspace @relica/viewfinder test ValidationIndicator
```

### Test Dependencies
- **@testing-library/react**: Component rendering and interaction testing
- **@testing-library/jest-dom**: Extended matchers for DOM assertions
- **jest**: Test runner and mocking framework

### Testing Considerations

#### Material-UI Components
- Tests focus on behavior rather than specific Material-UI implementation details
- Accessibility features (ARIA labels, roles) are tested to ensure proper usage
- Visual styling tests are minimal since MUI handles most styling consistency

#### Async Operations
- UIDChip clipboard operations use proper async/await testing patterns
- Mock implementations for browser APIs (clipboard, execCommand)
- Proper cleanup between tests to avoid interference

#### Accessibility
- All interactive components test ARIA labels and roles
- Screen reader compatibility through semantic HTML structure
- Keyboard navigation support (where applicable)

### Expanding Test Coverage

#### Additional Components Needing Tests
- **PanelChrome**: Layout, actions, close functionality
- **FactTriple**: Entity display, click handling, relationship formatting
- **CollectionChips**: Add/remove functionality, dropdown interaction
- **DefinitionDisplay**: Edit mode, pagination, definition formatting
- **PropertyList**: Property editing, type handling, validation
- **RelatedFactsTable**: Sorting, filtering, pagination, search

#### Test Scenarios to Add
1. **Integration Tests**: Testing component combinations
2. **Theme Tests**: Verifying consistent styling application
3. **Responsive Tests**: Component behavior at different viewport sizes
4. **Performance Tests**: Rendering performance with large datasets
5. **Error Boundary Tests**: Component behavior with invalid props

### Mock Data Patterns

#### Entity Mock
```typescript
const mockEntity = {
  uid: 12345,
  name: 'Test Entity',
  nature: 'kind' as const,
  category: 'physical-object' as const,
};
```

#### Fact Mock
```typescript
const mockFact = {
  fact_uid: 999001,
  lh_object_uid: 12345,
  lh_object_name: 'Car',
  rel_type_uid: 1146,
  rel_type_name: 'is a specialization of',
  rh_object_uid: 67890,
  rh_object_name: 'Vehicle',
  collection_uid: 500001,
  collection_name: 'Vehicles',
};
```

#### Definition Mock
```typescript
const mockDefinition = {
  fact_uid: 888001,
  partial_definition: 'A car is a vehicle',
  full_definition: 'A car is a vehicle designed for transportation',
};
```

### Future Enhancements

1. **Visual Regression Tests**: Screenshot-based testing for consistent visual appearance
2. **Performance Monitoring**: Automated performance regression detection
3. **Cross-Browser Tests**: Ensure compatibility across different browsers
4. **Accessibility Audits**: Automated accessibility testing integration
5. **Documentation Tests**: Ensure examples in documentation are working

The test foundation provides confidence in component reliability while remaining maintainable and focused on critical functionality.