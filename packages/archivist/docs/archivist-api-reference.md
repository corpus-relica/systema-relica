# Archivist Service API Reference

## Overview

The Archivist service is the primary data persistence and knowledge graph management service in Systema Relica. It handles all data storage, retrieval, and manipulation operations for facts, entities, and their relationships within the Gellish semantic framework.

This document presents a comprehensive, communication-method-agnostic API reference that covers both the existing HTTP REST endpoints (being deprecated) and the WebSocket-based real-time communication protocol.

## Service Information

- **Default Port**: 3000
- **Service Name**: archivist
- **Primary Purpose**: Data persistence, knowledge graph operations, semantic relationship management

## API Endpoints

### Health & Status

#### ping
- **Description**: Basic health check ping
- **Method**: `ping`
- **Parameters**: None
- **Returns**: Pong response with timestamp
- **Example Response**: `{ "message": "pong", "timestamp": 1234567890 }`

#### health
- **Description**: Comprehensive health status check
- **Method**: `health`
- **Parameters**: None
- **Returns**: Service health status
- **Example Response**: `{ "status": "healthy", "service": "archivist" }`

### Entity Management

#### Entity Batch Resolve
- **Method**: `entity:batchResolve`
- **Description**: Resolve multiple entities by their UIDs in a single request
- **Parameters**:
  - `uids` (number[]): Array of entity UIDs to resolve
- **Returns**: Array of entity objects with their properties
- **Example**: 
  ```json
  {
    "uids": [730044, 730045, 730046]
  }
  ```

#### Get Entity Category
- **Method**: `entity:categoryGet`
- **Description**: Retrieve the category classification of an entity
- **Parameters**:
  - `uid` (number): Entity UID
- **Returns**: Category information for the entity
- **Example**: `{ "uid": 730044 }`

#### Get Entity Type
- **Method**: `entity:typeGet`
- **Description**: Determine the type of an entity (kind, individual, relation, etc.)
- **Parameters**:
  - `uid` (number): Entity UID
- **Returns**: `{ "type": "kind" | "individual" | "relation" | "unknown" }`

#### Get Entity Collections
- **Method**: `entity:collectionsGet`
- **Description**: Retrieve all available entity collections
- **Parameters**: None
- **Returns**: Array of collection objects with metadata

### Fact Operations

#### Create Fact
- **Method**: `fact:create` / `POST /fact`
- **Description**: Create a new semantic fact (triple)
- **Parameters**:
  - `lh_object_uid` (number): Left-hand object UID
  - `rel_type_uid` (number): Relationship type UID
  - `rh_object_uid` (number): Right-hand object UID
  - Additional optional fields per Fact schema
- **Returns**: Created fact object with assigned `fact_uid`

#### Update Fact
- **Method**: `fact:update`
- **Description**: Update an existing fact (implemented as delete + create)
- **Parameters**:
  - `fact_uid` (number): UID of fact to update
  - `updates` (object): Partial fact object with fields to update
- **Returns**: Updated fact object

#### Delete Fact
- **Method**: `fact:delete` / `DELETE /fact`
- **Description**: Delete a fact by its UID
- **Parameters**:
  - `fact_uid` (number): UID of fact to delete
- **Returns**: `{ "fact_uid": number, "success": boolean }`

#### Get Fact
- **Method**: `fact:get` / `GET /fact`
- **Description**: Retrieve facts about a specific kind/entity
- **Parameters**:
  - `uid` (number): Entity UID
  - `includeSubtypes` (boolean, optional): Include facts about subtypes
  - `maxDepth` (number, optional): Maximum depth for recursive retrieval
- **Returns**: Array of fact objects

#### Get Definitive Facts
- **Method**: `fact:getDefinitive` / `GET /fact/definitiveFacts`
- **Description**: Retrieve definitive facts (definitions) for an entity
- **Parameters**:
  - `uid` (number): Entity UID
- **Returns**: Array of facts with `full_definition` and `partial_definition` fields

#### Get All Related Facts
- **Method**: `fact:getAllRelated` / `GET /fact/allRelatedFacts`
- **Description**: Recursively retrieve all facts related to an entity
- **Parameters**:
  - `uid` (number): Entity UID
  - `depth` (number, optional): Maximum recursion depth (default: 1)
- **Returns**: Array of related fact objects

#### Get Subtypes
- **Method**: `fact:getSubtypes` / `GET /fact/subtypes`
- **Description**: Retrieve direct subtypes of a kind
- **Parameters**:
  - `uid` (number): Kind UID
- **Returns**: Array of subtype entities

#### Get Subtypes Cone
- **Method**: `fact:getSubtypesCone` / `GET /fact/subtypesCone`
- **Description**: Retrieve entire subtypes hierarchy (cone) of a kind
- **Parameters**:
  - `uid` (number): Kind UID
- **Returns**: Array of all subtype entities in hierarchy

#### Get Supertypes
- **Method**: `fact:getSupertypes`
- **Description**: Retrieve supertypes of a kind
- **Parameters**:
  - `uid` (number): Kind UID
- **Returns**: Array of supertype entities (currently returns empty array)

#### Get Classified
- **Method**: `fact:getClassified` / `GET /fact/classified`
- **Description**: Retrieve entities classified by a specific kind
- **Parameters**:
  - `uid` (number): Kind UID
  - `recursive` (boolean, optional): Include entities classified by subtypes
- **Returns**: Array of classified entities

#### Validate Fact
- **Method**: `fact:validate`
- **Description**: Validate a fact before submission
- **Parameters**: Fact object (same as create)
- **Returns**: `{ "valid": boolean, "message": string }`

#### Batch Get Facts
- **Method**: `fact:batch-get`
- **Description**: Retrieve facts in batches for cache building
- **Parameters**:
  - `skip` (number): Number of facts to skip
  - `range` (number): Number of facts to retrieve
  - `relTypeUids` (number[], optional): Filter by relationship type UIDs
- **Returns**: Array of fact objects

#### Count Facts
- **Method**: `fact:count`
- **Description**: Get total count of facts in the system
- **Parameters**: None
- **Returns**: `{ "count": number }`

#### Submit Single Fact
- **Method**: `fact:submitFact`
- **Description**: Submit a single validated fact
- **Parameters**: Complete Fact object per schema
- **Returns**: Created fact object

#### Submit Batch Facts
- **Method**: `fact:submitBatch` / `POST /facts`
- **Description**: Submit multiple facts in a single transaction
- **Parameters**:
  - `facts` (Fact[]): Array of fact objects
- **Returns**: `{ "facts": Fact[] }` - Array of created facts

### Specialized Fact Queries

#### Get Classification Fact
- **Method**: `GET /fact/classificationFact`
- **Description**: Retrieve the classification fact for an entity
- **Parameters**:
  - `uid` (string): Entity UID
- **Returns**: Classification fact object

#### Get Specialization Hierarchy
- **Method**: `GET /fact/specializationHierarchy`
- **Description**: Retrieve complete specialization hierarchy for a kind
- **Parameters**:
  - `uid` (string): Kind UID
- **Returns**: Hierarchy structure

#### Get Synonym Facts
- **Method**: `GET /fact/synonymFacts`
- **Description**: Retrieve all synonym facts for an entity
- **Parameters**:
  - `uid` (string): Entity UID
- **Returns**: Array of synonym facts

#### Get Inverse Facts
- **Method**: `GET /fact/inverseFacts`
- **Description**: Retrieve inverse relationship facts
- **Parameters**:
  - `uid` (string): Relation UID
- **Returns**: Array of inverse relation facts

### Search Operations

#### General Search
- **Method**: `search:general`
- **Description**: Perform general text search across all entities
- **Parameters**:
  - `searchTerm` (string): Search query
  - `collectionUID` (number, optional): Limit to specific collection
  - `page` (number, optional): Page number (default: 1)
  - `pageSize` (number, optional): Results per page (default: 20)
  - `filter` (object, optional): Additional filters
- **Returns**: Paginated search results with entities

#### Individual Search
- **Method**: `search:individual`
- **Description**: Search specifically for individual entities
- **Parameters**: Same as general search
- **Returns**: Array of individual entities (currently returns empty)

#### Kind Search
- **Method**: `search:kind`
- **Description**: Search specifically for kinds (types/classes)
- **Parameters**: Same as general search
- **Returns**: Array of kind entities

#### Execute Search Query
- **Method**: `search:execute`
- **Description**: Execute advanced search with complex parameters
- **Parameters**:
  - `searchTerm` (string): Primary search term
  - `relTypeUIDs` (number[]): Relationship type filters
  - `filterUIDs` (number[]): Additional UID filters
  - `collectionUID` (number, optional): Collection filter
  - `page` (number): Page number
  - `pageSize` (number): Results per page
  - `exactMatch` (boolean): Require exact matches
- **Returns**: Complex search results

#### UID Search
- **Method**: `search:uid`
- **Description**: Search for entities by specific UID
- **Parameters**:
  - `uid` (number): Entity UID to search for
- **Returns**: Entity details if found

### Query Language (GEL)

#### Execute Query
- **Method**: `query:execute`
- **Description**: Execute a Gellish Expression Language (GEL) query
- **Parameters**:
  - `query` (string): GEL query string
  - `page` (number, optional): Page number (default: 1)
  - `pageSize` (number, optional): Results per page (default: 20)
- **Returns**: Query results based on parsed expression

#### Validate Query
- **Method**: `query:validate`
- **Description**: Validate GEL query syntax without execution
- **Parameters**:
  - `query` (string): GEL query string to validate
- **Returns**: 
  ```json
  {
    "valid": boolean,
    "message": string,
    "error"?: string,
    "line"?: number,
    "column"?: number
  }
  ```

#### Parse Query
- **Method**: `query:parse`
- **Description**: Parse GEL query into AST (not implemented)
- **Parameters**:
  - `query` (string): GEL query string
- **Returns**: `{ "parsed": null, "message": "Query parsing not implemented" }`

### Kind Management

#### List Kinds
- **Method**: `kind:list` / `GET /kinds`
- **Description**: Retrieve list of all kinds in the system
- **Parameters**: None
- **Returns**: Array of kind entities

### Lineage Operations

#### Get Lineage
- **Method**: `lineage:get`
- **Description**: Retrieve lineage/ancestry chain for an entity
- **Parameters**:
  - `uid` (number): Entity UID
- **Returns**: Array of ancestor UIDs in lineage order

### Specialization Operations

#### Get Specialization Fact
- **Method**: `specialization:factGet` / `GET /fact/specializationFact`
- **Description**: Retrieve specialization fact for an entity
- **Parameters**:
  - `uid` (number): Entity UID
- **Returns**: Specialization fact object

#### Get Specialization Hierarchy
- **Method**: `specialization:hierarchyGet`
- **Description**: Retrieve complete specialization hierarchy
- **Parameters**:
  - `uid` (number): Root entity UID
- **Returns**: Hierarchical structure of specializations

### Submission Operations

#### Update Definition
- **Method**: `PUT /submission/definition`
- **Description**: Update fact definitions
- **Parameters**:
  - `fact_uid` (number): Fact to update
  - `partial_definition` (string): Partial definition text
  - `full_definition` (string): Full definition text
- **Returns**: Updated fact

#### Update Collection
- **Method**: `PUT /submission/collection`
- **Description**: Update fact collection assignment
- **Parameters**:
  - `fact_uid` (number): Fact to update
  - `collection_uid` (number): New collection UID
  - `collection_name` (string): Collection name
- **Returns**: Updated fact

#### Update Name
- **Method**: `PUT /submission/name`
- **Description**: Update entity name on a specific fact
- **Parameters**:
  - `fact_uid` (number): Fact containing the name
  - `name` (string): New name
- **Returns**: Updated fact

#### Blanket Rename
- **Method**: `PUT /submission/blanketRename`
- **Description**: Update entity name across all facts
- **Parameters**:
  - `entity_uid` (number): Entity to rename
  - `name` (string): New name
- **Returns**: Array of updated facts

#### Add Synonym
- **Method**: `POST /submission/synonym`
- **Description**: Add a synonym for an entity
- **Parameters**:
  - `uid` (number): Entity UID
  - `synonym` (string): Synonym text
- **Returns**: Created synonym fact

### Validation Operations

#### Validate Fact
- **Method**: `POST /validation/fact`
- **Description**: Validate a single fact
- **Parameters**: Fact object
- **Returns**: Validation result with messages

#### Validate Facts Batch
- **Method**: `POST /validation/facts`
- **Description**: Validate multiple facts
- **Parameters**: Array of fact objects
- **Returns**: Validation results for each fact

### Transaction Management

#### Begin Transaction
- **Method**: `POST /transaction/begin`
- **Description**: Start a new database transaction
- **Parameters**: None
- **Returns**: `{ "transactionId": string }`

#### Commit Transaction
- **Method**: `POST /transaction/commit`
- **Description**: Commit an active transaction
- **Parameters**:
  - `transactionId` (string): Transaction ID
- **Returns**: `{ "success": boolean }`

#### Rollback Transaction
- **Method**: `POST /transaction/rollback`
- **Description**: Rollback an active transaction
- **Parameters**:
  - `transactionId` (string): Transaction ID
- **Returns**: `{ "success": boolean }`

### UID Generation

#### Generate UID
- **Method**: `GET /uid/next`
- **Description**: Generate next available UID
- **Parameters**: None
- **Returns**: `{ "uid": number }`

#### Reserve UID Range
- **Method**: `POST /uid/reserve`
- **Description**: Reserve a range of UIDs
- **Parameters**:
  - `count` (number): Number of UIDs to reserve
- **Returns**: `{ "start": number, "end": number }`

### Completion/Autocomplete

#### Get Completions
- **Method**: `GET /completion`
- **Description**: Get autocomplete suggestions
- **Parameters**:
  - `query` (string): Partial text to complete
  - `limit` (number, optional): Maximum suggestions
- **Returns**: Array of completion suggestions

### Concept Operations

#### Get Concept
- **Method**: `GET /concept`
- **Description**: Retrieve concept details
- **Parameters**:
  - `uid` (number): Concept UID
- **Returns**: Concept object with metadata

### Definition Operations

#### Get Definitions
- **Method**: `GET /definition`
- **Description**: Retrieve definitions for an entity
- **Parameters**:
  - `uid` (number): Entity UID
- **Returns**: Array of definition objects

### Deletion Operations

#### Delete Entity
- **Method**: `DELETE /deletion/entity`
- **Description**: Delete an entity and related facts
- **Parameters**:
  - `uid` (number): Entity UID
- **Returns**: `{ "deleted": number }` - Count of deleted items

## Data Types

### Fact Schema
```typescript
interface Fact {
  sequence?: number;
  language_uid?: number;
  language?: string;
  lh_context_uid?: number;
  lh_context_name?: string;
  lh_object_uid: number;
  lh_cardinalities?: string;
  lh_object_name?: string;
  fact_uid: number;
  rel_type_uid: number;
  rel_type_name?: string;
  rh_object_uid: number;
  rh_cardinalities?: string;
  rh_object_name?: string;
  partial_definition?: string;
  full_definition?: string;
  uom_uid?: number;
  uom_name?: string;
  remarks?: string;
  approval_status?: string;
  successor_uid?: number;
  effective_from?: string;
  latest_update?: string;
  author?: string;
  reference?: string;
  collection_uid?: number;
  collection_name?: string;
  validity_context_uid?: number;
  validity_context_name?: string;
  intention?: string;
}
```

### Entity Types
- `kind`: Type or class of things
- `individual`: Specific instance of a kind
- `relation`: Relationship type
- `unknown`: Unclassified entity

## Error Handling

All endpoints follow a consistent error response format:
```json
{
  "success": false,
  "error": "Human-readable error message",
  "code": "ERROR_CODE",
  "details": {}
}
```

Common error codes:
- `VALIDATION_ERROR`: Input validation failed
- `NOT_FOUND`: Requested resource not found
- `CONFLICT`: Operation conflicts with existing data
- `INTERNAL_ERROR`: Server-side error

## Migration Notes

The Archivist service is transitioning from HTTP REST endpoints to WebSocket-based real-time communication. During this transition:

1. Both HTTP and WebSocket endpoints are available
2. WebSocket is preferred for new integrations
3. HTTP endpoints will be deprecated in future versions
4. WebSocket provides real-time updates and better performance

## Usage Examples

### WebSocket Connection
```javascript
import { io } from 'socket.io-client';

const socket = io('ws://localhost:3000');

// Subscribe to events
socket.on('connect', () => {
  console.log('Connected to Archivist');
});

// Send a message
socket.emit('fact:get', { uid: 730044 }, (response) => {
  console.log('Facts:', response);
});
```

### HTTP REST (Legacy)
```javascript
// Create a fact
const response = await fetch('http://localhost:3000/fact', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    lh_object_uid: 730044,
    rel_type_uid: 1146,
    rh_object_uid: 730045
  })
});
```

## Performance Considerations

1. **Batch Operations**: Use batch endpoints when dealing with multiple items
2. **Pagination**: Always paginate large result sets
3. **Caching**: The service includes Redis caching for frequently accessed data
4. **WebSocket**: Preferred for real-time requirements and reduced latency