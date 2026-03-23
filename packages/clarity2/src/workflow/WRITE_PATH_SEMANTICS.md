# Write-Path Behavioural Semantics

This document describes the runtime semantics of the SCION.core + DraftModel write-path architecture that are not fully expressible in TypeScript types alone.

For type definitions see:
- `@relica/types` → `write-path.ts` (public wire contract)
- `@relica/websocket-contracts` → `clarity/session-events.ts` (session events)
- `./types/session-model.types.ts` (internal runtime interfaces)

## Session Lifecycle

```
SessionInit(procedureId) → StepViewModel
  ↓
  loop:
    SessionEvent(SET_FIELD | NEXT | SKIP | PUSH_CHILD | BACK)
      → StepViewModel (updated)
  ↓
  SessionCommit(collectionUid) → Fact[]   (persist to KG)
  — or —
  SessionAbort()                          (discard everything)
```

A session is a single unit of work. It starts with `SessionInit`, evolves through a sequence of `SessionEvent` messages, and terminates with either `SessionCommit` (facts persisted) or `SessionAbort` (everything discarded).

## Event Semantics

### SET_FIELD

Sets the value of a field in the active frame.

- If the field has downstream dependencies (e.g. another field's candidates depend on this field's value), the server re-resolves those fields and returns an updated `StepViewModel`.
- Setting a field to `null` clears it.
- Setting a field whose value was previously produced by a child procedure (PUSH_CHILD → RETURN) to a different value invalidates the child's contributions (see Frame Invalidation below).

### NEXT

Advances from the current step to the next step in the active procedure.

**Validation contract:**
1. All fields with `FieldSpec.required === true` must have a non-null value.
2. No `ValidationIssue` with `severity: 'error'` may exist on the active frame.
3. If validation fails, the server returns the **same** StepViewModel with `validationIssues` populated. No state transition occurs.
4. If validation passes, the server emits any `createPatterns` as DraftFacts, advances to the next step, and returns the new StepViewModel.
5. `ValidationIssue` with `severity: 'warning'` does NOT block NEXT — warnings are informational.

### SKIP

Skips the current step without emitting its `createPatterns`.

- Only valid when `StepSpec.skippable === true`.
- The server silently advances to the next step.
- If the step is not skippable, the server returns an error.

### PUSH_CHILD

Pushes a child procedure frame onto the stack.

1. A new `ProcedureFrame` is created with `parentReturn` pointing to the active frame's `fieldId`.
2. If `seedContext` is provided, its values are pre-populated into the child frame's field values.
3. The server returns a StepViewModel with the child's first step as the active step, and the stack now includes both parent and child frames.

### RETURN

Emitted by the runtime when a child procedure reaches its terminal step and the user commits (NEXT on a terminal step in a child frame).

1. The child frame is popped from the stack.
2. `returnValue` is injected into the parent frame at `parentReturn.returnTargetFieldId`.
3. DraftEntities and DraftFacts created by the child frame (identified by `createdByFrameId`) are retained in the DraftModelSession.
4. The parent frame becomes active again and is re-resolved with the injected value.

If the child is discarded (BACK past the first child step), `returnValue` is `null`, the parent field is left empty, and the child's draft contributions are removed.

### BACK

Navigates to the previous step within the active frame.

- If the active frame has a previous step, the server moves to it.
- If the active frame is on its first step **and** it is a child frame, the child frame is popped (discarded) and the parent frame becomes active. No return value is injected.
- If the active frame is on its first step **and** it is the root frame, the event is a no-op (or returns an error, TBD).

## Child Return Semantics

The full lifecycle of a child procedure:

```
Parent step N has field F with source { kind: 'child-procedure' }
  ↓
User sends PUSH_CHILD { fieldId: 'F', procedureId: 'ChildProc' }
  ↓
Child frame pushed, child step 1 renders
  ↓
User fills child fields via SET_FIELD, advances via NEXT
  ↓
Child reaches terminal step, user sends NEXT
  ↓
Runtime emits RETURN { childFrameId, returnValue: EntityRef }
  ↓
Parent field F receives returnValue
Parent frame re-renders with F populated
Child's DraftEntities/DraftFacts retained

— OR (discard path) —

User sends BACK on child's first step
  ↓
Child frame popped, no returnValue injected
Child's DraftEntities/DraftFacts removed from DraftModelSession
Parent field F remains empty
```

## Frame Invalidation Semantics

Frame invalidation ensures draft consistency when the user's navigation would create contradictions between frames.

**When invalidation occurs:**

1. **BACK past a child-produced value**: If field F in the parent frame received its value from a child procedure (PUSH_CHILD → RETURN), and the user navigates BACK to a step before F, the child frame's contributions are invalidated:
   - All `DraftEntity` records with `createdByFrameId === childFrameId` are removed.
   - All `DraftFact` records with `createdByFrameId === childFrameId` are removed.
   - The parent's field F is cleared.

2. **SET_FIELD overwriting a child-produced value**: If field F was populated by a RETURN event, and the user sends SET_FIELD to change F to a different value, the same invalidation occurs — the child's contributions are removed.

3. **Cascading invalidation**: If child A's contributions included an entity that child B (a sibling or nested child) referenced, invalidating A's frame also invalidates B's references. The runtime must check for and handle cascading invalidation.

4. **Adopted draft work is preserved selectively**: if a draft entity produced by a child subtree is still referenced elsewhere in the live frame stack when the original parent field is overwritten or backed past, the runtime preserves the connected draft component needed to keep that surviving reference valid, rather than preserving the entire child frame wholesale. Unrelated sibling draft output from the same child frame is still invalidated.

5. **Fact-level adoption also preserves draft entities**: if a draft entity from an invalidated frame is still referenced by a fact that belongs to some other frame, that entity and the connected draft component needed to support it are preserved even if no field in the live frame stack directly holds its `EntityRef`.

**Invalidation is eager:** It happens immediately when the triggering event is processed, not lazily when the session commits.

## Merged KG + Draft Query Semantics

When resolving candidates for a field via `SemanticQueryService.queryCandidates()`:

1. Run the GEL query against the knowledge graph.
2. Query the DraftModelSession for draft entities that match the query's type constraints.
3. Merge both result sets into a single `EntityRef[]`, with draft entities marked via `isDraft: true`.
4. The frontend can distinguish draft candidates (showing them as "just defined" or similar).

This ensures that an entity defined in a parent frame or sibling step is immediately available as a candidate in subsequent steps or child procedures. Without this merge, the user could not reference their own in-progress work.

## StepViewModel Contract

The `StepViewModel` is the single response type for all session state changes. After any `SessionEvent`, the server returns a complete, self-contained view model. The frontend does not maintain session state locally — it renders whatever the server sends.

Key properties:
- `stack`: Outermost (root) frame first, innermost (active) frame last.
- `activeFrame`: Always equals `stack[stack.length - 1]`.
- `resolvedFields`: Fully resolved for the current step — includes current values, candidates, and validation issues.
- `draftFacts` / `draftEntities`: Accumulated across all frames, not just the active one.
- `status`: Reflects the overall session state, not individual step state.

## Transport Envelope Decision

The session request/response types (`SessionInitResponse`, `SessionEventResponse`,
etc.) are **bare payloads** — they do not use the existing `{ success, data, error }`
envelope that the current `PortalWebSocketClient.sendRequest()` path expects.

This is intentional. The new write-path contracts are transport-agnostic. The
adapter layer in #555/#556 decides whether to wrap them in the existing Socket.IO
acknowledgement envelope, use a new REST transport, or something else entirely.
The contracts should not encode assumptions about a specific transport shape.

If #555/#556 chooses to reuse the existing Socket.IO client, the adapter must
wrap responses in the `{ success: true, data: ... }` envelope before sending.
