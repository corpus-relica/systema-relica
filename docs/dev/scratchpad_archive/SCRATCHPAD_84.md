# 🔌 Implement Standardized WebSocket Communication Patterns - #RLC-84

## Issue Details
- Linear URL: https://linear.app/systema-relica/issue/RLC-84/implement-standardized-websocket-communication-patterns
- Status: In Progress
- Priority: Not specified
- Labels: []

## Description
Implement the standardized WebSocket communication patterns developed in the Clojure architecture across all TypeScript services. This is part of the larger Epic: Migrate Clojure Architecture Back to TypeScript (#RLC-82).

### Current State
- Inconsistent message formats between services
- Ad-hoc WebSocket implementations
- No standardized error handling
- Mixed REST and WebSocket usage

### Target State
- Standardized message format: `domain/action` (keeping current format)
- Consistent request/response patterns
- Unified error handling
- WebSocket-first architecture with REST as fallback

## Acceptance Criteria
- [ ] All services use standardized WebSocket message format
- [ ] Base WebSocket gateway class implemented and used by all services
- [ ] Socket.IO callback pattern enhanced with proper timeouts and error handling
- [ ] Error handling middleware in place
- [ ] Connection resilience improvements implemented
- [ ] WebSocket testing utilities created
- [ ] All services updated to use new patterns
- [ ] WebSocket API documented for each service

## Branch Strategy
- Base branch: develop-ts
- Feature branch: feature/rlc-84-implement-standardized-websocket-communication-patterns
- Current branch: develop-ts

## Precision Implementation Checklist
- [x] Setup: Create and checkout feature branch from develop-ts
- [x] Create Base Gateway Infrastructure in websocket-contracts package
  - [x] Design abstract BaseGateway class extending NestJS gateway
    - [x] Common @WebSocketGateway() configuration
    - [x] Standard @OnGatewayInit, @OnGatewayConnection, @OnGatewayDisconnect handlers
    - [x] Leverage Socket.IO server instance provided by NestJS
  - [x] Implement error response utilities
  - [x] Add message validation hooks
  - [x] Create request tracking system
- [x] Implement Standardized Error Handling System
  - [x] Define error code enumeration
  - [x] Create error response factory
  - [x] Standardize error shapes across services
  - [x] Add error categorization (retryable vs non-retryable)
- [ ] Enhance Request/Response Pattern (leveraging Socket.IO callbacks)
  - [ ] Continue using Socket.IO's built-in acknowledgment callbacks (already working!)
  - [ ] Add request ID for logging/debugging purposes only (not for correlation)
  - [ ] Enhance timeout handling using Socket.IO's timeout feature
  - [ ] Improve error handling for callback timeouts
  - [ ] Add request/response logging with IDs for debugging
- [x] Enhance Connection Robustness (per issue #139, leveraging Socket.IO)
  - [x] Client-side (BaseWebSocketClient) configuration:
    - [x] Set reconnectionAttempts: Infinity
    - [x] Configure reconnectionDelayMax: 30000 (Socket.IO's built-in exponential backoff)
    - [x] Set proper timeout values
  - [x] Server-side (NestJS @WebSocketGateway) configuration:
    - [x] Configure Socket.IO server options in gateway decorators
    - [x] Set pingInterval and pingTimeout for heartbeat
    - [x] Handle connection lifecycle via @OnGatewayConnection/@OnGatewayDisconnect
  - [x] Add intelligent logging wrapper around Socket.IO events (both sides)
    - [x] Track reconnection attempts and reduce log level after N failures
    - [x] Log connect/disconnect/reconnect events appropriately
  - [x] Implement message queue for offline scenarios (client-side)
    - [x] Buffer messages when socket.connected === false
    - [x] Flush queue on 'connect' event
  - [x] Leverage Socket.IO's connection management (no custom state machine needed)
    - [x] Client: Use socket.connected, socket.disconnected properties
    - [x] Server: Use Socket instance state in NestJS gateway
    - [x] Both: Listen to standard Socket.IO lifecycle events
- [x] Create Message Validation Decorators
  - [x] Design @ValidateMessage(schema) decorator
  - [x] Implement automatic validation middleware
  - [x] Create consistent validation error responses
- [ ] Update All Services to Use New Infrastructure
  - [ ] Portal gateway refactoring
  - [x] Archivist gateway refactoring
  - [ ] Clarity gateway refactoring
  - [ ] Aperture gateway refactoring
  - [ ] Prism gateway refactoring
  - [ ] Shutter gateway refactoring
  - [ ] Update all WebSocket clients
- [ ] Testing: Create comprehensive WebSocket test suite
  - [ ] Unit tests for base classes
  - [ ] Integration tests for message flow
  - [ ] Connection resilience tests
  - [ ] Error handling tests
- [ ] Documentation: Update WebSocket API docs
  - [ ] Document base gateway usage
  - [ ] Create migration guide
  - [ ] Update service-specific WebSocket docs
- [ ] Final: Self-review and cleanup

## Technical Notes
### Already Implemented
- `@relica/websocket-contracts` package with `domain/action` format
- Base message types with TypeScript interfaces and Zod schemas
  - BaseMessage includes `id`, `type`, `correlationId` fields
  - BaseRequest/BaseResponse/BaseEvent types defined
- Response utilities: `toResponse()` and `toErrorResponse()` with correlationId support
- Contract-first approach with actions as topics
- JSON-only communication (per ADR-001)
- Service-specific WebSocket clients extending BaseWebSocketClient
- BaseWebSocketClient exists with:
  - Basic reconnection (5 attempts, 1s delay)
  - Socket.IO callback-based request/response
  - 30s request timeout
- Consistent gateway pattern: try/catch wrapping handlers with toResponse/toErrorResponse

### Key Areas Needing Work
1. **Base Gateway Class** - Each gateway repeats the same try/catch pattern for every action
   - Every handler: `try { result = handler(); return toResponse(result, message.id); } catch { return toErrorResponse(error, message.id); }`
   - No shared base class to eliminate this boilerplate
2. **Error Standardization** - toResponse/toErrorResponse exist but missing:
   - Error code enumeration (currently just error strings)
   - Error categorization (retryable vs non-retryable)
   - Consistent error shapes/metadata
3. **Request/Response Pattern** - Socket.IO callbacks work well, just need polish:
   - Add request ID for debugging/logging (not correlation - Socket.IO handles that)
   - Better timeout configuration
   - Improved error handling for failed callbacks
4. **Connection Resilience** - Current config is too limited:
   - Only 5 reconnection attempts (then gives up permanently)
   - Fixed 1s delay (no exponential backoff)
   - No message queuing during disconnection
   - No intelligent logging (all reconnects log at same level)
5. **Validation Middleware** - No WebSocket message validation:
   - REST endpoints have ValidationPipe
   - WebSocket messages have no automatic validation
   - Zod schemas exist but must be called manually

### Implementation Strategy
- Maintain `domain/action` format (working well)
- Keep Socket.IO callbacks for request/response (don't reinvent correlation)
- Focus on reducing boilerplate in service gateways
- All services need updates for connection resilience
- No backward compatibility concerns - focus on achieving goal state
- Leverage Socket.IO features where possible

## Questions/Blockers
- ~~Should we implement the circuit breaker pattern now or defer to a future iteration?~~ → Deferred
- ~~Do we need to maintain any REST endpoints during the transition?~~ → No, except Portal/Shutter
- ~~How do we handle migration of existing WebSocket connections during deployment?~~ → Don't worry about backward compatibility
- ~~Should heartbeat interval be configurable per service or standardized?~~ → Standardized

## Work Log

### Session 1 - Starting Implementation
- ✅ Checked out feature branch `feature/rlc-84-implement-standardized-websocket-communication-patterns`
- ✅ Created Base Gateway Infrastructure in websocket-contracts package:
  - Added NestJS dependencies (@nestjs/common, @nestjs/websockets)
  - Created `BaseGateway` abstract class with:
    - Standard WebSocket configuration via `createGatewayConfig()`
    - Common lifecycle handlers (init, connect, disconnect)
    - `handleMessage()` wrapper for consistent try/catch and response formatting
    - Built-in health check and ping handlers
    - Broadcasting and room management utilities
  - Created validation decorators:
    - `@ValidateMessage(schema)` for handler-level validation
    - `ValidatedPayload` parameter decorator
    - `@LogWebSocketCall()` for request/response logging
  - Created standardized error handling:
    - `ErrorCode` enum for error categorization
    - `WebSocketError` class with retryable/non-retryable flags
    - `WebSocketErrors` factory for common error types
    - `normalizeError()` utility for error conversion
  - Successfully built package with new additions

**Decisions Made:**
- Added NestJS as direct dependency to websocket-contracts (not just peer dep)
- BaseGateway uses abstract `server: Server` property - actual services will inject via `@WebSocketServer()`
- Leveraged existing `toResponse()`/`toErrorResponse()` utilities
- Error codes follow HTTP-like patterns (4xx client errors, 5xx server errors)

### Archivist Gateway Refactoring
- ✅ Updated Archivist gateway to extend BaseGateway
- Changed from implementing interfaces to extending BaseGateway class
- Replaced all try/catch blocks with `handleMessage()` wrapper
- Reduced boilerplate from ~700 lines to ~450 lines
- All handlers now have consistent error handling and logging
- Special handling for handlers that expect full message vs just payload

### Connection Resilience Improvements
- ✅ Updated BaseWebSocketClient configuration:
  - Changed from 5 reconnection attempts to infinite (`reconnectionAttempts: Infinity`)
  - Added exponential backoff with max 30 seconds (`reconnectionDelayMax: 30000`)
  - Added randomization factor to prevent thundering herd
  - Increased connection timeout to 20 seconds
- ✅ Added intelligent logging:
  - First 5 reconnection attempts log as warnings
  - After that, only log every 10th attempt to reduce spam
  - Only log first 3 reconnection errors
- ✅ Implemented message queueing:
  - Messages sent while disconnected are queued
  - Queue automatically flushes when connection is restored
  - Promises are properly resolved/rejected when queued messages complete
- ✅ Enhanced reconnection handling:
  - Track reconnection attempts
  - Log successful reconnections with attempt count
  - Automatic queue flushing on reconnect
