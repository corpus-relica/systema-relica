# Modelling Session Semantics

How a modelling session behaves (#1157, ADR-028), beyond what the types say.

Types:
- `@relica/types` `write-path.ts`: the view model, field specs, preview, proposals
- `@relica/websocket-contracts` `clarity/session-events.ts`: requests and events
- `./types/session-model.types.ts`: the runtime's own records

## Lifecycle

```
INIT(procedureId, prefill?)            → view model
  loop: SET_FIELD | NEXT | SKIP | PUSH_CHILD | BACK | EDIT_DRAFT → view model (also pushed as STATE)
NEXT on the root's last step           → pending-commit (preview refreshed)
COMMIT(previewKey, collectionUid)      → facts written; the session is gone
ABORT                                  → the session is gone
```

Every request carries the caller Portal describes from the session: `actor`
(`userId`, `user` or `agent`) and `readContext` (visible collections). A session
belongs to the user who started it; for anyone else it doesn't exist ("Session not
found", the same answer as for an unknown or expired session). A caller with no
visible collections is refused: nothing is read with an empty scope.

Every failure is a rejected request with a reason.

## Fields and payloads

Each step's fields fill the procedure's #1106 payload at their `payloadPath`:

- a picked entity becomes its UID; a draft becomes a `{draft: id}` marker, its id
  negative text ("-1", "-2", …, `isDraftId` in `@relica/types`), never told apart
  by its sign or by looking like one (#31); a typed value stays text;
- an empty pick is `null`, never 0;
- text is trimmed text;
- a list is an array; a row field is an array of objects keyed by each column's
  `payloadPath`;
- a skipped step contributes nothing.

The procedure's `finalizePayload` fills what follows from the rest (a defining aspect's
default name "colour of an e-bike"; a typed value becoming a new value). The writers
decide what the payload means.

Values are keyed by step and field (`stepId::fieldId`): field ids repeat across steps.

## Events

### SET_FIELD
Sets a field of the current step to a value of the shape its spec takes (one value, a
list, a list of rows). A field not on the step, or a list for a single value, is
refused. The preview is marked stale; it refreshes at the next step change.

### NEXT
Rows of the step left wholly empty (an added row never filled in) are dropped first.
Refused while a required field of the step is empty, or a row lacks a required cell
("Parts, row 2: Part is required"): the view model lists which. On
the last step of a child frame, the child returns (below); on the last step of the
root, the session waits to be committed.

### SKIP
Only on a skippable step. What the step held is dropped. On a last step it finishes
the frame like NEXT.

### PUSH_CHILD
"Define new" for a field (or a cell of a row field: `target.row`, `target.column`)
whose sources offer that child procedure. A draft entity is created for the child,
named `name` when given, and the child frame starts on its first step. The source's
`reading` becomes the child's `purpose` in the view model: what the field states
about the new entity ("toilet is by definition intended to be suitable for a using
the bathroom"; `{row.<column>}` reads a cell of the row, e.g. the involvement picked).

A child may pick a draft still being defined further up the stack, in a field that
takes its category (never the frame's own subject). It is offered with
`inProgress` and a rationale quoting the purpose: the parent already relates to the
child that way, so it is picked only to state something else (e.g. that every using
the bathroom involves a toilet, which "intended to be suitable for" does not say).

### RETURN (runtime-internal)
When a child finishes, its payload is kept with its draft, and the draft is put where
it was asked for: the field, the end of a list, or the row's cell (a new row when no
row was given). The parent resumes on that step.

### BACK
Goes back one step and keeps the values: going back to look is not changing your mind.
On a child's first step it discards the child (a reopened draft is left as it was).
On the root's first step it does nothing. From pending-commit it returns to the last
step.

### EDIT_DRAFT
Reopens a finished draft (`uid`) to change it, also from pending-commit: its procedure
runs again from the first step with the values it had (kept with the draft when it
finished). Finishing it replaces the draft's payload and returns to the step it was
opened from; its entity stays wherever it is used. Refused for a draft already open on
the stack (the root included) or not finished.

## Drafts

A draft lives while something refers to it: a frame defining it, a field value, or
another live draft's payload. After every change the rest are dropped, so discarding a
child, going back past it, or overwriting the value it filled needs nothing else.

## Preview and commit

The preview writes every payload (completed children first, each after the drafts it
refers to and otherwise in the order they finished, then the stack from the innermost
frame out; a reopened draft counts once, as its frame) through the forms' writers:

- each draft gets a temporary UID ("1" to "99") in one batch, every marker replaced by
  it; a writer numbers its own new
  entities after its payload's, so each payload starts where the last one ended;
  when a payload refers to a draft written after it (a child picking its parent), a
  first pass measures each payload's numbers and a second writes with all known;
- the writers know the drafts' names and categories through the draft scope;
- a new value a new aspect kind already has (typed again in the parent) reuses it;
- the same triple from two payloads is written once;
- Clarity2's checks and Archivist's dry run give the verdict.

The preview's `key` is a hash of the payloads. COMMIT sends the key the person
reviewed; it is refused when the session is not waiting to be committed, when the
key no longer matches, or while the checks list errors. The batch goes to Archivist
with the caller's scope and author (#1102); a rejection keeps the session waiting,
with Archivist's reasons.

## Storage

A session is plain data in a `SessionStore`: a JSON file per session in
`RELICA_CLARITY2_SESSION_DIR` (default `<tmpdir>/relica-clarity2-sessions`), so a
Clarity2 restart keeps it, until the store moves to Aperture (#1178); 24 h without a
change and it is gone. A file stored before text UIDs (#31) has no current
`schemaVersion` and is dropped and deleted when read. Session ids name the files, so only UUID-shaped ids are read. The statechart is restored from its SCION snapshot for each request, and
requests to one session run one at a time. Each change records its actor and, for an
accepted agent proposal, the proposal's id.
