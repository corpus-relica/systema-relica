# Implementation Plan: Location-in-Time Models Endpoint

## Overview
Create a new Portal REST endpoint `/clarity/individuals/${uid}/location-in-time-models` that retrieves temporal semantic models for individual location-in-time entities. The endpoint will route to Clarity where specialized functions will instantiate either `IndividualPointInTime` or `IndividualPeriodOfTime` models based on the entity's classification.

## Key Technical Details
- **Point in Time UID**: 550023 (represents UNIX timestamps in milliseconds)
- **Period in Time UID**: 2064 (represents time periods with start/end points)
- **Classification fact**: rel_type_uid 1225 determines if an entity is classified as point or period

## Implementation Steps

### 1. Update WebSocket Contracts
**File**: `packages/websocket-contracts/src/services/clarity.ts`
- Add new action: `LOCATION_IN_TIME_GET: 'clarity/location-in-time-get'`
- Add request interface: `LocationInTimeGetRequest { uid: number }`
- Add response interface: `LocationInTimeGetResponse { model?: IndividualPointInTime | IndividualPeriodOfTime }`

### 2. Create Time Model Service
**File**: `packages/clarity2/src/services/time-model.service.ts` (new file)
- Create `TimeModelService` class with methods:
  - `retrieveLocationInTimeModel(uid: number)`: Main entry point
  - `retrievePointInTimeModel(uid: number)`: Build IndividualPointInTime model
  - `retrievePeriodOfTimeModel(uid: number)`: Build IndividualPeriodOfTime model
  - `getTimestampFromClassification(uid: number)`: Extract timestamp value from classification fact

### 3. Enhance Semantic Model Types
**File**: `packages/clarity2/src/types/semantic-models.ts`
- Update `IndividualPointInTime`:
  - Add `value?: number` field for UNIX timestamp
  - Add `formatted_value?: string` for human-readable date
- Update `IndividualPeriodOfTime`:
  - Ensure `start_point` and `end_point` are properly typed
  - Add helper fields for duration calculation

### 4. Add WebSocket Handler
**File**: `packages/clarity2/src/websocket/events.gateway.ts`
- Add handler: `@SubscribeMessage(ClarityActions.LOCATION_IN_TIME_GET)`
- Logic:
  1. Get classification fact for the UID to determine classifier
  2. Check if classified as 550023 (point in time) or 2064 (period in time)
  3. Route to appropriate model builder
  4. For period: find related start/end points via fact queries
  5. For point: extract timestamp from lh_object_name of classification fact

### 5. Update Clarity Module
**File**: `packages/clarity2/src/clarity.module.ts`
- Import and provide `TimeModelService`

### 6. Add Portal REST Endpoint
**File**: `packages/portal/src/clarity/clarity.controller.ts`
- Add endpoint: `@Get("individuals/:uid/location-in-time-models")`
- Use OpenAPI decorators for documentation
- Call through to ClarityService

### 7. Update Portal Clarity Service
**File**: `packages/portal/src/clarity/clarity.service.ts`
- Add method: `getLocationInTimeModel(uid: number)`
- Use ClaritySocketClient to send request

### 8. Update Clarity Socket Client
**File**: `packages/websocket-clients/src/clients/ClaritySocketClient.ts`
- Add method: `getLocationInTimeModel(uid: number)`
- Send WebSocket message with action `LOCATION_IN_TIME_GET`

### 9. Add Portal WebSocket Handler
**File**: `packages/portal/src/gateways/portal.gateway.ts`
- Add handler: `@SubscribeMessage(ClarityActions.LOCATION_IN_TIME_GET)`
- Route authenticated requests to Clarity service

## Data Flow
1. Client → Portal REST endpoint with individual UID
2. Portal → WebSocket to Clarity with LOCATION_IN_TIME_GET action
3. Clarity → Archivist to get classification fact (determine if point/period)
4. If Point in Time (classified as 550023):
   - Extract timestamp value from classification fact's lh_object_name
   - Build IndividualPointInTime model
5. If Period of Time (classified as 2064):
   - Query for start_point and end_point relationships
   - Recursively retrieve point-in-time models for start/end
   - Build IndividualPeriodOfTime model
6. Return semantic model → Portal → Client

## Key Relationships
- Classification (1225): Links individual to kind (550023 for point-in-time, 2064 for period-in-time)
- Start point relation: Links period to its starting point-in-time
- End point relation: Links period to its ending point-in-time

## Testing Considerations
- Test with point-in-time individuals (classified as 550023)
- Test with period-of-time individuals (classified as 2064) with start/end points
- Test with period-of-time individuals missing start or end points
- Validate UNIX timestamp parsing and formatting

## Expected Model Structures

### IndividualPointInTime
```typescript
{
  uid: number,
  type: "individual",
  category: "aspect",
  name: string,
  value: number,          // UNIX timestamp in milliseconds
  formatted_value: string // Human-readable date/time
}
```

### IndividualPeriodOfTime
```typescript
{
  uid: number,
  type: "individual", 
  category: "aspect",
  name: string,
  start_point?: IndividualPointInTime,
  end_point?: IndividualPointInTime,
  duration?: number // Calculated duration in milliseconds
}
```

## Implementation Order
1. WebSocket contracts first (for type safety)
2. Time model service and types
3. Clarity WebSocket handler
4. WebSocket clients
5. Portal REST endpoint and service
6. Portal WebSocket handler
7. Testing and validation