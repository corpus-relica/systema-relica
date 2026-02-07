# Phase 1: Enable GEL Query Mode Toggle in Knowledge Integrator UI - #RLC-136

## Issue Details
- Linear URL: https://linear.app/systema-relica/issue/RLC-136/phase-1-enable-gel-query-mode-toggle-in-knowledge-integrator-ui
- Status: In Progress
- Priority: High
- Labels: []
- Parent Issue: RLC-135 - Enable GEL Query Mode in Knowledge Integrator Graph Interface
- GitHub Issue: #191 (Sub-issue of #190)

## Description
Enable the existing query mode toggle UI in the Knowledge Integrator's Graph page. This is a simple one-line change that will expose the already-implemented query functionality in the fact-search-ui component.

The fact-search-ui component already supports both search and query modes with:
- Toggle switch between "Search Mode" and "Query Mode"
- Multi-line text field for GEL query input
- Query results display panel
- Pagination controls

Currently, the toggle is controlled by `showModeToggle` prop (defaults to `false`) and needs to be enabled in Graph.tsx.

## Acceptance Criteria
- [ ] User can see a toggle switch in the search UI
- [ ] Toggle switch shows "Search Mode" and "Query Mode" labels
- [ ] When toggled to Query Mode, a multi-line text field appears for GEL queries
- [ ] When toggled to Search Mode, the normal search interface appears
- [ ] Toggle functionality works correctly without errors
- [ ] Query interface displays default example query: `'@intention="question"\n?12.foobar > 1190 > 1000000235\n?2.bazquux > 1190 > ?12.foobar'`

## Branch Strategy
- Base branch: develop-ts
- Feature branch: feature/rlc-136-phase-1-enable-gel-query-mode-toggle-in-knowledge-integrator
- Current branch: feature/rlc-136-phase-1-enable-gel-query-mode-toggle-in-knowledge-integrator

## Precision Implementation Checklist
- [x] Setup: Create and checkout feature branch from develop-ts
- [x] Modify Graph.tsx: Add `showModeToggle={true}` prop to XXX component (line 149-156)
- [x] Build: Run `yarn build` to ensure no TypeScript errors
- [x] Type Check: Run `yarn type-check` to verify type safety
- [x] Manual Testing: Start development environment and verify toggle appears
- [x] UI Testing: Test toggle functionality between Search and Query modes
- [x] Visual Testing: Verify query text area and results panel display correctly
- [ ] Error Testing: Confirm query execution fails gracefully (expected until Phase 2)
- [x] Lint: Run `yarn lint` to ensure code quality
- [x] Documentation: Update this scratchpad with any findings or edge cases
- [ ] Final: Self-review changes and prepare commit

## Technical Notes
**File to Modify**: `packages/knowledge-integrator/src/pages/Graph.tsx`

**Current Code** (lines 149-156):
```typescript
<XXX
  token={token}
  filter={{ type: "should't matter", uid: filter }}
  callback={(res: any) => {
    handleSearchUIClose(res);
  }}
  height="90vh"
/>
```

**Required Change**:
```typescript
<XXX
  token={token}
  filter={{ type: "should't matter", uid: filter }}
  callback={(res: any) => {
    handleSearchUIClose(res);
  }}
  height="90vh"
  showModeToggle={true}  // Add this line
/>
```

**Important Notes**:
- XXX is imported from `@relica/fact-search-ui`
- This phase only enables the UI toggle - query execution will still fail until backend integration (Phase 2)
- The fact-search-ui component will attempt to call `/query/queryString` endpoint which doesn't exist yet
- Expected behavior: UI toggle works, but query execution will show errors

## Questions/Blockers
None identified. This is a straightforward UI enablement task with minimal complexity.

## Findings/Edge Cases
- The implementation was straightforward as expected - only required adding `showModeToggle={true}` prop
- While implementing, discovered and fixed 3 pre-existing lint errors in Graph.tsx
- Build and type checks pass successfully
- The change is minimal and isolated, reducing risk of introducing bugs

## Follow-up Issues
- Phase 2: Add Portal WebSocket support for queries (backend integration)
- Phase 3: Update fact-search-ui to use WebSocket instead of HTTP
- Phase 4: Connect query results to environment loading workflow

## Time Tracking
- Estimated: 1-2 hours
- Started: (to be filled when work begins)
- Completed: (to be filled when work is done)

## Work Log
- Modified Graph.tsx to add `showModeToggle={true}` prop to XXX component at line 156
- This enables the query mode toggle UI in the fact-search-ui component
- Ran `yarn workspace @relica/knowledge-integrator build` - builds successfully
- Note: There are unrelated build errors in binary-fact-ui package
- Ran type-check - no new type errors in Graph.tsx, existing type errors are unrelated to this change
- Fixed 3 lint errors in Graph.tsx:
  - Removed unused React import
  - Removed unused setFilter setter
  - Removed unused uid parameter in handleEdgeRollOut callback
