# [Knowledge-Integrator] Migrate modelling forms from HTTP to WebSocket - #130

## Issue Details
- Linear URL: https://linear.app/systema-relica/issue/RLC-130/knowledge-integrator-migrate-modelling-forms-from-http-to-websocket
- Status: In Progress  
- Priority: Medium
- Labels: []

## Description

**Parent Issue**: Part of [#173](https://linear.app/systema-relica/issue/RLC-125/restore-and-integrate-form-based-modelling-interface) - Restore and Integrate Form-Based Modelling Interface

The modelling forms in Knowledge-Integrator currently use direct HTTP calls to Archivist. These need to be migrated to use the Portal WebSocket gateway following the established patterns in the codebase.

## Branch Strategy
- Base branch: develop-ts
- Feature branch: feature/rlc-130-knowledge-integrator-migrate-modelling-forms-from-http-to
- Current branch: develop-ts

## Current Architecture Analysis

### ✅ Existing WebSocket Infrastructure
- Portal WebSocket routing for fact operations **already implemented** (RLC-129)
- PortalWebSocketClient exists in Knowledge-Integrator (`src/socket.ts`)
- FactActions contracts defined and working

### 🔧 Current HTTP-based Forms
- `validateAndSubmitBinaryFactMutation.ts` - uses direct HTTP to Archivist
- Form components use this mutation via React Query
- Forms include: CreateBinaryFact, CreateAspect, CreateRole, etc.

## Precision Implementation Checklist

### Phase 1: Update Form Data Structures ✅
- [ ] Setup: Checkout feature branch from develop-ts
- [ ] Add `collection_uid` field to all form interfaces:
  - [ ] `CreateAspectForm`
  - [ ] `CreateRoleForm` 
  - [ ] `CreateRelationForm`
  - [ ] `CreateOccurrenceForm`
  - [ ] `CreateBinaryFactForm`
  - [ ] `ClassifyIndividualForm`
- [ ] Update form schemas to include collection field
- [ ] Add collection selector UI component to forms

### Phase 2: Create WebSocket Mutation Hooks
- [ ] Create `useFactMutation` hook using Portal WebSocket client
- [ ] Create `useBatchFactMutation` for forms that submit multiple facts  
- [ ] Handle WebSocket responses and errors appropriately
- [ ] Add loading states during fact submission
- [ ] Replace `validateAndSubmitBinaryFactMutation.ts` with WebSocket equivalent

### Phase 3: Migrate Each Form Component  
- [ ] **CreateBinaryFact**: Replace HTTP `/fact/facts` with WebSocket submission
- [ ] **CreateAspect**: Update to use WebSocket fact submission
- [ ] **CreateRole**: Update to use WebSocket, handle role-specific validation
- [ ] **CreateRelation**: Migrate relation creation to WebSocket
- [ ] **CreateOccurrence**: Update occurrence form submission  
- [ ] **ClassifyIndividual**: Update classification logic for WebSocket

### Phase 4: Update Navigation & Routing
- [ ] Ensure `/modelling` route is active in main app routing
- [ ] Add "Modelling" to main navigation menu
- [ ] Add appropriate icons and styling
- [ ] Implement route guards if needed

### Phase 5: Success/Error Feedback
- [ ] Show success messages on successful fact submission
- [ ] Display clear error messages on submission failure
- [ ] Add proper loading states during submission

### Phase 6: Error Handling & Validation
- [ ] Display validation errors from backend
- [ ] Show user-friendly error messages  
- [ ] Implement retry logic for failed submissions
- [ ] Add form-level validation before submission

### Phase 7: Testing & Cleanup
- [ ] Test each form end-to-end
- [ ] Verify fact creation through Portal→Archivist flow
- [ ] Ensure proper error handling and user feedback
- [ ] Remove unused HTTP mutation code
- [ ] Update any documentation

## Technical Notes

### WebSocket Actions Available (from RLC-129)
```typescript
// Portal routes these to Archivist:
FactActions.CREATE         // Unvalidated, fast pathway  
FactActions.SUBMIT_FACT    // Validated pathway
FactActions.SUBMIT_BATCH   // Validated batch submission
FactActions.VALIDATE       // Validation only
```

### Migration Pattern (Socket.IO Request-Response)
```typescript
// Before (HTTP)
const submitFacts = async (facts: BinaryFact[]) => {
  const response = await fetch('http://localhost:3000/fact/facts', {
    method: 'POST', 
    body: JSON.stringify({ facts }),
  });
  return response.json();
};

// After (WebSocket with Socket.IO acknowledgments)
const submitFacts = async (facts: BinaryFact[]) => {
  return new Promise((resolve, reject) => {
    const id = Math.random().toString(36).substr(2, 9);
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    
    const message = {
      id,
      type: FactActions.SUBMIT_BATCH,
      payload: { 
        facts: facts.map(normalizeFactData),
        userId: user.id,
        clientId: portalWs.getClientId()
      },
    };

    // Socket.IO handles request-response automatically
    portalWs.socket.emit(FactActions.SUBMIT_BATCH, message, (response) => {
      if (response.success) {
        resolve(response.data);
      } else {
        reject(new Error(response.error?.message || 'Submission failed'));
      }
    });
  });
};

// Or even simpler - extend PortalWebSocketClient with a sendRequest method
portalWs.sendRequest = function(action, payload) {
  return new Promise((resolve, reject) => {
    const id = Math.random().toString(36).substr(2, 9);
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    
    const message = {
      id,
      type: action,
      payload: { ...payload, userId: user.id, clientId: this.getClientId() },
    };

    this.socket.emit(action, message, (response) => {
      if (response.success) {
        resolve(response.data);
      } else {
        reject(new Error(response.error?.message || 'Request failed'));
      }
    });
  });
};

// Then usage becomes:
const submitFacts = async (facts: BinaryFact[]) => {
  return portalWs.sendRequest(FactActions.SUBMIT_BATCH, { 
    facts: facts.map(normalizeFactData) 
  });
};
```

### Form Components Location
- Primary forms: `packages/knowledge-integrator/src/pages/Modelling/misc/`
- Complex forms: `packages/knowledge-integrator/src/pages/Modelling/CreateAspect/`, etc.
- Base mutation: `packages/knowledge-integrator/src/pages/Modelling/validateAndSubmitBinaryFactMutation.ts`

### Collection Retrieval Pattern
Based on existing `RLCBaseClient.ts`:
```typescript
// Current HTTP pattern for collections
export const getCollections = async (uid: number) => {
  const response = await axiosInstance.get(COLLECTIONS_ENDPOINT, {
    params: { uid },
  });
  return response.data;
};

// Will migrate to WebSocket via Portal
portalWs.sendRequest(EntityActions.COLLECTIONS_GET, { uid });
```

## Questions/Blockers ✅ RESOLVED

1. **Form State Management**: ~~Should we use React Query for WebSocket or implement custom hooks?~~ 
   - **CLARIFIED**: Will use Socket.IO direct request-response pattern with existing React Query structure
2. **Collection UID**: ~~How should collection selector be integrated into existing forms?~~
   - **RESOLVED**: Global dropdown per form, base on fact-search-ui collection retrieval pattern  
3. **Real-time Updates**: ~~What events should trigger form state updates?~~
   - **RESOLVED**: Only need success/error display on form submission - no complex real-time updates
4. **Error Handling**: ~~Should validation errors be handled differently than submission errors?~~
   - **RESOLVED**: Client vs remote validation errors can share same UI mechanisms

## Acceptance Criteria

- [ ] All modelling forms use WebSocket instead of direct HTTP calls
- [ ] Forms include collection_uid field and selector
- [ ] Real-time updates work when facts are created
- [ ] Error handling provides clear user feedback 
- [ ] Navigation to modelling interface is restored
- [ ] All form submissions flow through Portal→Archivist
- [ ] Validation works both client-side and server-side

## Work Log

### Phase 1: Update Form Data Structures ✅ COMPLETED
**Started**: 2025-07-18

**Investigation**: Checked existing form components and found:
- ✅ `CreateBinaryFact`: Already has `collection: collection` field (line 78)
- ✅ `CreateAspect`: Already has `collection: collection` field (line 39) 
- ✅ `CreateRole`: Already has `collection: collection` field (line 51)
- ✅ `ClassifyIndividual`: Already uses `collection.uid` in FormListener (line 50)

**Result**: All form interfaces already include collection_uid field! No changes needed.

## Status: 🚧 IN PROGRESS

**Current Phase**: Phase 2 - Create WebSocket Mutation Hooks
**Next Task**: Create `useFactMutation` hook using Portal WebSocket client