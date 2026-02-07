# ADR-006: Functional Dependency Injection for UI Integrations

**Date**: 2025-07-26  
**Status**: Accepted  
**Context**: Need for clean separation of concerns in UI component integrations  
**Decision**: Adopt functional dependency injection pattern for UI system extensions

## Context

During the implementation of WebSocket-based query execution in fact-search-ui (RLC-138), we needed to integrate WebSocket communication capabilities from the Knowledge Integrator into the fact-search-ui component without creating tight coupling or violating separation of concerns.

### Problem Statement
- UI components should not directly manage WebSocket connections or system-level communication
- Components need access to system capabilities (query execution, data fetching) without importing entire client libraries
- Integration patterns should be testable, mockable, and maintainable
- Architecture should support clean boundaries between UI logic and system infrastructure

### Constraints
- fact-search-ui is a standalone package that should remain UI-focused
- Knowledge Integrator manages WebSocket connections and authentication state
- Integration must maintain backward compatibility with existing HTTP-based workflows
- Solution should be scalable to other UI integration scenarios

## Decision

**Adopt functional dependency injection as the standard pattern for UI system integrations**, where parent components inject specific capability functions rather than entire service objects.

## Consequences

### Positive

1. **Clean Separation of Concerns**: UI components focus purely on presentation logic while parent systems manage infrastructure
2. **Enhanced Testability**: Easy to mock injected functions for unit testing without complex service mocking
3. **Reduced Coupling**: Components depend on function signatures, not implementation details or service architectures
4. **Explicit Dependencies**: Function injection makes component requirements immediately visible in interfaces
5. **Flexible Context Management**: Parent components can inject context (userId, environmentId) automatically
6. **Backward Compatibility**: Components can provide fallback behavior when functions aren't injected

### Negative

1. **Prop Threading**: Functions must be passed through component hierarchies, potentially creating verbose prop chains
2. **Runtime Dependency**: Component capabilities depend on parent injection; missing functions can cause runtime failures
3. **Interface Maintenance**: Function signatures become contract points requiring careful version management
4. **Debug Complexity**: Tracing issues through injected functions can be more complex than direct service calls

## Technical Analysis

### Architecture Pattern

```typescript
// Parent System (Knowledge Integrator)
const capabilityFunction = async (params: SpecificParams) => {
  // Context management
  // Connection validation  
  // System-level orchestration
  return await systemService.execute(enrichedParams);
};

<UIComponent 
  capabilityFunction={capabilityFunction}
  // other props
/>

// UI Component  
interface ComponentProps {
  capabilityFunction?: (params: SpecificParams) => Promise<Result>;
}

const Component = ({ capabilityFunction }) => {
  const handleAction = async () => {
    if (!capabilityFunction) {
      // Fallback behavior
      return;
    }
    const result = await capabilityFunction(params);
    // Handle result
  };
};
```

### Implementation Example (RLC-138)

```typescript
// Graph.tsx (Knowledge Integrator) - System Context
const executeQuery = async (query: string, options: any = {}) => {
  // Connection state validation
  if (!portalSocket.isConnected()) {
    throw new Error("Not connected to server");
  }
  if (!portalSocket.getAuthenticationStatus()) {
    throw new Error("Authentication required");
  }
  
  // Execute with full context
  return await portalSocket.sendRequest(PortalUserActions.EXECUTE_QUERY, {
    query,
    userId: authStore.userId,        // Context automatically provided
    environmentId: rootStore.environmentId,
    ...options
  });
};

<XXX executeQuery={executeQuery} />

// fact-search-ui - Pure UI Logic  
const performQuery = async (
  query: string,
  executeQueryFn: (query: string, options?: any) => Promise<any>,
  page: number = 1,
  pageSize: number = 50
) => {
  if (!executeQueryFn) {
    // Fallback to HTTP
    return httpQueryExecution(query, page, pageSize);
  }

  const result = await executeQueryFn(query, { page, pageSize });
  return formatForUI(result);
};
```

### Integration Flow

```
Parent System
  ↓ Function injection with context
UI Component  
  ↓ Function invocation
System Implementation
  ↓ Context validation & execution
Backend Services
```

## Alternatives Considered

### Option 1: Direct Service Injection
- **Pros**: Direct access to full service capabilities, simpler prop passing
- **Cons**: Tight coupling, complex testing, requires UI components to understand service architecture
- **Why rejected**: Violates separation of concerns, makes components harder to test and reuse

### Option 2: Event Bus Pattern
- **Pros**: Completely decoupled communication, no prop threading
- **Cons**: Implicit dependencies, harder to trace, potential memory leaks, debugging complexity
- **Why rejected**: Too much indirection for simple capability injection needs

### Option 3: Context API Provider
- **Pros**: No prop threading, global availability
- **Cons**: Global state pollution, testing complexity, unclear dependencies
- **Why rejected**: Overkill for specific capability injection, reduces explicitness

### Option 4: Hook-Based Integration
- **Pros**: React-idiomatic, encapsulated logic
- **Cons**: Requires hooks throughout component tree, harder to mock, framework-specific
- **Why rejected**: Less flexible than function injection, complicates testing

## Lessons Learned

1. **Function Signature Design**: Capability functions should have clear, stable signatures with optional parameters for extensibility
2. **Error Propagation**: Parent systems should handle system-level errors (connection, auth) while UI handles presentation errors
3. **Context Enrichment**: Parent systems should automatically provide context (user, environment) rather than requiring UI to manage it
4. **Fallback Patterns**: UI components should gracefully handle missing injected functions with appropriate fallback behavior
5. **Type Safety**: TypeScript interfaces for injected functions provide compile-time contract validation

## Future Considerations

### When to Apply This Pattern
- UI components need system-level capabilities (data fetching, communication, authentication)
- Clear separation between UI logic and system infrastructure is required
- Component reusability across different system contexts is important
- Testing isolation is a priority

### When to Consider Alternatives
- Single-use components tightly coupled to specific services
- Simple prop passing becomes excessively verbose (>3 levels deep)
- Performance-critical paths where function call overhead matters
- Framework-specific integrations where idiomatic patterns are preferred

### Scaling Considerations
- **Function Grouping**: For multiple related capabilities, consider grouping into capability objects
- **Middleware Pattern**: For cross-cutting concerns (logging, error handling), consider function middleware
- **Performance**: Monitor for performance implications with deeply nested prop threading

## References

- [RLC-138: Phase 3 WebSocket Integration](https://linear.app/systema-relica/issue/RLC-138)
- [SCRATCHPAD_138.md: Implementation Details](../scratchpad_archive/SCRATCHPAD_138.md)
- [Commits: bdb2a01, 40c2166, a2cee4f](../../..)
- [Clean Architecture Principles](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html)
- [Dependency Injection in Frontend Applications](https://martinfowler.com/articles/injection.html)

## Decision

**Functional dependency injection is adopted as the standard pattern for UI system integrations** in Systema Relica. This pattern should be used when:

1. UI components need system-level capabilities
2. Clean separation of concerns is required  
3. Testability and maintainability are priorities
4. Component reusability across contexts is desired

**Action Items**:
- Document this pattern in developer onboarding materials
- Update component interface guidelines to include capability injection patterns
- Create reusable utility functions for common injection scenarios (authentication, data fetching)
- Establish code review checklist items for proper function injection implementation