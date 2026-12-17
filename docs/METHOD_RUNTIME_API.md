# Method Runtime API Reference

> Usage-oriented reference for SDK and client developers. Covers access paths, available methods, parameter contracts, and dispatch behavior.

## Access Paths

The method runtime is exposed through three interfaces. All require authentication (Bearer JWT).

### REST (Portal)

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `GET /method/list/:uid` | GET | List methods available on an entity (including inherited) |
| `POST /method/invoke` | POST | Execute a method on an entity |

### WebSocket (via Portal → Archivist)

| Action | Purpose |
|--------|---------|
| `method:invoke` | Execute a method |
| `method:list` | List available methods |
| `method:resolve` | Resolve which method would dispatch (without executing) |

### SDK

```typescript
sdk.portal.invokeMethod(entityUid, methodName, params)
```

The SDK delegates to `POST /method/invoke` internally.

---

## Invoke Method

### REST: `POST /method/invoke`

**Request Body:**

```typescript
{
  entityUid: number;         // Target entity UID (required)
  methodName: string;        // Method name to invoke (required)
  params?: Record<string, unknown>;  // Method-specific parameters
  collectionUid?: number;    // Explicit collection override
}
```

**Response (200):**

```typescript
{
  createdFacts?: number[];   // UIDs of facts created
  deletedFacts?: number[];   // UIDs of facts deprecated
  entityUid?: number;        // Primary entity affected
  returnUids?: number[];     // UIDs of returned entities (for read methods)
  [key: string]: unknown;    // Method-specific return data
}
```

**Error (422):**

```typescript
{
  statusCode: 422;
  message: string;           // Interpreter/validation error detail
  entityUid?: number;
  methodName?: string;
}
```

### WebSocket: `method:invoke`

**Payload:**

```typescript
{
  entityUid: number;
  methodName: string;
  params?: Record<string, unknown>;
  visibleCollections?: number[];
  defaultCollectionId?: number | null;
  collectionUid?: number | null;
}
```

**Response event:** `method:invoked` with same shape as REST response.

### Returned things

Every UID a method returns is hydrated before it reaches the caller (`MethodResolutionService`, `src/method-runtime/resolution/`):
- a fact UID → `{_factUid, lh, rel, rh}`;
- anything else → `{uid, quintType, nature, model}`, where `model` is pulled with the canonical spec of its category and nature (`canonical-specs.ts`) and carries `_taxonomy`:
  - for a kind: its lineage;
  - for an individual, or a piece of information: the kind it dispatches by, then that kind's chain, each kind once (#1360).

A piece of information (a value of an information kind, #1121) has its own model (#1360), so `getEntity` on a note answers:
- `name`;
- `text` (its 1726 fact's partial definition);
- `kinds` (`{uid, name}` for each kind it is a value of);
- `subjects` (`{uid, name, relationUid, relation}`, everything that is `subject > 1273 cone > info`, with the stored phrase, e.g. "is described in");
- `carriers` (`{uid, name}`, `carrier > 4996 > info`).

Each field is a pull scalar (`{_factUid, value}`).

---

## List Methods

### REST: `GET /method/list/:uid`

Returns all methods available on the entity, including those inherited from supertypes. On a kind these are the kind's own methods; on an individual, the methods its kind gives its individuals (see Dispatch Semantics).

**Query:** `forIndividuals=true` (a kind only): list the methods the kind's individuals have instead of the kind's own, e.g. what any car can do, asked of the kind "car". Refused for an individual. WS `method:list` takes the same `forIndividuals` in its payload (#1304).

**Response:**

```typescript
{
  success: true;
  data: {
    entityUid: number;
    methods: MethodInfo[];
  }
}
```

**MethodInfo shape:**

```typescript
{
  name: string;          // Method name (wire API identifier)
  definedOn: number;     // Kind UID where the method is defined
  params: ParamDef[];    // Parameter definitions
  inherited: boolean;    // true if inherited from a supertype
  description?: string;  // Human-readable purpose
}
```

**ParamDef shape:**

```typescript
{
  name: string;          // Parameter name (used as key in params object)
  type: string;          // "number" | "string"
  required: boolean;
  description?: string;
}
```

---

## Resolve Method

### WebSocket: `method:resolve`

Resolves which method definition would handle a call without executing it. Useful for introspection and debugging dispatch.

**Payload:**

```typescript
{
  entityUid: number;
  methodName: string;
}
```

**Response:**

```typescript
{
  entityUid: number;
  methodName: string;
  resolvedFrom: number;  // Kind UID where the method was found
  chain: number[];       // Full supertype chain walked during resolution
  params: ParamDef[];    // Parameters of the resolved method
}
```

---

## Dispatch Semantics

A method is wired to a kind one of two ways (#1304):

- **2069** "can have as aspect a": the kind's **individuals** have the method (`getDriver` on vehicle, asked of Zephyr's car).
- **1727** "has aspect": the **kind itself** has it (`addSynonym` on anything, asked of the kind "car").

A method for both is wired both ways (`rename`). Dispatch:

1. **An individual:** the runtime looks up its **classification kind** (relation 1225; the lowest fact UID when it has several) and walks that kind's lineage (relation 1146): `[kind, parent, grandparent, ..., ANYTHING]`, looking only at **2069** wirings.
   - **A piece of information stored as a value** (`note > 1726 > kind`, #1121) dispatches the same way, as an individual of its information kind (#1186): it walks its own lineage, every kind it is a value of and their supertypes, looking at **2069** wirings. A value of any other kind (a colour, a unit) takes no methods: `Entity "red" (551759) is a value of "colour" (550003), so it takes no methods: of the values, only pieces of information do`.
2. **A kind:** the runtime walks the kind's own lineage, `[kind, parent, ..., ANYTHING]`, looking only at **1727** wirings.
3. It walks from most-specific to most-general; the first match wins, and the method executes with the entity as context.

So methods defined on a supertype are inherited: a method wired 2069 on `PHYSICAL_OBJECT` (730044) is callable on any individual classified under any physical object subtype, and one wired 1727 on it on any kind of physical object. A method sent to the wrong side is refused with a hint, e.g. `No method "getDriver" for a kind: it is a method of a kind's individuals, not of the kind itself. Entity 670024 is a kind; send it to one of its individuals.`

---

## Collection Scoping

Facts created by methods are assigned a `collection_uid` using this priority:

1. **Explicit** `collectionUid` from the request body
2. **Default** `defaultCollectionId` from the authenticated user's context
3. **First visible** collection as last resort
4. **null** if no collections available

The chosen collection must be in the user's `visibleCollections` (enforced by the interpreter). Collection 0 is globally visible and always allowed.

---

## Registered Methods

Each method below is for the individuals of the kind it's listed under, unless it says **kind** (the kind itself, wired 1727) or **both** (wired both ways), #1304.

No remove method takes a fact UID (#1271, #1305, #1315): each takes the other thing, as the method that writes the fact does, and removes only its own relation's fact between the two (not a sub-relation's). With nothing to remove it does nothing, without failing. Every remove answers `removed`: the facts it deleted, empty when nothing matched, so a caller can tell the two apart (#1315, #1343).

### Physical Object (730044)

#### Write Operations

| Method | Description | Required Params | Optional Params |
|--------|-------------|-----------------|-----------------|
| `create` | Create a new physical object of this kind (**kind**: sent to the kind; physical-object kinds only, #1338) | `kindUid`, `name` | `description` |
| `createKind` | Create a new kind (subtype) (**kind**) | `name` | `description`, `supertypeUid` |
| `addQualifiedAspect` | Attach a qualitative aspect (e.g., color=blue) | `aspectKindUid`, `qualificationUid` | `qualificationName` |
| `addQuantitativeAspect` | Attach a quantitative aspect (e.g., width=120cm) | `aspectKindUid`, `valueStr` | `unit`, `unitName` |
| `removeAspect` | Remove an aspect this thing has (`self > 1727 > aspect` exactly; nothing if it isn't this thing's). Its number goes too only when nothing else uses it (numbers are shared by name; #1315) | `aspectUid` | |
| `disconnect` | Remove the connection with another thing (1487 exactly, whichever end is stored first; #1305) | `targetUid` | |
| `makePartOf` | Establish composition | `wholeUid` | |
| `removePart` | Remove composition (`self > 1190 > whole` exactly; #1305) | `wholeUid` | |
| `putIn` | Place in container | `containerUid` | |
| `takeOut` | Remove from container (`self > 4692 > container` exactly; #1305) | `containerUid` | |
| `locate` | Assign spatial location | `locationUid` | |
| `removeFromLocation` | Remove spatial location (5138 exactly: a sub-relation's fact, e.g. containment, stays; #1271) | `locationUid` | |
| `enterState` | Entity enters a state | `stateKindUid` | |
| `show` | Text shown on a screen (#1274). Mounted on visual display unit 70449, Gellish's screen kind (#1298) | `text` | |
| `setBlockShape` | Give a part a block shape in its own coordinate system (Part 8, #1395). Its shape is modelled by a solid block (origin at a corner, length along x, width along y, height along z). Called again, it replaces the three numbers. Another unit is refused, and so is an assembly. Numbers are written as the library writes them (`148.375`) and found by name | `length`, `width`, `height`, `unitUid` | |
| `defineCoordinateSystem` | Give an assembly (an apartment) a coordinate system for its parts to be placed in: its shape is modelled by a geometric model, with no block. Called again, it returns what is there (#1395) | `unitUid` | |
| `placeIn` | Place this thing's coordinate system in the reference's: a displacement `x, y, z` in the **reference's** unit (the call takes no unit) and rotations `rx, ry, rz` in degrees, turned into [0, 360). Called again for the pair, it replaces the values. Refused when either thing has no coordinate system, or when the reference is the thing itself (#1395) | `referenceUid`, `x`, `y`, `z`, `rx`, `ry`, `rz` | |
| `unplace` | Delete this thing's placement in the reference, with its displacement and orientation (the values stay). Answers `removed` (#1395) | `referenceUid` | |

#### Read Operations

| Method | Description | Required Params | Returns |
|--------|-------------|-----------------|---------|
| `getAspects` | All aspects of entity | — | Aspect facts |
| `getConnections` | Entities connected to this one (the room a doorway connects; `connect` is on connection assembly, #1302) | — | Connected entity UIDs |
| `getParts` | Components of this entity | — | Part entity UIDs |
| `getWholes` | Entities this is part of | — | Whole entity UIDs |
| `getContained` | Entities inside this container | — | Contained UIDs |
| `getContainers` | Containers holding this entity | — | Container UIDs |
| `getLocated` | Entities at this location | — | Located UIDs |
| `getLocation` | Where this entity is located | — | Location UIDs |
| `getEntity` | Full entity model with all facts (**both**) | — | Entity model |
| `getKind` | Classification kind of entity | — | Kind UID |
| `getSupertypes` | Supertype hierarchy (**kind**) | — | UID chain |
| `getSubtypes` | Direct subtypes (**kind**) | — | Subtype UIDs |
| `getStates` | States this entity can occupy | — | State UIDs |
| `getOccurrencesFor` | Occurrences involving this entity | — | Occurrence UIDs |
| `getCurrentStates` | States this entity is in now. On physical object on purpose: only a physical object can be in a state (#1271) | — | State UIDs |

---

### Occurrence (193671)

#### Write Operations

| Method | Description | Required Params | Optional Params |
|--------|-------------|-----------------|-----------------|
| `createOccurrence` | Create an occurrence of this kind (**kind**; `create` is for physical objects only, #1338) | `kindUid`, `name` | `description` |
| `setOccurrencePeriod` | Set temporal extent: a period with both ends (4872) | `beginMs`, `endMs` | |
| `setOccurrencePoint` | Anchor at the interned point in time (4800) | `atMs` | |
| `setOccurrenceBegin` | Set begin timestamp: a new period that begins then (4872) | `atMs` | |
| `setOccurrenceEnd` | Record when it ended: closes its period, or gives it one that only ends; refused if its period already ends (see [Ending at a time](#ending-at-a-time-1349)) | `atMs` | |
| `addParticipant` | Add participant to occurrence (5644) | `participantUid` | |
| `removeParticipant` | Remove that participant (5644 exactly) | `participantUid` | |
| `addInvolvement` | Involve a thing in this occurrence (`occurrence > rel > object`, 4767 cone). Occurrence only since #1302 | `objectUid`, `involvementRelUid` | |
| `removeInvolvement` | Remove that involvement (the relation exactly, #1271) | `objectUid`, `involvementRelUid` | |
| `occursBefore` | This occurrence comes before another (1388, both occurrences; #1302) | `successorUid` | |
| `occursAfter` | This occurrence comes after another (1388) | `predecessorUid` | |
| `causeBeginOf` | This occurrence causes the begin of a state (4671, the cause is an occurrence) | `stateUid` | |
| `causeEndOf` | This occurrence causes the end of a state (4672) | `stateUid` | |
| `removeCauseBeginOf` | Remove that this occurrence causes the begin of a state (4671 exactly; #1305) | `stateUid` | |
| `removeCauseEndOf` | Remove that this occurrence causes the end of a state (4672 exactly; #1305) | `stateUid` | |
| `isTriggeringOf` | This occurrence triggers another (2026; its roles want creation or termination events) | `targetUid` | |
| `isTriggeredBy` | This occurrence is triggered by another (2026) | `triggerUid` | |

#### Read Operations

| Method | Description | Returns |
|--------|-------------|---------|
| `getParticipants` | Participants in this occurrence | Participant UIDs + roles |
| `getInvolvements` | Involvements in this occurrence | Involvement facts |
| `getPeriod` | Temporal period | Begin/end dates |
| `getPoint` | Point-in-time | Date |
| `getSuccessorOccurrences` | Chronologically next occurrences | Occurrence UIDs |
| `getPredecessorOccurrences` | Chronologically previous occurrences | Occurrence UIDs |
| `getEffects` | What this occurrence causes (1922; #1302) | State UIDs |

The event methods (`occursBefore` … `getEffects`) were on state until #1302. Occurrence is under state, so every occurrence also has the State methods below.

---

### State (790123)

#### Write Operations

| Method | Description | Required Params |
|--------|-------------|-----------------|
| `createState` | Create a state of this kind that nothing is in (**kind**; #1363, experimental). `enterState` makes a state something is in. A client can make a goal, a wanted state, with it. An occurrence kind is refused. Optional `description` | `kindUid`, `name` |
| `transitionState` | Transition to a successor state | `toStateUid` |
| `exitState` | End the state: `atMs?` records when (as `setOccurrenceEnd`), `viaOccurrenceUid?` writes the cause of end (4672); with neither it writes nothing | — |
| `setOccurrenceBegin` | Set begin timestamp: a new period that begins then (4872) | `atMs` |
| `setOccurrenceEnd` | Record when it ended: closes its period, or gives it one that only ends; refused if its period already ends | `atMs` |
| `relateCause` | Record what caused this state (`cause > 1922 > self`) | `causeUid` |
| `unrelateCause` | Remove that cause (1922 exactly: cause of begin and end stay, see Occurrence; #1305) | `causeUid` |
| `addQualifiedAspect` | Attach qualitative aspect | `aspectKindUid`, `qualificationUid` |
| `addQuantitativeAspect` | Attach quantitative aspect | `aspectKindUid`, `valueStr` |
| `removeAspect` | Remove an aspect this state has, and its number when nothing else uses it (#1315) | `aspectUid` |

#### Read Operations

| Method | Description | Returns |
|--------|-------------|---------|
| `getStateOccupant` | Entity occupying this state | Physical object UID |
| `getTransitionSuccessors` | Possible next states | State UIDs |
| `getTransitionPredecessors` | Previous states | State UIDs |
| `getCauses` | Causal predecessors | State UIDs |
| `getAspects` | Aspects of this state | Aspect facts |

What is done TO a state stays here (`causedByBegin`, `causedByEnd`, `relateCause`, `getCauses`: the caused side of 1922 is a state). Ordering events and causing are on Occurrence (#1302); how plain states are ordered is #1191.

#### Ending at a time (#1349)

Every method that takes an end time records it through `setOccurrenceEnd`: `exitState` and `endState` (`atMs`), `anchorEnd`, `transitionState` and `changeInto`/`transitionTo` (`atMs`: the old state ends then), and `drove` (`endMs`).
- **It has an open period** (`self > 4872 > period`, begun by `setOccurrenceBegin` or `enterStateAt`): the period is closed, `period > 1281 > point`.
- **It has no period** (entered with `enterState`, no time): it gets a period that ends then and has no begin, because the begin isn't known (`periodUntil`, named `period·until <ms>`).
- **Its period already ends**: refused, and nothing is written. The 422 names the end it has: `"kitchen light - on" (1000123) already ends at 2026-10-15T10:00:00.000Z. reanchorEnd moves an end.` Inside `changeInto` or `transitionTo` the whole call is refused; in a script it is the failed step.

Before #1349 the last two answered success and wrote nothing.

`exitState(atMs)` without `viaOccurrenceUid` writes no cause of end (4672), so `getCurrentStates` (which reads 4672) still lists the state.

---

### Period in time (2064)

| Method | Description | Required Params |
|--------|-------------|-----------------|
| `openPeriod` | A new period that begins at `beginMs` (1384), named `period·<ms>` (**kind**) | `beginMs` |
| `periodUntil` | A new period that ends at `endMs` (1281) and has no begin, named `period·until <ms>` (**kind**; #1349) | `endMs` |
| `closePeriod` | This period ends at `endMs` (1281); refused if it already ends (#1349) | `endMs` |

The begin and end points are interned by name (`findOrCreatePoint`); periods are not.

---

### Information (970002)

Pieces of information are values of an information kind (`note > 1726 > note kind`, #1121), and these methods run on them as on individuals of that kind (#1186). See `docs/dev/modelling-expressions.md` "Information" for the facts each writes. `getVersions` and `getCurrentVersions` read Archivist's relation tree along 1393 (`fact:getRelationTree`, #1358), the same one a value's model reads for the details panel, so both name the same versions and current versions.

| Method | Description | Required Params |
|--------|-------------|-----------------|
| `recordInformation` | A new piece of information of this kind, the text as its definition; a new one every time, never found by name (**kind**) | `name` (`text?`) |
| `describes` | This information describes a subject (`subject > 5046 > self`) | `subjectUid` |
| `presentOn`, `getCarriers`, `removeFromCarrier` | Its carriers (`carrier > 4996 > self`) | `carrierUid` / — / `factUid` |
| `newVersion` | A next version: a new piece of information of the same kind, `new > 1393 > self`; versions may branch | `name` (`text?`) |
| `getVersions` | Every version in its tree (1393 either way), oldest first, at most 100 (native) | — |
| `getCurrentVersions` | The tree's branch ends, the versions nothing is a next version of (even one past the cap): one, or several when it branched (native; `getCurrentVersion` until #1186) | — |
| `include`, `getIncluded`, `getIncluders` | Parts: `whole > 5630 "includes as information" > part`, the whole first | `includedUid` / — / — |
| `assertFinding` | A finding in this record: a new piece of information of the finding kind, `record > 5630 > finding`, optionally `about > 1273 > finding` | `findingKindUid`, `findingName` (`aboutUid?`, `text?`) |
| `instantiateElement` | An element of this claim, `claim > 5630 > element` | `elementKindUid`, `elementName` (`text?`) |
| `getDeclaredElements` | The element kinds a claim kind declares (1912; **kind**) | — |
| `supportProposition`, `contradictProposition`, `getEvidenceBearingOn`, `getSupportingEvidence`, `getContradictingEvidence` | Evidence: this information supports or contradicts a proposition | `propositionUid` |

---

### Connection Assembly (340022)

Doorways, archways and other things that connect (#1302; on physical object before, so every physical object offered them). The connected room keeps `getConnections` and `disconnect` on Physical Object.

| Method | Description |
|--------|-------------|
| `connect` | This assembly connects a physical object (`targetUid`; 1487, the assembly first) |
| `getConnected` | What this assembly connects |

### Social Entity (990157)

People and organizations (#1271; on physical object before, so every physical object offered them):

| Method | Description |
|--------|-------------|
| `drives` | This party drives a vehicle (`vehicleUid`; drivership, party first) |
| `removeDrivership` | No longer drives it (`vehicleUid`) |
| `getDrivenVehicles` | The vehicles this party drives |
| `drove` | An episode of driving (`vehicleUid`, `beginMs?`, `endMs?`) |
| `assertClaim` | This party asserts a claim (`actKindUid`, `claimKindUid`, `claimName`, `aboutUid?`, `text?`): the act (performed by this party) outputs the words ("<claim> - words", 553991 assertion), which present the claim, a piece of information (#1186) |
| `owns` | This party owns a thing (`ownedUid`; 4907, owner first; a repeat is a no-op). On anything until #1302 |
| `getOwned` | What this party owns |
| `removeOwnership` | No longer owns it (`ownedUid`; 4907 exactly, #1271) |

### Vehicle (670122)

| Method | Description |
|--------|-------------|
| `getDriver` | Who drives this vehicle (#1271). Relica's motor vehicle and car are under vehicle since migration 017 |

### Anything (730000)

Methods registered on `ANYTHING` reach every kind (the **kind** ones) and every individual (the others) whose lineage reaches it:

| Method | Description |
|--------|-------------|
| `getEntity` | Full entity model (**both**) |
| `getKind` | Classification kind |
| `getSupertypes` | Supertype hierarchy (**kind**) |
| `getSubtypes` | Direct subtypes (**kind**) |
| `changeSupertype` | Move a kind from one supertype to another (`fromUid`, `toUid`, `definition?`; **kind**), #1262 |
| `addSynonym` | Give a kind a synonym (`phrase`; **kind**); an individual gets one with `addAlias` |
| `addAlias` | Give a name: synonym, abbreviation, code … (`phrase`, `relationUid`, `languageUid?`; **both**), #1269 |
| `relateTo` | Write a fact relating the thing to another (**both**), #1269 |
| `getDescriptions`, `addDepiction`, `getDepictions`, `linkDepiction` | Descriptions and pictures (**both**) |
| `reclassify` | Move an individual from one kind to another (`fromKindUid`, `newKindUid`), #1262 |
| `rename` | Rename the thing (`name`; native, entity rename's rules; **both**), #1262 |
| `getOwner` | Who owns this thing (`* > 4907 > self`); the owner side is on Social Entity (#1302) |

---

## Usage Examples

### Add a quantitative aspect via REST

```bash
curl -X POST http://localhost:2204/method/invoke \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "entityUid": 800001,
    "methodName": "addQuantitativeAspect",
    "params": {
      "aspectKindUid": 550012,
      "valueStr": "120.5",
      "unit": 570001,
      "unitName": "centimetre"
    }
  }'
```

`valueStr` is the number as written: plain digits, an optional `-` in front, at most one decimal point. Its UID follows from that text (120.5 is `#1205E-1`, 120.50 is `#12050E-2`, a different number; [MDR-003](dev/MDR/MDR-003-gellish-number-uids.md)), and so does its kind, so there is no kind parameter. Anything else (`.5`, `5.`, `1,000`, `1e3`, `120.5 cm`) fails the call with how to write it (#28).

### List available methods on an entity

```bash
curl http://localhost:2204/method/list/800001 \
  -H "Authorization: Bearer $TOKEN"
```

### Create an individual via method invoke

```bash
curl -X POST http://localhost:2204/method/invoke \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "entityUid": 730044,
    "methodName": "create",
    "params": {
      "kindUid": 730044,
      "name": "My Telescope"
    }
  }'
```

### Enter a state

```bash
curl -X POST http://localhost:2204/method/invoke \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "entityUid": 800001,
    "methodName": "enterState",
    "params": {
      "stateKindUid": 790200
    }
  }'
```

### Transition between states

```bash
curl -X POST http://localhost:2204/method/invoke \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "entityUid": 900050,
    "methodName": "transitionState",
    "params": {
      "toStateUid": 900051
    }
  }'
```

Note: `transitionState` takes an existing State entity UID, not a kind UID. Call `enterState` first to create the state entity, then pass its UID here.

---

## Error Handling

| HTTP Code | Meaning | Common Causes |
|-----------|---------|---------------|
| 200 | Success | Method executed |
| 401 | Unauthorized | Missing or invalid JWT |
| 422 | Unprocessable | Method not found, param validation failed, collection not visible, interpreter error |

The 422 response body includes a human-readable `message` field with the specific failure reason (e.g., "No method 'foo' found on entity 800001 or any supertype").

---

## Key Constraints

- **`transitionState` takes `toStateUid`** — an existing State entity UID, not a kind UID. The caller must create the target state first via `enterState`.
- **Portal route params are strings** — the controller coerces them to numbers via `ParseIntPipe`. If calling WebSocket directly, ensure UIDs are numbers, not strings.
- **Method param names are the stable wire API** — the exact string keys in the `params` object must match the registered method's `ParamDef.name` values.
- **Max recursive call depth: 10** — methods that invoke other methods (via DSL `invoke:` steps) are limited to 10 levels of nesting.
- **Guest sessions cannot invoke** — write operations require authenticated user context.
- **A method body runs in a deterministic interpreter; the LLM never interprets a method body.** An agent calling methods (NOUS, an importer, an MCP client) turns natural language into a method name, the entity it is called on and its params; what the method writes is decided by its stored body alone.

---

## Not Built

Two ideas from the runtime's design are not implemented; nothing in the interpreter or the DSL parser supports them.

- **`super()`**: a method that overrides one of the same name higher up its owner kind's lineage would call `super()` to run the ancestor's method too, the dispatch walk resuming past the kind that owns the running method. Today the first match on the lineage runs alone, and a method that needs another one calls it by name with an `invoke:` step.
- **Methods as facts**: a method body is stored today as DSL text in the `full_definition` of the method's classification fact. With method bodies decomposed into facts, each binding and each step would be a fact of its own, so the graph itself could answer what a method reads and writes, and a method could be inspected or changed like any other knowledge.
