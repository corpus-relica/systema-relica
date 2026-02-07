# Enable GEL Query Mode in Knowledge Integrator Graph Interface - #RLC-135

## Issue Details
- Linear URL: https://linear.app/systema-relica/issue/RLC-135/enable-gel-query-mode-in-knowledge-integrator-graph-interface
- Status: In Progress
- Priority: Normal
- Labels: []

## Description
Enable the existing GEL (Gellish Expression Language) query functionality in the Knowledge Integrator's Graph page. The fact-search-ui component already supports query mode, but it's currently disabled and lacks proper backend integration.

### Background
* The fact-search-ui component has both search and query modes implemented
* GEL Parser and WebSocket integration was recently implemented in Archivist service
* Query mode is currently disabled in Graph.tsx (`showModeToggle = false`)
* The query interface tries to call non-existent `/query/queryString` endpoint

## Acceptance Criteria
- [ ] User can toggle between search and query modes in Graph interface
- [ ] User can enter GEL queries (e.g., `730020 > ? > 730025 | 730025 > ? > 730020`)
- [ ] Query results load into the graph visualization
- [ ] Query facts are added to user's environment like search results
- [ ] Error handling works for invalid queries

## Branch Strategy
- Base branch: develop-ts
- Feature branch: feature/rlc-135-enable-gel-query-mode-in-knowledge-integrator-graph
- Current branch: develop-ts

## Precision Implementation Checklist
- [ ] Setup: Create and checkout feature branch from develop-ts
- [ ] Phase 1: Enable query mode toggle by changing `showModeToggle={true}` in Graph.tsx line 232
- [ ] Phase 2: Backend integration is ALREADY COMPLETE (EXECUTE_QUERY action and Portal handler exist)
- [ ] Phase 3: Frontend WebSocket integration is ALREADY COMPLETE (performQuery supports executeQuery function)
- [ ] Phase 4: Verify query results workflow integration - loadQueryResultEntities function already exists (lines 119-161)
- [ ] Testing: Test toggle functionality, query execution, and result loading
- [ ] Verify error handling for invalid queries
- [ ] Documentation: Update any relevant docs if needed
- [ ] Final: Self-review and cleanup

## Technical Notes
- The infrastructure for GEL query mode is already fully implemented:
  - WebSocket contracts have EXECUTE_QUERY action defined
  - Portal gateway has the handler implemented
  - fact-search-ui performQuery function supports WebSocket execution
  - Graph.tsx already has executeQuery function implementation (lines 48-65)
  - Graph.tsx already has loadQueryResultEntities for processing query results (lines 119-161)
  - The only change needed is enabling the toggle by setting `showModeToggle={true}`

## Work Log

### Session 1 - Parser Error Handling (2025-07-27)
**Issue Identified**: Default query was using invalid syntax and parsing errors were crashing Archivist instead of being returned to UI.

**Changes Made**:
1. **archivist.gateway.ts:366** - Added missing `await` so promise rejections are caught by error handler
2. **query.handlers.ts:14-24** - Added try-catch around parser.parse() with helpful error messages
3. **QueryMode.tsx:27** - Fixed default query syntax to use correct GEL spec (`12.?` instead of `?12.foobar`)
4. **QueryMode.tsx:39-40,143-149** - Added error/isError extraction from useQuery and error display UI

**Testing**: Both archivist and fact-search-ui packages build successfully without type errors.

**Commit**: a0b25e1 - "feat: Fix GEL query error handling and default syntax"

### Session 2 - Real-time Query Validation (2025-07-27)
**Additional Feature**: Added linter-style real-time validation for better UX

**Changes Made**:
1. **user-actions.ts** - Added VALIDATE_QUERY action and request/response schemas
2. **portal.gateway.ts** - Added handleValidateQuery handler with proper validation
3. **ArchivistSocketClient.ts** - Added validateQuery method to client
4. **Graph.tsx** - Added validateQuery function and passed to fact-search-ui
5. **fact-search-ui App.tsx & RootStore.ts** - Added validateQuery prop support
6. **QueryMode.tsx** - Added real-time validation with debounced queries and error display with line/column info

**Features**:
- Real-time syntax validation as user types (500ms debounce)
- Line/column error information from parser
- Visual error indicators on TextField
- Separate validation and execution queries for better UX
- No server crashes on invalid syntax

**Testing**: All affected packages build successfully without type errors.

**Commit**: cf26e04 - "feat: Add real-time GEL query validation with linter-style feedback"

### Session 3 - Bug Fixes & Cleanup (2025-07-27)
**Bug Resolution**: Fixed critical validation issues and cleaned up debug code

**Changes Made**:
1. **Response handling** - Fixed validation response structure handling in QueryMode
2. **WebSocket data flow** - Fixed Archivist gateway to pass payload instead of full message  
3. **Parser integration** - Added fresh parser instances and proper error handling
4. **Debug cleanup** - Removed all console.log statements for production readiness

**Bug Fixes**:
- Fixed "Cannot read properties of undefined (reading 'length')" Ohm.js error
- Fixed "Query must be a string" validation error  
- Fixed inconsistent data passing between execute and validate handlers
- Fixed validation response structure handling

**Final Commits**:
- d81e9b3 - "fix: Improve validation response handling and debugging"
- 1fd8b3d - "debug: Add safer error handling and logging to validation handler"  
- 78b65a7 - "debug: Add input validation and fresh parser instance for validation"
- 183a25d - "fix: Correct validation handler to receive payload instead of full message"
- 0ae76d3 - "cleanup: Remove debug console.log statements"

## Questions/Blockers
- ✅ **RESOLVED**: Parser errors now handled gracefully  
- ✅ **RESOLVED**: Default query uses correct GEL syntax
- ✅ **RESOLVED**: Real-time validation provides linter-style feedback

## Related PRs
- PR #197: feat: Phase 3 - WebSocket Query Execution for fact-search-ui (RLC-138)
- PR #195: Phase 1: Enable GEL Query Mode Toggle in Knowledge Integrator UI
- Issue #190: GitHub issue tracking this work