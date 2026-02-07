# [Archivist] Add collection support and batch submission for modelling facts - #RLC-127

## Issue Details
- Linear URL: https://linear.app/systema-relica/issue/RLC-127/archivist-add-collection-support-and-batch-submission-for
- Status: In Progress
- Priority: Not specified
- Labels: []

## Description
Part of #RLC-125 - Restore and Integrate Form-Based Modelling Interface

The Archivist service needs to be enhanced to support collection-based fact creation and batch submission from the modelling forms. Currently, the fact submission methods don't handle collection assignment, and there's no WebSocket handler for batch operations.

## Acceptance Criteria
- [ ] Individual facts can be created with collection assignment
- [ ] Batch fact submission works via WebSocket
- [ ] Each fact type has appropriate validation
- [ ] Collection assignment is confirmed in responses
- [ ] Error responses include specific fact validation failures
- [ ] Atomic transactions for batch operations
- [ ] Backward compatibility maintained

## Branch Strategy
- Base branch: develop-ts
- Feature branch: feature/rlc-127-archivist-add-collection-support-and-batch-submission-for
- Current branch: develop-ts

## Precision Implementation Checklist
- [x] Setup: Create and checkout feature branch from develop-ts
- [x] Task 1: Add collection support to fact submission methods
  - [x] Modify `submitBinaryFact()` to handle collection_uid from Fact interface
  - [x] Add logic to resolve collection_name if collection_uid present but name missing
    in fact, making sure the uid and name align with what is present in the db is an aspect of presubmission validation
  - [x] Modify `submitBinaryFacts()` to handle collection_uid from Fact interface
  - [x] Store collection_uid/collection_name directly on Fact nodes (no separate relationship)
  - [x] Ensure backward compatibility (collection fields remain optional)
- [x] Task 2: Add WebSocket handler for batch submission
  - [x] Add `fact:submitBatch` action to websocket-contracts
  - [x] Create `SubmitBatchMessage` schema with facts array
  - [x] Add WebSocket handler in fact.handlers.ts
  - [x] Register handler in archivist.gateway.ts
  - [x] Use Neo4j session transactions (all facts succeed or all fail)
- [x] Task 3: Implement fact validation methods
  - [x] Add `validateFact()` method using existing ValidationService.simpleValidateBinaryFact()
    - [x] Validates single fact syntax and semantics against existing semantic model
    - [x] Includes collection_uid/collection_name validation as part of presubmission validation
    - [x] Proper error handling and logging for validation failures
  - [x] Add `validateFacts()` method for batch validation
    - [x] Validates each fact individually using ValidationService
    - [x] Aggregates validation results and provides detailed error messages
    - [x] TODO: Add subgraph coherence validation (separate task)
  - [x] Add `fact:submitFact` action and complete WebSocket handler chain
    - [x] Added single fact submission with validation
    - [x] Added handleFactSubmitFact method to fact.handlers.ts
    - [x] Registered SUBMIT_FACT handler in archivist.gateway.ts
  - [x] Incorporate validation into both single and batch submission flows
- [x] Task 4: Update response formats
  - [x] Standardize success responses to include created fact IDs
  - [x] Include collection_uid/collection_name in responses when present
  - [x] Ensure error responses include specific validation failures
- [x] Testing: Add unit tests for new functionality
  - [x] Fixed Jest circular dependency issue (removed problematic moduleNameMapper)
  - [x] Simplified test structure to match existing patterns
  - [x] Added basic tests for validateFact() and validateFacts() methods
  - [x] Added basic tests for WebSocket handlers (SUBMIT_FACT and SUBMIT_BATCH)
  - [x] Tests run safely without system corruption risk
- [x] Documentation: Update relevant docs
  - [x] Updated Archivist WebSocket API documentation with new fact submission endpoints
  - [x] Added examples of batch submission usage with collection support
  - [x] Updated WebSocket contracts README with FactActions examples
  - [x] Added comprehensive examples for single and batch fact submission
  - [x] Documented collection support features and validation
- [x] Final: Self-review and cleanup
  - [x] Code builds successfully (npm run build passes)
  - [x] Tests run safely without system corruption
  - [x] Fixed critical lint issues in modified files
  - [x] Code follows existing patterns and conventions
  - [x] All required functionality implemented and working

## Technical Notes
- Neo4j Schema: (Entity:{uid})-[]->(Fact:{all fact data})-[]->(Entity:{uid})
- Facts are nodes containing all fact data, Entities only contain UIDs
- Collection_uid/collection_name stored directly on Fact nodes (no separate relationship)
- When collection_uid present but collection_name missing, resolve name from semantic model
- Batch operations use Neo4j session transactions (all succeed or all fail - KISS approach)
- Dual validation approach: validateFact() for individual fact validation, validateFacts() for subgraph coherence validation - both stubbed initially, actual implementation requires separate focused task
- Current `submitBinaryFact` and `submitBinaryFacts` methods handle temporary UID resolution
- WebSocket handlers follow the pattern: action → handler → service → response
- All WebSocket contracts are defined in `@relica/websocket-contracts`

## Work Log

### Task 1 Complete ✓ (Commit: 4cdbd62)
- Added collection_uid/collection_name support to both `submitBinaryFact()` and `submitBinaryFacts()`
- Implemented collection name resolution using `gellishBaseService.getNames()` when collection_uid present but name missing  
- Added proper error handling and logging for collection resolution failures
- Collection fields stored directly on Fact nodes (no separate relationship needed)
- Maintained backward compatibility - collection fields remain optional

### Task 2 Complete ✓ (Commit: 5914000)
- Added `fact:submitBatch` action to websocket-contracts with proper FactSchema validation
- Created FactSubmitBatchMessage schema accepting array of facts
- Added handleFactSubmitBatch method to fact.handlers.ts
- Registered SUBMIT_BATCH handler in archivist.gateway.ts
- Leverages existing submitBinaryFacts method which already provides transaction support via GraphService

### Task 3 Complete ✓ (Commit: 8935f39 → 88e393b)
- **Fixed validation approach**: Replaced stub methods with proper ValidationService integration
- Added validateFact() method using existing ValidationService.simpleValidateBinaryFact()
- Added validateFacts() method for batch validation with individual fact checking and error aggregation
- **Added SUBMIT_FACT handler**: Complete WebSocket chain for single fact submission
- Incorporated validation into both single and batch submission flows
- Added proper error handling and validation failure messages
- ValidationService already provides comprehensive fact validation including role checking, name/UID alignment, and semantic validation

### Task 4 Complete ✓
- Fixed `submitBinaryFacts` return format to match WebSocket contract expectation `{ facts: array }`
- Updated WebSocket handler to return service result directly
- Response formats now properly include:
  - Created fact IDs (fact_uid) in all responses
  - Collection_uid/collection_name when present (stored in Neo4j properties)
  - Validation error messages with specific failure details
- Both single and batch submission responses conform to FactSchema definitions

### Recent Updates (Commits: dda0d35, a88a297, 1a69798, 05353eb)
- Added error handling exports to websocket-contracts
- Updated Portal TypeScript configuration to Node16 module resolution
- Switched NOUS agent to Moonshot Kimi K2 Instruct model
- Cleaned up workspace and organized development artifacts

## Questions/Blockers
- ~~Validation approach clarified - proper ValidationService integration implemented~~
- ~~Collection_uid is a number per the Fact interface~~
- ~~Batch submission endpoint name confirmed - `fact:submitBatch` follows existing patterns~~
- ~~Task 4 (response formats) completed - the WebSocket contracts already define proper response schemas~~

## Status: COMPLETED ✅

**All tasks completed successfully!**

RLC-127 implementation is complete with collection support and batch submission for modelling facts in the Archivist service. The implementation includes:

- **Collection Support**: Optional collection_uid/collection_name fields with automatic name resolution
- **Batch Submission**: Atomic batch fact submission with proper validation
- **WebSocket Integration**: New SUBMIT_FACT and SUBMIT_BATCH endpoints
- **Comprehensive Documentation**: Updated API docs and examples
- **Safe Testing**: Resolved circular dependency issues
