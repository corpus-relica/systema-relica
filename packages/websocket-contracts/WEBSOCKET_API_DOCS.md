# WebSocket API Documentation

This document provides comprehensive documentation for all WebSocket APIs across the Relica system. Each service exposes standardized WebSocket endpoints for real-time communication.

## Table of Contents

- [General Concepts](#general-concepts)
- [Service APIs](#service-apis)
  - [Prism Service](#prism-service)
  - [Archivist Service](#archivist-service)
  - [Aperture Service](#aperture-service)
  - [Clarity Service](#clarity-service)
  - [Portal Service](#portal-service)
  - [NOUS Service](#nous-service)
- [Common Patterns](#common-patterns)
- [Error Handling](#error-handling)
- [Testing](#testing)

## General Concepts

### Message Structure

All WebSocket messages follow a standardized structure:

```typescript
interface BaseMessage {
  action: string;           // Action identifier (e.g., 'setup/get-status')
  data: any;               // Action-specific payload
  correlationId: string;   // Unique identifier for tracking
  timestamp: number;       // Unix timestamp in milliseconds
}

interface BaseRequest extends BaseMessage {
  // Request-specific fields (if any)
}

interface BaseResponse extends BaseMessage {
  success: boolean;        // Indicates if operation succeeded
  error?: string;         // Error message if success is false
}
```

### Action Naming Convention

Actions follow the pattern: `domain/action-name`

Examples:
- `setup/get-status`
- `fact/create`
- `entity/load`
- `environment/clear`

## Service APIs

### Prism Service

**Port**: 3005  
**Namespace**: `/`

The Prism service handles system initialization and health monitoring.

#### Actions

##### `setup/get-status`
Gets the current system setup status.

**Request**:
```typescript
{
  action: 'setup/get-status',
  data: {},
  correlationId: string,
  timestamp: number
}
```

**Response**:
```typescript
{
  action: 'setup/get-status',
  data: {
    isInitialized: boolean,
    databaseConnected: boolean,
    servicesHealthy: boolean,
    currentStep?: string
  },
  correlationId: string,
  timestamp: number,
  success: boolean
}
```

##### `setup/initialize`
Initializes the system setup process.

**Request**:
```typescript
{
  action: 'setup/initialize',
  data: {
    force?: boolean
  },
  correlationId: string,
  timestamp: number
}
```

#### Events

##### `setup/status-changed`
Broadcasted when setup status changes.

**Event**:
```typescript
{
  type: 'setup/status-changed',
  data: {
    isInitialized: boolean,
    databaseConnected: boolean,
    servicesHealthy: boolean,
    currentStep?: string
  },
  timestamp: number,
  source: 'backend'
}
```

---

### Archivist Service

**Port**: 3002  
**Namespace**: `/`

The Archivist service manages knowledge graph data persistence and retrieval.

#### Fact Operations

##### `fact/create`
Creates a new fact in the knowledge graph.

**Request**:
```typescript
{
  action: 'fact/create',
  data: {
    leftHandUID: string,
    relationTypeUID: string,
    rightHandUID: string,
    fullDefinition?: string
  },
  correlationId: string,
  timestamp: number
}
```

**Response**:
```typescript
{
  action: 'fact/create',
  data: {
    id: string,
    leftHandUID: string,
    relationTypeUID: string,
    rightHandUID: string,
    fullDefinition?: string
  },
  correlationId: string,
  timestamp: number,
  success: boolean
}
```

##### `fact/get`
Retrieves a fact by ID.

**Request**:
```typescript
{
  action: 'fact/get',
  data: {
    id: string
  },
  correlationId: string,
  timestamp: number
}
```

##### `fact/batch-get`
Retrieves multiple facts by IDs.

**Request**:
```typescript
{
  action: 'fact/batch-get',
  data: {
    ids: string[]
  },
  correlationId: string,
  timestamp: number
}
```

##### `fact/delete`
Deletes a fact by ID.

**Request**:
```typescript
{
  action: 'fact/delete',
  data: {
    id: string
  },
  correlationId: string,
  timestamp: number
}
```

#### Search Operations

##### `search/general`
Performs a general search across the knowledge graph.

**Request**:
```typescript
{
  action: 'search/general',
  data: {
    query: string,
    limit?: number,
    offset?: number
  },
  correlationId: string,
  timestamp: number
}
```

#### Entity Operations

##### `entity/batch-resolve`
Resolves multiple entities by UIDs.

**Request**:
```typescript
{
  action: 'entity/batch-resolve',
  data: {
    uids: string[]
  },
  correlationId: string,
  timestamp: number
}
```

#### Lineage Operations

##### `lineage/get`
Gets lineage information for an entity.

**Request**:
```typescript
{
  action: 'lineage/get',
  data: {
    uid: string,
    direction?: 'up' | 'down' | 'both'
  },
  correlationId: string,
  timestamp: number
}
```

---

### Aperture Service

**Port**: 3003  
**Namespace**: `/`

The Aperture service manages user environments and working memory.

#### Environment Operations

##### `environment/get`
Gets the current user environment.

**Request**:
```typescript
{
  action: 'environment/get',
  data: {},
  correlationId: string,
  timestamp: number
}
```

##### `environment/list`
Lists all available environments.

**Request**:
```typescript
{
  action: 'environment/list',
  data: {},
  correlationId: string,
  timestamp: number
}
```

##### `environment/create`
Creates a new environment.

**Request**:
```typescript
{
  action: 'environment/create',
  data: {
    name: string,
    description?: string
  },
  correlationId: string,
  timestamp: number
}
```

##### `environment/clear`
Clears all facts from the current environment.

**Request**:
```typescript
{
  action: 'environment/clear',
  data: {},
  correlationId: string,
  timestamp: number
}
```

#### Entity Operations

##### `entity/load`
Loads an entity into the working environment.

**Request**:
```typescript
{
  action: 'entity/load',
  data: {
    uid: string
  },
  correlationId: string,
  timestamp: number
}
```

##### `entity/unload`
Removes an entity from the working environment.

**Request**:
```typescript
{
  action: 'entity/unload',
  data: {
    uid: string
  },
  correlationId: string,
  timestamp: number
}
```

##### `entity/load-multiple`
Loads multiple entities into the working environment.

**Request**:
```typescript
{
  action: 'entity/load-multiple',
  data: {
    uids: string[]
  },
  correlationId: string,
  timestamp: number
}
```

##### `entity/select`
Selects an entity in the working environment.

**Request**:
```typescript
{
  action: 'entity/select',
  data: {
    uid: string
  },
  correlationId: string,
  timestamp: number
}
```

##### `entity/deselect`
Deselects an entity in the working environment.

**Request**:
```typescript
{
  action: 'entity/deselect',
  data: {
    uid: string
  },
  correlationId: string,
  timestamp: number
}
```

#### Hierarchy Operations

##### `subtype/load`
Loads a subtype hierarchy.

**Request**:
```typescript
{
  action: 'subtype/load',
  data: {
    uid: string
  },
  correlationId: string,
  timestamp: number
}
```

##### `subtype/load-cone`
Loads a complete subtype cone.

**Request**:
```typescript
{
  action: 'subtype/load-cone',
  data: {
    uid: string
  },
  correlationId: string,
  timestamp: number
}
```

#### Events

##### `facts/loaded`
Broadcasted when facts are loaded into the environment.

**Event**:
```typescript
{
  type: 'facts/loaded',
  data: {
    facts: Fact[],
    environmentId: string
  },
  timestamp: number,
  source: 'backend'
}
```

##### `entity/selected`
Broadcasted when an entity is selected.

**Event**:
```typescript
{
  type: 'entity/selected',
  data: {
    uid: string,
    environmentId: string
  },
  timestamp: number,
  source: 'backend'
}
```

---

### Clarity Service

**Port**: 3001  
**Namespace**: `/`

The Clarity service provides semantic object mapping and model management.

#### Model Operations

##### `model/get`
Gets a semantic model by ID.

**Request**:
```typescript
{
  action: 'model/get',
  data: {
    id: string
  },
  correlationId: string,
  timestamp: number
}
```

##### `model/batch`
Gets multiple semantic models by IDs.

**Request**:
```typescript
{
  action: 'model/batch',
  data: {
    ids: string[]
  },
  correlationId: string,
  timestamp: number
}
```

##### `model/create`
Creates a new semantic model.

**Request**:
```typescript
{
  action: 'model/create',
  data: {
    name: string,
    description?: string,
    schema: any
  },
  correlationId: string,
  timestamp: number
}
```

##### `model/update`
Updates an existing semantic model.

**Request**:
```typescript
{
  action: 'model/update',
  data: {
    id: string,
    name?: string,
    description?: string,
    schema?: any
  },
  correlationId: string,
  timestamp: number
}
```

#### Kind Operations

##### `kind/get`
Gets a kind definition by ID.

**Request**:
```typescript
{
  action: 'kind/get',
  data: {
    id: string
  },
  correlationId: string,
  timestamp: number
}
```

#### Individual Operations

##### `individual/get`
Gets an individual instance by ID.

**Request**:
```typescript
{
  action: 'individual/get',
  data: {
    id: string
  },
  correlationId: string,
  timestamp: number
}
```

---

### Portal Service

**Port**: 2204  
**Namespace**: `/`

The Portal service acts as the main API gateway and handles user actions.

#### User Actions

##### `user/select-entity`
Selects an entity for viewing.

**Request**:
```typescript
{
  action: 'user/select-entity',
  data: {
    uid: string
  },
  correlationId: string,
  timestamp: number
}
```

##### `user/select-fact`
Selects a fact for viewing.

**Request**:
```typescript
{
  action: 'user/select-fact',
  data: {
    factId: string
  },
  correlationId: string,
  timestamp: number
}
```

##### `user/load-entity`
Loads an entity into the working environment.

**Request**:
```typescript
{
  action: 'user/load-entity',
  data: {
    uid: string
  },
  correlationId: string,
  timestamp: number
}
```

##### `user/clear-entities`
Clears all entities from the working environment.

**Request**:
```typescript
{
  action: 'user/clear-entities',
  data: {},
  correlationId: string,
  timestamp: number
}
```

#### System Events

##### `system/state-initialized`
Broadcasted when the system state is initialized.

**Event**:
```typescript
{
  type: 'system/state-initialized',
  data: {
    environmentId: string,
    timestamp: number
  },
  timestamp: number,
  source: 'backend'
}
```

##### `system/loaded-facts`
Broadcasted when facts are loaded.

**Event**:
```typescript
{
  type: 'system/loaded-facts',
  data: {
    facts: Fact[],
    environmentId: string
  },
  timestamp: number,
  source: 'backend'
}
```

---

### NOUS Service

**Port**: 3006  
**Namespace**: `/`

The NOUS service provides AI/ML capabilities and chat functionality.

#### Chat Operations

##### `chat/process-input`
Processes user chat input.

**Request**:
```typescript
{
  action: 'chat/process-input',
  data: {
    message: string,
    context?: any
  },
  correlationId: string,
  timestamp: number
}
```

**Response**:
```typescript
{
  action: 'chat/process-input',
  data: {
    response: string,
    confidence?: number,
    context?: any
  },
  correlationId: string,
  timestamp: number,
  success: boolean
}
```

##### `chat/generate-response`
Generates an AI response.

**Request**:
```typescript
{
  action: 'chat/generate-response',
  data: {
    prompt: string,
    model?: string,
    parameters?: any
  },
  correlationId: string,
  timestamp: number
}
```

##### `ping`
Health check endpoint.

**Request**:
```typescript
{
  action: 'ping',
  data: {},
  correlationId: string,
  timestamp: number
}
```

**Response**:
```typescript
{
  action: 'ping',
  data: {
    message: 'pong',
    timestamp: number
  },
  correlationId: string,
  timestamp: number,
  success: boolean
}
```

## Common Patterns

### Request-Response Pattern

Most actions follow a request-response pattern:

1. Client sends a request message
2. Server processes the request
3. Server sends a response message with the same `correlationId`

### Event Broadcasting

Services broadcast events for state changes:

1. Service performs an operation
2. Service broadcasts an event to all connected clients
3. Clients receive the event and update their state

### Error Handling

All responses include a `success` field:

```typescript
// Successful response
{
  action: 'fact/create',
  data: { id: 'fact-123' },
  correlationId: 'corr-123',
  timestamp: 1234567890,
  success: true
}

// Error response
{
  action: 'fact/create',
  data: {},
  correlationId: 'corr-123',
  timestamp: 1234567890,
  success: false,
  error: 'Invalid fact data provided'
}
```

### Authentication

All WebSocket connections require authentication:

1. Client connects with authentication token
2. Server validates the token
3. Server maintains the authenticated session

## Error Handling

### Standard Error Codes

Common error scenarios:

- `VALIDATION_ERROR`: Invalid request data
- `UNAUTHORIZED`: Authentication failed
- `FORBIDDEN`: Insufficient permissions
- `NOT_FOUND`: Requested resource not found
- `INTERNAL_ERROR`: Server-side error
- `TIMEOUT`: Operation timed out

### Error Response Format

```typescript
{
  action: string,
  data: {},
  correlationId: string,
  timestamp: number,
  success: false,
  error: string,
  errorCode?: string,
  errorDetails?: any
}
```

## Testing

### Using Testing Utilities

The `@relica/websocket-contracts` package provides testing utilities:

```typescript
import {
  createMockSocket,
  createMockServer,
  WebSocketTestHelper,
  WebSocketTestAssertions
} from '@relica/websocket-contracts';

describe('WebSocket Tests', () => {
  let helper: WebSocketTestHelper;

  beforeEach(() => {
    helper = new WebSocketTestHelper();
  });

  it('should handle message correctly', async () => {
    const message = helper.simulateMessage('test/action', { data: 'test' });
    
    // Your test logic here
    
    WebSocketTestAssertions.expectValidMessage(message);
  });
});
```

### Mock Data Factories

Use the `TestDataFactory` for consistent test data:

```typescript
import { TestDataFactory } from '@relica/websocket-contracts';

const user = TestDataFactory.createUser();
const fact = TestDataFactory.createFact();
const environment = TestDataFactory.createEnvironment();
```

## Connection Examples

### JavaScript/TypeScript Client

```typescript
import { io } from 'socket.io-client';

const socket = io('http://localhost:3002', {
  auth: {
    token: 'your-auth-token'
  }
});

// Send a request
socket.emit('fact/create', {
  action: 'fact/create',
  data: {
    leftHandUID: 'lh-123',
    relationTypeUID: 'rt-456',
    rightHandUID: 'rh-789'
  },
  correlationId: 'corr-' + Date.now(),
  timestamp: Date.now()
});

// Listen for responses
socket.on('fact/create', (response) => {
  if (response.success) {
    console.log('Fact created:', response.data);
  } else {
    console.error('Error:', response.error);
  }
});

// Listen for events
socket.on('facts/loaded', (event) => {
  console.log('Facts loaded:', event.data);
});
```

### React Hook Example

```typescript
import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';

function useWebSocket(url: string) {
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const newSocket = io(url);
    
    newSocket.on('connect', () => setConnected(true));
    newSocket.on('disconnect', () => setConnected(false));
    
    setSocket(newSocket);
    
    return () => newSocket.close();
  }, [url]);

  return { socket, connected };
}
```

---

*This documentation is automatically generated from the WebSocket contracts. For the most up-to-date information, refer to the source code in `@relica/websocket-contracts`.*