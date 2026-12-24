# @relica/websocket-contracts

Shared WebSocket API contracts and types for Relica services. This package provides type-safe message schemas and optional validation utilities to ensure alignment between WebSocket producers and consumers.

## 🎯 Purpose

This package solves the critical problem of **WebSocket API alignment** between services by:

- **Centralizing contracts** - Single source of truth for all WebSocket APIs
- **Type safety** - Compile-time checking of message structures with TypeScript
- **Optional validation** - Simple validation utilities for development debugging  
- **Direct action usage** - Actions are used directly as WebSocket topics (no mapping layer)

## 📋 Standards & Conventions

### Message Structure

All WebSocket messages follow a base structure:

```typescript
interface BaseMessage {
  id: string;              // UUID for message identification
  type: 'request' | 'response' | 'event';
  timestamp?: number;      // Optional timestamp
  correlationId?: string;  // Links related messages across services
}
```

### UIDs are text

Every UID in a contract is a `Uid` (TypeScript) or `uidSchema` (Zod), both from `@relica/types` (#26); there is no other copy. A UID is text in one of two shapes: digits (`"730000"`, at most `"9007199254740991"`) or `#` and a number as written (`"#34E-1"` is 3.4, `"#340E-2"` is 3.40; #28, [MDR-003](../../docs/dev/MDR/MDR-003-gellish-number-uids.md)). `uidSchema` is strict: a JSON number, `"0"`, a leading zero, a negative, a name or padded text is refused, never converted, and so is a `#` number that isn't in its canonical form (`"#007"`, `"#-0"`, `"#1E+6"`). A form's pick that is still empty is `null`, never 0, and a fact with no collection (`collection_uid: null`) is global. Through Portal, a create with no `collection_uid` goes to the caller's default and a global one is asked for with `global: true` (#32, see Fact updates and creates below). A UID in a URL path is encoded: `GET /model/%2334E-1`, since a bare `#` starts the fragment and the UID is cut off.

Never compare UIDs by size or turn them into numbers: "1000000000" sorts before "730000" as text, and `Number("#34E-1")` is NaN. Ask `@relica/types`' predicates instead (`isTempUid`, `isLibraryCollection`, `isDateUid`, `isMintedFactUid`, `compareUids` …), or their SQL twins; a lint rule flags the rest (#27, [`docs/dev/uid-predicates.md`](../../docs/dev/uid-predicates.md)).

### Topic/Action Convention

**Format**: `{domain}/{action}` - Actions ARE the WebSocket topics

- **domain**: Logical grouping (setup, search, model, cache, etc.)
- **action**: Specific operation (get-status, create-user, reset-system, etc.)

**Examples**:
```typescript
PrismActions.GET_SETUP_STATUS  // 'setup/get-status'
PrismActions.RESET_SYSTEM      // 'setup/reset-system'
PrismActions.CREATE_USER       // 'setup/create-user'

FactActions.SUBMIT_FACT        // 'facts/submit-fact'
FactActions.SUBMIT_BATCH       // 'facts/submit-batch'
```

**Why this simplified approach?**
- ✅ Actions are directly used as WebSocket topics (no mapping layer)
- ✅ Clean and readable
- ✅ Consistent domain/action structure  
- ✅ Easy to namespace and organize
- ✅ Reduces complexity and potential mapping errors

### Service Actions

Actions use kebab-case and should be descriptive:
- `get-setup-status` (not `status`)
- `reset-system` (not `reset`)
- `create-user` (not `user`)

## 🚀 Quick Start

### Installation

```bash
yarn add @relica/websocket-contracts
```

### Basic Usage

```typescript
import { 
  PrismActions, 
  ValidationUtils,
  createDebugValidator 
} from '@relica/websocket-contracts';

// Use action directly as WebSocket topic
const topic = PrismActions.GET_SETUP_STATUS; // 'setup/get-status'

// Optional validation for debugging
const validation = ValidationUtils.validateBaseMessage(message);
if (validation.success) {
  // Message is valid
} else {
  console.error('Validation failed:', validation.error);
}

// Or use debug validator for specific schemas
const debugValidator = createDebugValidator(true);
const result = debugValidator.validateMessage(SomeSchema, message, 'setup/get-status');
```

## 📖 API Reference

### Core Exports

```typescript
// Service actions (constants)
import { PrismActions, PrismEvents, FactActions, ApertureActions } from '@relica/websocket-contracts';

// Message schemas and types
import { 
  SetupStatusSchema, 
  GetSetupStatusRequestSchema,
  type SetupStatus,
  type GetSetupStatusRequest 
} from '@relica/websocket-contracts';

// Simplified validation utilities
import { 
  ValidationUtils,
  createDebugValidator,
  type ValidationResult
} from '@relica/websocket-contracts';

// Base message types
import { 
  BaseMessage, 
  BaseRequest, 
  BaseResponse, 
  BaseEvent 
} from '@relica/websocket-contracts';
```

### ValidationUtils

```typescript
// Validate message against base message schema
ValidationUtils.validateBaseMessage(message: unknown): ValidationResult

// Validate message against a specific Zod schema
ValidationUtils.validateWithSchema<T>(schema: z.ZodSchema<T>, message: unknown): ValidationResult<T>
```

### Debug Validator

```typescript
// Create a debug validator with optional console logging
const debugValidator = createDebugValidator(enabled: boolean);

// Validate message with optional action name for logging
debugValidator.validateMessage(schema: z.ZodSchema, message: unknown, actionName?: string): ValidationResult
```

## 🔧 Adding New Service Contracts

### 1. Define Service Actions

```typescript
// src/services/my-service.ts
export const MyServiceActions = {
  QUERY_DATA: 'data/query',           // Actions ARE the topics
  UPDATE_CONFIG: 'config/update',
  GET_STATUS: 'status/get',
} as const;
```

### 2. Create Message Schemas

```typescript
import { z } from 'zod';
import { BaseRequestSchema, BaseResponseSchema } from '../base';

// Request schema
export const QueryDataRequestSchema = BaseRequestSchema.extend({
  service: z.literal('my-service'),
  action: z.literal(MyServiceActions.QUERY_DATA),
  payload: z.object({
    query: z.string(),
    filters: z.record(z.unknown()).optional(),
  }),
});

export type QueryDataRequest = z.infer<typeof QueryDataRequestSchema>;

// Response schema  
export const QueryDataResponseSchema = BaseResponseSchema.extend({
  data: z.object({
    results: z.array(z.unknown()),
    total: z.number(),
  }).optional(),
});

export type QueryDataResponse = z.infer<typeof QueryDataResponseSchema>;
```

### 3. Export from Service File

```typescript
// src/services/my-service.ts (continued)
export {
  MyServiceActions,
  QueryDataRequestSchema,
  QueryDataResponseSchema,
  type QueryDataRequest,
  type QueryDataResponse,
};
```

### 4. Add to Main Index

```typescript
// src/index.ts
export * from './services/my-service';
```

**That's it!** No registry needed - actions are used directly as WebSocket topics.

## 🧪 Development & Testing

### Development Mode Validation

Use `devValidator` for verbose logging during development:

```typescript
import { devValidator, ContractUtils } from '@relica/websocket-contracts';

// Development validator with console logging
const result = devValidator.validateRequest('setup/get-status', message);

// Or use the development utilities
const result2 = ContractUtils.dev.validate.request('setup/get-status', message);
```

### Contract Testing

Test your implementations against contracts:

```typescript
import { ContractUtils, PrismActions } from '@relica/websocket-contracts';

describe('WebSocket Message Contracts', () => {
  it('should validate setup status request', () => {
    const message = {
      id: '123e4567-e89b-12d3-a456-426614174000',
      type: 'request' as const,
      service: 'prism',
      action: PrismActions.GET_SETUP_STATUS, // 'setup/get-status'
    };
    
    const result = ContractUtils.validate.request(PrismActions.GET_SETUP_STATUS, message);
    expect(result.success).toBe(true);
  });

  it('should validate setup status response', () => {
    const response = {
      id: '123e4567-e89b-12d3-a456-426614174000',
      type: 'response' as const,
      success: true,
      data: {
        status: 'in-progress',
        stage: 'database-setup',
        message: 'Setting up database connections...',
        progress: 45,
        timestamp: new Date().toISOString(),
      },
    };
    
    const result = ContractUtils.validate.response(PrismActions.GET_SETUP_STATUS, response);
    expect(result.success).toBe(true);
  });
});
```

## 🔄 Migration Guide

### From Legacy WebSocket Messages

1. **Identify current actions** - Map existing WebSocket handlers to new action constants
2. **Use actions as topics** - Actions are now directly used as WebSocket topics
3. **Add to registry** - Create contracts for validation (development only)
4. **Update services** - Use shared action constants in Portal/Prism/etc.
5. **Enable validation** - Add contract validation in development mode

### Service Integration Example

```typescript
// Portal service (client side)
import { PrismActions } from '@relica/websocket-contracts';

// Use action directly as WebSocket topic
const message = {
  id: uuidv4(),
  type: 'request' as const,
  service: 'prism',
  action: PrismActions.GET_SETUP_STATUS, // 'setup/get-status'
};

// Send via WebSocket using action as topic
this.socketClient.emit(PrismActions.GET_SETUP_STATUS, message);
```

```typescript
// Prism service (handler side)
import { PrismActions } from '@relica/websocket-contracts';

@SubscribeMessage(PrismActions.GET_SETUP_STATUS) // 'setup/get-status'
async handleGetSetupStatus(client: Socket, data: any) {
  // Validate in development
  if (process.env.NODE_ENV === 'development') {
    const validation = ContractUtils.dev.validate.request(PrismActions.GET_SETUP_STATUS, data);
    if (!validation.success) {
      console.error('Invalid request:', validation.error);
    }
  }
  
  // Handle the request...
}
```

## ⚡ Performance Considerations

- **Schema validation** - Only enabled in development mode by default
- **Registry lookup** - O(1) contract lookup by action string
- **Lazy loading** - Import only what you need from service contracts
- **Tree shaking** - Individual exports for minimal bundle size
- **No runtime mapping** - Actions are used directly as topics (zero overhead)

## 🤝 Contributing

### Adding New Domains

When adding a new logical domain (e.g., `auth`, `workflow`, `reporting`):

1. Create domain-specific actions: `auth/login`, `workflow/execute`, `reporting/generate`
2. Group related functionality under the same domain
3. Document domain purpose and scope
4. Follow existing patterns for consistency

### Best Practices

- **Action names**: Use descriptive `domain/action` format (`setup/get-status`, `data/query`)
- **Schemas**: Include all required fields, make optional fields explicit with Zod
- **Validation**: Enable in development, disable in production for performance
- **Types**: Export both schemas and TypeScript types for each message
- **Documentation**: Add clear descriptions to all registry contracts
- **Testing**: Test both success and failure validation cases

## 📚 Examples

### Fact Submission with Collections

```typescript
import { FactActions, FactSchema, FactSubmitBatchMessageSchema } from '@relica/websocket-contracts';

// Single fact submission (UIDs are text; Archivist names the collection from its UID)
const singleFactMessage = {
  lh_object_uid: '123456',
  rel_type_uid: '1146',
  rh_object_uid: '789012',
  collection_uid: '500001',
  partial_definition: 'A car is a vehicle'
};

// Use action directly as WebSocket topic
socket.emit(FactActions.SUBMIT_FACT, singleFactMessage);

// Batch fact submission
const batchMessage = {
  facts: [
    {
      lh_object_uid: '123456',
      rel_type_uid: '1146',
      rh_object_uid: '789012',
      collection_uid: '500001',
      partial_definition: 'A car is a vehicle'
    },
    {
      lh_object_uid: '234567',
      rel_type_uid: '1146',
      rh_object_uid: '789012',
      collection_uid: '500001',
      partial_definition: 'A truck is a vehicle'
    }
  ]
};

socket.emit(FactActions.SUBMIT_BATCH, batchMessage);

// Response handling
socket.on(FactActions.SUBMIT_FACT, (result) => {
  console.log('Fact created:', result.fact_uid);
  console.log('Collection:', result.collection_name);
});

socket.on(FactActions.SUBMIT_BATCH, (result) => {
  console.log('Batch created:', result.facts.length, 'facts');
  result.facts.forEach(fact => {
    console.log(`Created fact ${fact.fact_uid} in collection ${fact.collection_name}`);
  });
});
```

### Contract Validation

```typescript
import { FactSubmitBatchMessageSchema, ValidationUtils } from '@relica/websocket-contracts';

// Validate batch submission
const validation = ValidationUtils.validateWithSchema(
  FactSubmitBatchMessageSchema,
  batchMessage
);

if (validation.success) {
  // Message is valid, proceed with submission
  socket.emit(FactActions.SUBMIT_BATCH, batchMessage);
} else {
  console.error('Validation failed:', validation.error);
}
```

See existing contracts for reference patterns:

- **Prism Service**: `src/services/prism.ts` - Complete service contract example
- **Fact Service**: `src/services/archivist/facts.ts` - Fact submission contracts
- **Message Registry**: `src/registry.ts` - Contract definitions and validation schemas
- **Base Types**: `src/base.ts` - Foundation message types with Zod schemas
- **Validation Utilities**: `src/validation.ts` - Runtime validation patterns

## 🧩 Modelling form payloads

`PreviewModelRequest.model` (`modelling/preview`) is either an adopted form's shared payload or an unadopted model. The payload schemas live in `@relica/types` (`src/modelling/`, keyed by `modelType`), which Viewfinder's mappers and Clarity2's writers both use. Clarity2 refuses an adopted payload whose shape doesn't match. See "Form payloads" and "Adding a form payload" in `packages/clarity2/AODF.md` (#1106). The facts each form's writer emits are in [`docs/dev/modelling-expressions.md`](../../docs/dev/modelling-expressions.md) (#1108). The preview's `validation` is Clarity2's verdict on the model's content; for an adopted form, Viewfinder lists its errors and keeps Submit shut until it passes (#1110).

`modelling/submit` (`POST /model/submit`, #1261) writes one payload with the server deciding: Clarity2 previews it again and refuses, writing nothing, on the payload's validation errors, no facts, or Archivist's dry run rejecting a fact (a dry run that couldn't run doesn't refuse; Archivist checks again at write), the same gate as session commit. Clients send `SubmitModelRequest` (`{model, previewKey?}`); `previewKey` is the preview's `key` (a hash of its facts), and a submit whose facts changed since is refused. Every outcome is data (`SubmitModelResult`: `written` with the facts and `factIds`, `refused` with `reasons`, or `uncertain`: it may have been written, so look before submitting again); only an access denial is an error.

## 🧭 Modelling sessions

`modelling/session-*` (`services/clarity/session-events.ts`, #1157, ADR-028): a person defines one new concept step by step. Clients send the request; Portal adds `actor` and `readContext` from the session (a client's own claim is ignored) and pushes the new view model as `modelling/session-state` to the owner's sockets after every change. A session's fields fill a #1106 payload, and commit sends the key of the preview the person reviewed. `modelling/session-suggest` asks NOUS for proposals (`nous.session/suggest` → `nous.session/suggestions`), which set nothing. Failures are rejected requests.

## ✍️ Method authoring

`method:define`, `method:update-definition` and `method:remove-definition` (`POST /method/define`, `PATCH /method/:uid`, `DELETE /method/:uid?key=…`) are for ADMINS only (#1326): a method definition is global (the method registry ignores collections), so writing one changes what every caller is offered and dispatched. Portal refuses anyone else from the session (REST 403, WS forbidden, `ADMIN_REQUIRED_MESSAGE` "Admin access required"), and Archivist refuses again from the caller description Portal sends: `callerScope` on define and update, `deleteScope` on remove (which also keeps its delete rules, #1045). Running methods (invoke, dry runs, script commits) is open to every signed-in user.

Each write is previewed first and sent with the preview's `key` (#1327), like a script commit. `method:preview-define`, `method:preview-update` and `method:preview-remove` (`POST /method/preview-define`, `POST /method/:uid/preview-update`, `POST /method/:uid/preview-remove`, admins only) run every check and write nothing; the answer (`MethodAuthorPreviewSchema`) has the body that would be stored (`definition`), the `mounts`, the `reasons` it would be refused and `warnings` that don't refuse, and a `key` only when nothing refuses. The checks:
- the DSL parses and uses only bracket keys and `assert:` validators the interpreter knows (`lintMethodDSL`; the interpreter itself still skips an unknown key);
- every `invoke:` names a mounted method (or the method itself);
- define: the kind is a kind, and no method of that name is mounted on it for that side yet (update changes that one; an update can't rename, remount or change side);
- an individuals'-side (2069) method that writes the called thing into a relation is mounted on a kind whose things can play that relation's role (#1271): a pure reader and a kind-side (1727) method aren't checked, and a relation that declares no role of its own below 2850 (relator/related, playable by anything) only warns;
- update and remove: not a system method (update: nor a native one); remove: refused while another method calls it and it is the last method of its name (calls go by name, resolved at run time).

The write re-runs the checks; the answer is data (`MethodAuthorResultSchema`, by `outcome`): `written`, `refused` (`reason` `invalid` with the `reasons`, or `changed`: the method or its mounts changed since the preview, so preview again) or `uncertain` (Archivist didn't answer in time: look at the method list before trying again). A write without a key is refused (REST 400). Writes run one at a time per Archivist. In-process callers (E2E fixtures, content checks) still use `MethodAuthorService` directly, unchecked.

## 📜 Method scripts

`method:dry-run-script` (`services/archivist/method.ts`, #1264) dry-runs a list of method calls as one run: every step goes through the normal invoke inside one rolled-back scope, so later steps see what earlier ones made, and nothing is written. A step is `{let?, target, method, args?}`; `target` is a UID or a reference, and any value in `args` may be one. `$name` is the named step's first return value, `$name.key` a named one (whole strings only; `$$` is a literal `$`); a reference to a later or unknown step is refused before anything runs. At most `MAX_SCRIPT_STEPS` (500) steps. The answer has each step's `wouldCreate`/`wouldDelete`, its return values as UIDs (`values`) and hydrated (`returnMap`), and the netted totals. A failing step stops the run with `ok: false` and `failedStep` (index, `let`, method, message), the steps before it still listed; a denial of the caller's access is an error instead. UIDs a dry run mints are burned, so a commit (#1276) mints different ones. Clients send `MethodDryRunScriptInputSchema`; Portal adds the caller description.

A dry run whose every step ran also answers `key`. `method:commit-script` (`POST /method/commit-script`, #1276) commits that script all or nothing: clients send `MethodCommitScriptInputSchema` (the steps, `collectionUid`, and the dry run's `key`); the steps run again in one transaction that commits only if every step runs, the run's key matches (it writes what was reviewed: new things' UIDs differ, anything else must not) and Submit's check accepts it. The answer's `outcome` is `committed` (the facts written), `refused` (nothing written; `reason` `failed-step`, `changed`, `invalid`, `timeout` or `busy`, since one script commit runs at a time) or `uncertain` (it may or may not have been written: check the graph before committing again). Portal answers all three with 201.

A real `method:invoke` (and `POST /method/invoke`) writes all or nothing (#1054): nested `invoke:` steps included, a failure anywhere, or a run over 105 s, rolls back everything it wrote, and the deletion and change events (`fact:deleted`, `entity:deleted`) go out only after it commits. Before it commits, the facts it created go through Submit's check (#1266, the same check as `fact:submitBatch`); if any fails, or the check can't run, nothing is written and the invoke fails with "Submit's check refuses what this method would write. Nothing was written." followed by one line per refused fact (the first 10, then "and N more"): a WS error, REST 422.

Both dry runs (`method:dry-run` and `method:dry-run-script`) also answer `validation` (`DryRunValidationSchema`, #1265): what Submit (`fact:submitBatch`) would say about `wouldCreate`, checked inside the rolled-back scope, so new things have their real UIDs and classifications and every role is checked (stricter than the Modelling preview, where new things carry temp UIDs). Same shape as `fact:validateBatch`, with each error's `fact_uid`. In a dry run it only reports; committing (a real invoke, a script commit) refuses on it.

A method's facts carry WHO RAN IT (#1454): every fact a method writes (invoke, both dry runs, a script commit, a library edit, nested `invoke:` steps included) has the caller's username as `author` and their person UID as `author_uid` (null when the session has no person). Portal sets both from the session on what it sends Archivist (`author`, `authorUid` beside the caller description: `MethodCallerFields` on `MethodInvokeRequestSchema`, `MethodDryRunScriptPayloadSchema`, `MethodCommitScriptPayloadSchema` and the two library edit payloads; the client inputs strip them, so a client can't claim an author). A session with no username is refused (REST 401, WS unauthorized), never falling back to the email, and Archivist refuses a wire method call that names no author (`METHOD_CALLER_REQUIRED_MESSAGE`). Only in-process callers (fixtures, content checks) still write "system". A script's key covers the author, so a script dry-run by one person and committed by another is refused as `changed`, and a dry run made before this change can't be committed after it: dry-run it again.

## 🗂 Owned collections

`entity:collection-create|-delete|-references|-empty` (`services/archivist/entities.ts`, #1288): a user creates private collections they own, writes into them (`collectionUid` on method invokes and dry runs, `ownedCollections` in their payloads), and drops or empties them. The caller description (`DeleteScope`) carries `writableCollections` = default + owned and `defaultCollectionId`; without the latter every writable collection counts as the default (`isCallerDefault`), which refuses more, never less. A drop or an empty (#1314) that would leave facts elsewhere pointing at things defined only in the collection is refused (`COLLECTION_REFERENCED_MESSAGE`), and so is one that would cut anything off from 730000 "anything" (#1073); nothing confirms past either (#1073 removed `confirmReferences`), and `entity:collection-references` answers the `refusal` beforehand. Rules and API: [`docs/dev/owned-collections.md`](../../docs/dev/owned-collections.md).

## 🧱 Duplicates and last definitions

Archivist refuses a **duplicate fact** on every create (#810): the same relation relating the same two things in the same roles (each fact's phrase says which end plays role 1, so a fact stored the other way round with its inverse phrase counts), where the writer can see it (for a name fact, a thing related to itself, the names count too, so two different synonyms are both fine). `fact:submitBatch` answers it as a rejection (`field: "general"`, "… already exists (fact N)" or "is given twice"); `fact:validateBatch` reports it the same way. `fact:relateByTriple` (`POST /fact/relate`) still answers the existing fact the same way round.

A delete is refused when it would leave a thing with **no defining fact** (1146/1225/1726 or a subtype) while other facts still mention it, whole-entity deletes included; one of several supertypes may go, and a delete that removes everything about the thing is allowed. A delete or an update (#1073), collection drops and empties included, is also refused when it would **cut a thing off from 730000 "anything"**: the thing's 1146/1726 chain, or a kind it is classified as, no longer reaching the root. The refusal names up to three things ("This would cut … off from "anything" (730000) …"); one the caller can't see gets the opaque denial. `fact:unrelateByTriple` (`POST /fact/unrelate`) deletes nothing when several visible facts share the triple and lists them as `matches`; delete the one meant by fact UID (`user:deleteFact`, `DELETE /fact/:uid`).

An entity delete (`user:deleteEntity`, `POST /entities/delete`, a method's `delete:` step) also deletes the thing's **period, its points and their time values** when nothing else uses them and the caller may delete them (#1392); anything shared, still used or out of the caller's reach stays, and the delete goes ahead. `entity:deleted`'s `uids` names everything that went.

## ✏️ Fact updates and creates

A fact CREATE through Portal (`POST /fact/submit-batch`, `/fact/relate`, a new draft of `POST /model/persist`, WS `fact:create`, `fact:submitFact`, `fact:submitBatch`) is described from the session (#1102, `describeFactCreate`): `author` is the session's username and `author_uid` its person, a client's `collection_name` and scope are dropped, and the collection is read this way (#32): absent, `null` or `""` means the caller's default; `global: true` asks for a global fact (no collection; Archivist allows admins only, a user gets the create denial), and with a `collection_uid` beside it is refused (400); `"0"`, `0` or any other non-UID is refused (400). Every other UID column a client fills (`lh_object_uid`, `rel_type_uid`, `rh_object_uid`, roles, unit, contexts, language, `creator_uid`) must be UID text, or `null`/`""` for not given, on a create and on an update (400 / WS bad request): Archivist's fact writes don't refuse a JSON number, and its temporary-UID check takes text, so a number `1` used to be stored as the thing itself. `global` is not part of any schema: Portal removes it before Archivist sees the fact.

**A fact may name only things its writer can see** (#190). A create that names anything else, in any column that names a thing (both sides, the relation, roles, unit, contexts, language), is refused with `unavailableMessage(uid)`, `"<uid> is unavailable"`; an update only for a UID the stored fact doesn't already name. The answer is the same for a thing in another user's private collection, one with no definition and one that doesn't exist, and it carries no name. A caller sees a thing when a fact that defines it (1146, 1225, 1726) is global, public or in their collections; "anything", calendar days and numbers are everyone's, and a temporary UID is a new thing. It is not a denial (`isDenialMessage`): recognise it with `isUnavailableMessage`. Portal answers 422, or a bad request on a socket; `fact:submitBatch` and `fact:validateBatch` answer it as data, per fact with its `index` and `field`; a method invoke or dry run fails with it, and a script answers it as its `failedStep`. The names a refusal lists (`expected`, "accepted names: …") are only those in facts the caller sees (#183).

**A public entity is defined only by public facts** (#178). A create or an update that would give a public entity a definition (exactly 1146, 1225 or 1726, the entity on the left) in a private collection, or one that rests on a private entity, is refused; so is one by a caller who may not change the public definitions it has. Anyone but an admin gets the ordinary denial (`CREATE_DENIED_MESSAGE` / `UPDATE_DENIED_MESSAGE`). An admin who has the authority gets `definitionRefusedMessage(reason)`, "Definition refused: …", which says which rule it was; it is not a denial, so recognise it with `isDefinitionRefusedMessage`. Portal answers 422, or a bad request on a socket. `fact:validateBatch` doesn't predict it.

`fact:validate` and `fact:validateBatch` must carry the caller's `visibleCollections`, an empty list meaning global and public facts only; Portal sends the session's and ignores a client's.


`fact:update` (`FactUpdateMessageSchema`), `fact:upsert` and `fact:upsertBatch` (#1051) are FLAT: the fact's UID and the columns to change, with the `callerScope` Portal builds from the session (the batch carries one, at top level, for all its `updates`). Archivist decides on the fact's STORED collection with the delete rule: a user changes facts in their default and owned collections, an admin in any collection they see and global ones. A `collection_uid` other than the stored one moves the fact and needs the target allowed too, so only admins make a fact global; an absent one leaves the fact where it is, and `collection_name` follows the UID. A fact the caller can't see answers as not found; one they may not change, `UPDATE_DENIED_MESSAGE` (Portal: 403 or forbidden). A payload without `callerScope` is refused. Clients send no collection on a re-expression (`FactReExpressMessageSchema`), and `POST /model/persist` decides its existing-fact drafts the same way.

A fact's history columns are the platform's to write (#1452, Archivist `fact/wire-columns.ts`). A wire CREATE (`fact:create`, `fact:submitFact`, `fact:submitBatch`, `fact:relateByTriple`, a new draft of `push:persist`) keeps a stated `effective_from` (start of validity) and ignores the client's `successor_uid`, `latest_update` and `created_at`; a wire EDIT (`fact:update`, `fact:upsert`, `fact:upsertBatch`, an existing draft of `push:persist`) ignores those and `effective_from` too, so an edit naming only them answers "No fields to update". Ignored, never refused, so a client that echoes a whole row still works. An `approval_status` of `replaced`, `history` or `deleted` (any case) is refused on all of them ("A fact can't be given the status …"), `fact:submitBatch` included, which throws rather than answering it as data; `proposed` and `accepted` pass. Method steps and other in-process writers don't go through the wire and are unaffected.

The people and the reason (#1453, migration 039; *Semantic Modeling in Formal English* columns 13, 6 and 24): `creator_uid` is the person who first proposed the fact (who may not be who wrote the line), kept on a wire create and ignored on an edit, like a start of validity; `author_uid` is the UID half of `author`, which Portal stamps from the session's person on every create it describes (a client's claim is replaced, and removed when the session has none), and an edit ignores; `reason` (why a row's status became what it is) is ignored on every wire create and edit. `FactSchema` and `@relica/types` `Fact` name all three; `effective_from` and `latest_update` are `timestamptz` since migration 036 and read as ISO text or null.

## 🧮 Entity embeddings

`embeddings:backfill-start` / `embeddings:backfill-status` (`services/archivist/embeddings.ts`, #963): Archivist fills `entity_embeddings` from each thing's names and definition, embedded by NOUS (`nous.ai/embed`, #962). Start returns at once (or reports the job already running) and the caller polls; never start again because a request timed out. The start payload picks the whole corpus, one `collectionUid`, or a list of `uids`, and `force` re-embeds unchanged rows. Status `waiting` means NOUS is unavailable and the job is retrying. Internal-network actions (Prism, the Archivist CLI), like the taxonomy rebuild.

`search:hybrid` / `user:hybridSearch` (`services/archivist/search.ts`, #965) use them for meaning matches: name matches come first, then things whose meaning is close to the term. `vectors: false` asks for names only, and the answer's `retrieval.vectors` (`used | skipped | unavailable`) says whether meaning matches were part of it; `unavailable` (NOUS down, slow or unconfigured) is never an error. Each hit's `sources` says which side found it; `score` only orders one answer.

## 🎯 Resolve

`search:resolve` / `user:resolve` (`services/archivist/resolve.ts`; Portal `POST /generalSearch/resolve`, 200, #1309) answers which existing thing each mention means, for a program filling a slot (an importer's method parameter, a modelling-session field).

**The request.** Clients send `ResolveInputSchema` `{mentions}`: up to 25 mentions from one document, which may feed each other candidates. Each mention is `{mention, want, under?, context?}`:
- `want`: `kind | individual | value | relation | any`. A `value` needs `under`, and `any` answers no plain values.
- `context`: `{passage?, description?, related?, source?, ends?}`. `related` and `ends` are names, with UIDs once known; `ends` are a relation's two sides as written.

Portal adds the session's `visibleCollections`. A hidden `under` or related UID is refused with `resolveHiddenThingMessage`, never answered empty.

**The answer** (`ResolveResultSchema`) holds `judge` and one `answers` entry per mention, in order.
- **Per mention:**
  - `verdict`: `matched` (with `uid`, and for a relation `reading` `{first: role1 | role2, phrase, via: name | 6066 | 1986}`, absent when the mention is none of its wordings and not clearly nearer one direction's), `probably-new` or `ambiguous`;
  - the judge's `probability`, and `newProbability`, its probability for "a new thing" whatever the verdict (#1310: with each candidate's `probability` it lets a caller try another cut-off);
  - `candidates`: up to 8, each with its evidence card (`EvidenceCardSchema`: names, nature, category, definition, collection, kinds and chain, a relation's readings and roles, up to 10 facts as sentences, and signals such as `foundBy`);
  - search's `retrieval`.
- **`judge`**: `{model, cutoff, calibrated, available, reason?}`. `calibrated` is false by default: #1310 measured jev-1.13.0 at 0.75 on resolve-eval set 3's hold-out (35 right, 3 duplicates, 1 wrong, 9 ambiguous of 48) on the Gellish 2012 library, and that setting is not measured on the Gellish 2020 library (#23); #49 re-measures, and NOUS's `JUDGE_CALIBRATED` overrides it. On 2012 a `matched` at that setting was right 38 times in 39; a `probably-new` on an epithet or a description ("his mentor", "the One") is unreliable, since the judge can't see what retrieval didn't find (resolve-eval's sets and harness are in a private repository, not published here). With no judge (NOUS down or unconfigured), `available` is false and every verdict is `ambiguous`.

**Who judges.** Archivist calls NOUS's stateless judge, `nous.ai/judge` (`NOUSJudgeRequestSchema`: items of `{mention, candidates, retrieval}`; `NOUSJudgeResponseSchema`: judgements, or a failure as data). NOUS owns the model, the cut-off and the verdict rules. It never answers `probably-new` when meaning search was unavailable, and never a UID that isn't among the candidates. The design and its measurements are in resolve-eval, a private repository.

## 🪜 Suggest a supertype

`search:suggest-supertype` / `user:suggestSupertype` (`services/archivist/suggest-supertype.ts`; Portal `POST /generalSearch/suggest-supertype`, 200, #1427) answers which existing kinds a new concept is a kind of, for a program bringing new concepts in (stage E). It is not `resolve`: resolve asks which existing thing a mention IS, this asks what a thing that isn't there yet is a kind OF.

**The request.** Clients send `SuggestSupertypeInputSchema` `{concepts}`: up to 10 (`SUGGEST_SUPERTYPE_MAX_CONCEPTS`), usually one document's. Each is `{term, definition, definitionSource?, category?, sentences?, source?}`: the judge reads the word and the definition (found or drafted); the others are kept for a reviewer (#128) and don't change the answer, because the measured setting read neither. Portal adds the session's `visibleCollections`.

**The answer** (`SuggestSupertypeResultSchema`) holds `judge` and one `answers` entry per concept, in order:
- `status`: `confident` (the first candidate may be pre-selected), `review` or `unplaced` (nothing found contains it);
- `candidates`: up to 5, best first, each with the judge's `probability`, `isA` and a card (`SupertypeCardSchema`: definitions, lineage from "anything", direct supertypes, existing subtypes and their count);
- `existsAs`: existing kinds the concept may already be (then `review`); `senseTraps`: same-word kinds in another sense;
- the judge's `confidence`, `noneProbability` and the `category` it read; `retrieval` (`vectors: used | unavailable`); `failed` when the judge couldn't place that concept (then `review` with the search's kinds).

**Who places.** Archivist reads the caller's 1146 spine and each concept's nearest kinds (names by `search:hybrid`, meaning by stored embeddings with no cut) and sends them to NOUS's stateless placer, `nous.ai/place` (`NOUSPlaceRequestSchema`: the spine as rows and each concept's `found`; `NOUSPlaceResponseSchema`: placements by UID, or a failure as data). NOUS walks the spine with Jev and owns the questions, the cut-off (0.9) and the status rules; it never answers `confident` without meaning search, and Archivist keeps only candidates of the spine it sent. Placement leaves no kind out since #21 (the "to occur" verb tree place-eval left out, 192806, is only in the 2012 library). With no judge (NOUS down or unconfigured), `available` is false and every status is `review`, with the search's kinds as candidates. Measured in place-eval (set 4, #1426, #1427; the set and its harness are in a private repository, not published here) on the Gellish 2012 library, with the verb tree left out: on its hold-out, three runs, 82–85% of the suggestions were acceptable or better and a `confident` was right 10 times in 13 (every miss one concept whose answer is a state, not a kind; see `runs/holdout-set4.md`). That setting (jev-1.13.0 at 0.9) is not measured on the Gellish 2020 library (#23), so `calibrated` is false by default; #49 re-measures, and NOUS's `PLACEMENT_CALIBRATED` overrides it.

## 🌳 Relation trees

`fact:getRelationTree` (`services/archivist/facts.ts`, #1358) answers the tree a thing belongs to along one relation. Send `FactGetRelationTreeMessageSchema` (`{uid, relationUid, visibleCollections}`); the answer is `RelationTreeSchema`:
- `members`: the thing and everything reached through facts of exactly that relation, either way, in the caller's collections and global facts, at most 100. In order: by steps from the members that are role 1 of no link (each step from a link's role 2 to its role 1), then by UID; a loop's members come last. A thing in no such fact is a tree of one.
- `links`: each fact between members, read by role from its phrase (#1248), with its stored names.
- `ends`: the members that are role 2 of no fact at all, even one reaching past the cap.
- `truncated`: the cap left something out.

It knows nothing of what the relation means. Clarity2's value model reads 1393 with it (`versions`, `current_versions`), as the `getVersions`/`getCurrentVersions` methods do, so the details panel and the methods answer alike. An empty scope answers nothing. Internal (Clarity2 → Archivist); Portal doesn't expose it.

## 🔁 Pull specs

`pull:fetch` (`services/archivist/pull.ts`; Portal `POST /model/pull` through Clarity2) answers one thing in the shape a spec gives: `{rootUid, spec, visibleCollections}`, with `spec` untyped (`z.any()`). The directives (`_via`, `_reverse`, `_array`, `_field`, `_cone`, `_category`, `_type`, `_recurse`) are listed in [`docs/dev/ADR/supporting-docs/PULL_API_DESIGN.md`](../../docs/dev/ADR/supporting-docs/PULL_API_DESIGN.md) ("Directives as built").

`_recurse: true | n` (#1344) repeats the enclosing node's shape along a node's `_via`, so one node follows a chain or tree of unknown length (1388, 1190, 1146). The pull's answer:
- marks a loop `_loop: true`;
- shows a shared thing in full under each route;
- stops at 500 steps along a chain and 2000 things in all;
- marks where a cap cut (`_truncated`, `_truncatedReason: "depth" | "budget"`);
- puts `_pull: {truncated, reason?, nodes}` on the root.

A cut is data, never an error, so check `_pull.truncated` before treating an answer as whole.

## 📣 Fact change events

Archivist's services announce every committed change to existing facts after COMMIT, whoever made it (a user, a method, an admin), and never for a dry run; its gateway broadcasts them to the connected services, with every UID column as text, as stored, and no `origin` (#995, #30):
- deletions (#1050, `services/archivist/deletion-events.ts`): `FactEvents.DELETED` `{fact_uids, deletedFacts}`, `EntityEvents.DELETED` `{uids, deletedFacts}`;
- rewrites (#1377, `services/archivist/change-events.ts`): `FactEvents.UPDATED` `{fact}` (the row as it now reads), `EntityEvents.RENAMED` `{entity_uid, new_name, changes: [{fact_uid, set}]}` (each fact the rename rewrote and the name columns that now hold the name), `EntityEvents.COLLECTION_UPDATED` `{collection_uid, collection_name, facts}` (its classification rows; every fact in it now carries `collection_name`);
- after direct SQL (#951, `services/archivist/touched.ts`): `facts:touched` `{factUids?, entityUids?}` names what a migration or a hand patch changed, and Archivist announces it like its own writes: the taxonomy caches are reconciled, the embeddings refreshed, and `FactEvents.RESYNCED` `{facts, missing}` carries the facts as they now read and the fact UIDs gone, 500 facts per event. Internal-network only, like `taxonomy:reconcile`.

Aperture applies them to the facts its environments hold and announces `ApertureEvents.UNLOADED_FACTS` / `UPDATED_FACTS` per changed environment, which Portal forwards to `env:<id>` as `system:unloadedFacts` / `system:updatedFacts`. Portal's own `entity:renamed` and `fact:updated` to Viewfinder are a different socket, payload `{ data }`, sent to the editor's environment only.

## 📊 Dashboard stats

`stats:get` and `stats:run-sweep` (`services/archivist/stats.ts`, #1043) feed Viewfinder's dashboard, its landing page. Clients send `StatsGetClientPayloadSchema` (`{checks: [{name, maxAge}], sweeps?}`) or `{name}`; Portal adds the session's caller description (`callerScope`) and refuses guests, and `stats:run-sweep` is admins only. Nothing runs on a timer:
- **counters**: committed writes counted from Archivist's change and deletion announcements, 24 hourly buckets: created, updated and deleted per visible collection (global as `uid: null`), everything else summed into `other`; renames; facts resynced after direct SQL; the last write (its author and collection only if the caller can see it);
- **checks**: each runs when its stored result is older than the asked `maxAge` (0 always runs), else the stored result answers; `ok | warn | fail` with a typed `value`, or `unavailable` with the error;
- **sweeps**: lists run only on `stats:run-sweep`; `stats:get` answers the last run, listing only things a fact the caller can see names (the rest counted in `hidden`);
- **rebuild**: the taxonomy rebuild as it is now (`TaxonomyRebuildStatusSchema`, held in memory), so a page can follow one while it runs (Viewfinder polls every 2 s then, else every 15 s).

Whole-graph numbers (row counts, cache coverage, sequences) are the same for everyone.

## 🩹 Things cut off from "anything"

`reconcile:list-cut-off`, `reconcile:preview-attach` and `reconcile:attach` (`services/archivist/reconcile.ts`, #1397) find things that don't reach 730000 "anything" (#1073's rule: their own 1146/1726 chain, or that of a kind they are classified as) and re-attach them, from Viewfinder's dashboard. Clients send `ReconcileListClientPayloadSchema` (`{limit?}`) or `ReconcileAttachClientPayloadSchema` (`{breakUid, targetUid, definition?}`); Portal adds `callerScope` and, on the two attach actions, `author` (the session's username) and refuses guests. These are people's actions, not graph methods.

- **list** answers each break: a `dead-end` (something cut-off things point at that has no supertype) or a `loop` (kinds that are each other's supertypes), with what hangs below it, a few examples, the collection an attach writes to, and `canAttach` / `why`. Only what the caller can see is named; the rest is counted (`hidden`, `hiddenBelow`).
- **preview-attach** answers the fact `break > 1146 > target` that would be written, what it fixes, the break's category afterwards and the `reasons` it would be refused; **attach** checks again and answers `attached` or `refused` (data). An unseen break or target is the opaque create denial (Portal: forbidden).
- The link goes in the break's own collection; a caller who may not write there is refused ("ask an admin"). `definition` is the "that …" clause, stored the library way.

## 📚 The library in method calls

The library is every collection setup loads from Gellish (UIDs below 1,000,000,000, `isLibraryCollection`) and global facts. Inside a method call (`method:invoke`, the dry runs, `method:commit-script`) it is read-only for everyone, admins included (#1340): a method can't rename a library thing, change or delete a library fact, or write into the library. The refusal names the collection (`libraryReadOnlyMessage`, REST 422, a script's failed step), since the library is public; a hidden fact anywhere keeps the opaque denial. Outside methods the rules are unchanged. A rename the caller may not make names the visible collection in the way (`namedUpdateDeniedMessage`; `isDenialMessage` recognises it as a denial, 403).

`library:preview-edit` and `library:commit-edit` (`services/archivist/library-edits.ts`) are the deliberate way, for admins only: an edit is `rename {uid, name}`, `move {uid, fromUid, toUid, definition?}` (a kind under another supertype) or `reclassify {uid, fromKindUid, newKindUid}` (an individual). Each runs the everyday method (`rename`, `changeSupertype`, `reclassify`) with all its checks, the library writable for that one call, and writes the new fact in the collection of the fact it replaces. Clients send `LibraryEditPreviewClientPayloadSchema` (`{edit}`) or `LibraryEditCommitClientPayloadSchema` (`{edit, key}`); Portal adds `callerScope` and the admin's `author`/`authorUid` (#1454), so what the edit writes names the admin who made it. The preview answers what would be written and removed (and for a rename how many facts carry the name), the `reasons` it would be refused, and a `key` when nothing refuses; the commit answers `written`, `refused` (`invalid`, `changed`: preview again, `timeout`, `busy`) or `uncertain` (look at the thing before trying again). Only for library things; a thing the caller can't see is the opaque denial.

## 🔗 Related Documentation

- [WebSocket API Documentation](WEBSOCKET_API_DOCS.md) - Comprehensive API reference for all services
- [Quick Reference Guide](QUICK_REFERENCE.md) - Common usage patterns and examples
- [Systema Relica Development Guide](../../CLAUDE.md) - Overall architecture and patterns

---

**Note**: This package is the foundation for all WebSocket communication in the Relica ecosystem. Changes here affect all services, so follow semantic versioning and coordinate updates across teams. The simplified action-as-topic approach reduces complexity while maintaining type safety.