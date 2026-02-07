# ADR-008: Portal WebSocket Client Wrappers Are Architecturally Necessary

**Date**: 2025-07-31  
**Status**: Accepted  
**Context**: Analysis of RLC-163 proposing removal of Portal WebSocket client wrappers  
**Decision**: Portal WebSocket client wrappers serve critical architectural purposes and should be preserved

## Context

During development, a question was raised about the necessity of Portal's WebSocket client wrapper services:
- `ApertureWebSocketClientService`
- `NousWebSocketClientService`  
- `PrismWebSocketClientService`

These services wrap the shared WebSocket clients from `@relica/websocket-clients` package. Linear issue RLC-163 proposed removing these wrappers as "duplicate abstractions" that create unnecessary complexity.

Initial analysis suggested this might be valid technical debt, but deeper architectural review revealed these wrappers serve essential purposes in the Portal service's role as an API gateway.

## Decision

**Portal WebSocket client wrappers are architecturally necessary and should be preserved.**

These are not duplicate abstractions but essential service adapters that enable Portal's gateway functionality.

## Consequences

### Positive

1. **Event Architecture Preserved**: Real-time event forwarding from services to frontend clients continues to work
2. **Clean Separation of Concerns**: Portal maintains its adapter layer without coupling to raw service clients
3. **Type Safety**: Portal-specific API contracts (number vs string types) are maintained
4. **Consistent Error Handling**: Standardized error responses across all service interactions
5. **Architectural Integrity**: Gateway pattern remains intact

### Negative

1. **Additional Layer**: Does add one more layer of abstraction
2. **Maintenance Overhead**: Wrappers need to be updated when shared clients change
3. **Code Volume**: More files to maintain in Portal service

## Technical Analysis

### Event Forwarding Architecture

Portal wrappers serve as the **event bridge** between backend services and frontend clients:

```typescript
// In ApertureWebSocketClientService.onModuleInit()
this.apertureClient.on(ApertureEvents.LOADED_FACTS, (payload) => {
  this.logger.debug(`Received aperture.facts/loaded event`);
  if (!this.portalGateway) {
    this.logger.warn("PortalGateway not set, cannot forward event");
    return;
  }
  // Forward event directly to ALL connected frontend clients
  this.portalGateway.server.emit(PortalSystemEvents.LOADED_FACTS, {
    payload,
  });
});
```

Without these wrappers, there would be **no clean architectural way** to:
- Subscribe to backend service events
- Forward them to all connected frontend WebSocket clients
- Maintain the event forwarding logic in a centralized location

### API Adapter Pattern

Portal wrappers provide **Portal-specific API contracts**:

```typescript
// Shared client (generic)
async getEnvironment(userId: string, environmentId?: string): Promise<any>

// Portal wrapper (Portal-specific)
async getEnvironment(userId: number, environmentId: number = undefined): Promise<any>
```

This adaptation provides:
- **Type safety**: Portal consistently uses numbers for IDs
- **Default values**: Portal-specific parameter defaults
- **Consistent interfaces**: All Portal services use the same patterns

### Error Handling Standardization

Portal wrappers ensure **consistent error responses**:

```typescript
const result = await this.apertureClient.getEnvironment(
  userId.toString(),
  environmentId?.toString(),
);
if (!result.success && result.error) {
  throw new Error(result.error.message || "Failed to get environment");
}
return result.data || result;
```

This guarantees Portal consumers receive predictable error formats regardless of underlying service client implementation.

### Architecture Diagram

```
Frontend WebSocket Clients
           ↕ (real-time events)
    Portal Gateway
           ↕ (via wrappers)
Portal WebSocket Wrappers ← Event forwarding logic
           ↕ (adapted APIs)
Shared WebSocket Clients
           ↕ (raw service communication)
   Backend Services
```

## Alternatives Considered

### Option 1: Remove Wrappers, Use Shared Clients Directly
- **Pros**: Fewer files, direct service communication
- **Cons**: 
  - Breaks event forwarding architecture
  - Couples Portal Gateway to multiple service clients
  - Loses type safety and consistent error handling
  - No clean place for Portal-specific adaptations
- **Why rejected**: Would break core gateway functionality

### Option 2: Move Event Logic to Portal Gateway
- **Pros**: Centralizes event handling in one place
- **Cons**:
  - Violates single responsibility principle
  - Makes Gateway massive and complex
  - Couples Gateway directly to all service clients
  - Loses adapter pattern benefits
- **Why rejected**: Creates architectural anti-pattern

### Option 3: Enhance Shared Clients with Portal Features
- **Pros**: Single implementation location
- **Cons**:
  - Pollutes shared clients with Portal-specific logic
  - Breaks separation of concerns
  - Makes shared clients less reusable
  - Couples generic clients to Portal needs
- **Why rejected**: Violates shared library principles

## Lessons Learned

1. **Gateway Pattern Complexity**: API gateways require adapter layers for clean service integration
2. **Event Architecture**: Real-time event forwarding requires dedicated infrastructure
3. **Service Boundaries**: Each service layer serves specific architectural purposes
4. **Type Safety Value**: Consistent type contracts across service boundaries prevent runtime errors
5. **Analysis Depth Required**: Initial impressions of "duplicate code" require deeper architectural analysis

## Future Considerations

1. **Wrapper Enhancement**: Consider adding more sophisticated error handling or retry logic
2. **Event System Evolution**: Monitor for better event forwarding patterns
3. **Type Contract Standardization**: Evaluate standardizing ID types across all services
4. **Documentation**: Improve documentation explaining wrapper necessity to prevent future confusion
5. **Template Creation**: Create template for new service wrappers following established patterns

## References

- [Linear Issue RLC-163](https://linear.app/systema-relica/issue/RLC-163)
- [Portal AODF Documentation](../../packages/portal/AODF.md)
- [WebSocket Contracts README](../../packages/websocket-contracts/README.md)
- [Service Dependency Diagrams](../../SERVICE_DEPENDENCY_DIAGRAMS.md)
- [Development Scratchpad](../../SCRATCHPAD_RLC-163.md)

## Decision

**Portal WebSocket client wrappers will be preserved** as they serve essential architectural functions:

1. **Event Forwarding**: Enable real-time communication between services and frontend
2. **API Adaptation**: Provide Portal-specific type contracts and error handling
3. **Separation of Concerns**: Maintain clean gateway architecture patterns
4. **Service Isolation**: Keep Portal decoupled from raw service client implementations

Any future proposals to modify this architecture must address how these critical functions would be preserved while improving the overall design.