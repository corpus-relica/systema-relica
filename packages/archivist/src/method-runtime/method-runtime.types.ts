import {
  type ParamDef,
  type MethodReturnEntry,
} from "@relica/websocket-contracts";
import { FactService } from "../fact/fact.service";
import { GellishBaseService } from "../gellish-base/gellish-base.service";
import { CacheService } from "../cache/cache.service";
import { EntityService } from "../entity/entity.service";
import { GraphServicePg } from "../graph/graph.service.pg";
import type { EntityRetrievalService } from "../entity-retrieval/entity-retrieval.service";
import type { ResolvedResult } from "./resolution/resolution.types";

/**
 * Callback for nested method invocation from inside a DSL body.
 * Bound by MethodRuntimeService into MethodContext so the interpreter can
 * dispatch call steps without depending on the runtime service directly.
 */
export type InvokeMethodFn = (
  entityUid: number,
  methodName: string,
  params: Record<string, unknown>,
  visibleCollections: number[],
  defaultCollectionId?: number | null,
  collectionUid?: number,
) => Promise<ResolvedResult>;

/** The person a method acts for (#1454): Portal's description of the session. */
export interface MethodAuthor {
  username: string;
  personUid: number | null;
}

/**
 * Execution context provided to every method implementation.
 * Gives access to Archivist's core services and the invocation parameters.
 */
export interface MethodContext {
  factService: FactService;
  gellishBaseService: GellishBaseService;
  cacheService: CacheService;
  entityService: EntityService;
  graphService: GraphServicePg;
  /**
   * For the native `rename` (#1262), which renames through #1074's
   * `renameEntity`. Absent where a spec builds the runtime without it.
   */
  entityRetrievalService?: EntityRetrievalService;
  entityUid: number;
  kindUid: number;
  visibleCollections: number[];
  defaultCollectionId?: number | null;
  collectionUid?: number | null;
  /**
   * Whether the invoking user is an admin (#1045). With visibleCollections and
   * defaultCollectionId it forms the caller's delete scope, which `delete:`
   * and `deprecate:` steps enforce. Absent means not admin.
   */
  isAdmin?: boolean;
  /**
   * Collections the invoking user owns besides their default (#1288): with
   * the default they are where the method may write and delete.
   */
  ownedCollections?: number[];
  /**
   * An admin's deliberate library edit (#1340, `LibraryEditService`): the
   * library is writable for this call. Every other method call has the
   * library read-only (`callerScopeOf`).
   */
  libraryEdit?: boolean;
  /**
   * Who called the method (#1454): the session's username and person UID,
   * written as the `author` and `author_uid` of every fact the method writes.
   * Absent for in-process callers (fixtures, content checks), whose facts
   * say "system".
   */
  author?: MethodAuthor;
  params: Record<string, unknown>;
  /** Current recursive call depth for DSL call steps. 0 on top-level invocations. */
  callDepth?: number;
  /** Nested-invocation callback bound by MethodRuntimeService. Consumed by DSLCallStep. */
  invokeMethod?: InvokeMethodFn;
}

/**
 * Result returned by a method execution.
 * Matches the MethodInvokeResponse.data shape from websocket-contracts.
 */
export interface MethodResult {
  createdFacts?: number[];
  deletedFacts?: number[];
  /**
   * The rows of the facts the run deleted (#1315), in memory for this call
   * only, so a method can return what it deleted: the resolution layer
   * hydrates a returned fact UID that's gone from these. Absent when the
   * run deleted nothing.
   */
  deletedRows?: Record<string, unknown>[];
  entityUid?: number;
  /** Keyed return values declared by DSL `return` / `return:` statement. Single-ref returns produce a scalar number; query-result refs produce number[]. Resolution layer hydrates these via Pull. */
  returnMap?: Record<string, number | number[]>;
  [key: string]: unknown;
}

/**
 * Which side of a kind a method is for (#1304): the kind itself (wired by
 * 1727) or the kind's individuals (wired by 2069). A kind is sent only the
 * first, an individual only the second; a method for both is wired twice.
 */
export type MethodSide = "kind" | "individual";

/**
 * A method definition registered in the runtime.
 * The `definition` field contains a DSL string that the interpreter executes.
 */
export interface MethodDefinition {
  name: string;
  kindUid: number;
  params: ParamDef[];
  description?: string;
  /** DSL body for DSL-authored methods. Empty string for native methods. */
  definition: string;
  /**
   * For NATIVE (TS-backed) methods (#871): the stable key into NATIVE_READERS.
   * Present iff the method's `full_definition` carries `{ native }` instead of
   * `{ dsl }`. When set, dispatch calls the registered TS reader instead of the
   * DSL interpreter; its returnMap flows through the SAME resolution layer.
   */
  native?: string;
  returns?: MethodReturnEntry[];
  entityUid?: number;
}

// --- DSL Intermediate Representation ---

/** A let binding: reference to existing entity, new entity, find-or-create, computed string, binding function, first/last-element extraction, or query. */
export type DSLBinding =
  | {
      type: "ref";
      name: string;
      uidVar: string;
      nameVar: string;
      optional?: boolean;
    }
  | { type: "new"; name: string; nameExpr: string; tempUid: number }
  | {
      type: "findOrNew";
      name: string;
      nameExpr: string;
      classifyRelUid: number;
      classifyVar: string;
      tempUid: number;
    }
  | { type: "str"; name: string; nameExpr: string }
  /** `let $x = fn($a, 6, "text")`: a BINDING_FUNCTIONS entry; args are `$refs`,
   *  numbers (#1269) or decoded text `{ text }` (#1270). */
  | {
      type: "fn";
      name: string;
      fn: string;
      args: Array<string | { text: string }>;
    }
  | { type: "firstElement"; name: string; sourceRef: string }
  | { type: "lastElement"; name: string; sourceRef: string }
  | DSLQueryBinding
  | DSLGelQueryBinding;

/**
 * A fact step: LH > REL > RH with optional bracket metadata.
 *
 * `relUid` is either a numeric literal (parsed at DSL-parse time) or a
 * `$paramName` string carried through to interpreter execution, where it's
 * resolved against `MethodContext.params`. See DSLv2b (#688).
 */
export interface DSLFactStep {
  type: "fact";
  lhRef: string;
  relUid: number | string;
  rhRef: string;
  metadata: Record<string, string>; // e.g., { uom: '$uomRef' }
}

/** A deprecate step: delete a fact by its UID reference. */
export interface DSLDeprecateStep {
  type: "deprecate";
  factRef: string; // e.g., '$factUid'
}

/** A delete step: delete an entity and all its facts by UID reference. */
export interface DSLDeleteStep {
  type: "delete";
  entityRef: string; // e.g., '$entityUid'
}

/** A guard step: conditional gate that skips remaining steps when condition is false. */
export interface DSLGuardStep {
  type: "guard";
  condition: GuardCondition;
}

/**
 * An assert step: terminal semantic-validation gate. Invokes a named TS validator
 * (registered in the interpreter) with resolved UID args; if the validator returns
 * an invalid verdict the whole method ABORTS with the validator's message — unlike
 * `guard:` (which tests mere ref existence, and skips rather than errors).
 *
 * Syntax: `assert: validatorName($ref1, $ref2)`
 * e.g.    `assert: reclassificationValid($self, $newKind)`
 *
 * This is the DSL→TS bridge for compatibility verdicts the DSL can't express
 * (guards only test row presence). Reusable by any validated-mutation method.
 */
export interface DSLAssertStep {
  type: "assert";
  validator: string; // named validator, e.g. 'reclassificationValid'
  args: string[]; // ordered $ref arg names, e.g. ['$self', '$newKind']
}

/**
 * Guard condition: 'exists' (ref is defined and truthy) or 'not_exists' (inverse);
 * 'numeric' (raw param value is scalar-coercible) or 'not_numeric' (inverse);
 * 'gte' (two-value ordering: raw ref >= raw compareRef, both numerically coercible).
 * The numeric and gte kinds read the RAW method params (not resolved refs) — they
 * exist to gate destructive steps on invalid input (e.g. setValue's $valueStr #859;
 * setDeadline's inverted dueMs < fromMs range #1015). A gte guard with either value
 * uncoercible/absent FAILS (skips) — an unordered pair is never a pass.
 */
export type GuardCondition =
  | { kind: "exists"; ref: string }
  | { kind: "not_exists"; ref: string }
  | { kind: "numeric"; ref: string }
  | { kind: "not_numeric"; ref: string }
  | { kind: "gte"; ref: string; compareRef: string };

/**
 * An if step: block-scoped conditional. Unlike `guard:` (which terminates the
 * whole method on fail), `if:` only skips its own body on fail — execution
 * continues with the next top-level step. Enables methods with multiple
 * independent optional parameters.
 *
 * Syntax:
 *   if: $ref exists
 *     <indented body — same step grammar as for_each body>
 *   <next top-level step>
 */
export interface DSLIfStep {
  type: "if";
  condition: GuardCondition;
  body: DSLExecutableStep[];
}

/** A query binding: graph pattern match that binds an array of results. */
export interface DSLQueryBinding {
  type: "query";
  name: string;
  pattern: {
    lh: string; // '$varName' or '*' (wildcard)
    relUid: number | string; // numeric literal or '$paramName' — see DSLv2b (#688)
    rh: string; // '$varName' or '*' (wildcard)
    /**
     * Exact-match relation modifier `=UID` (#891/#899): when true, the emitted
     * GEL statement carries `=` on the relation slot, suppressing descendant-
     * cone expansion (GEL_SPEC §5.2b). Parsed from `$lh > =4872 > *`. The `=`
     * is stripped before relUid, so resolution is unchanged.
     */
    relExact?: boolean;
  };
  /**
   * When present, the query result is destructured into parallel arrays:
   *   - [0]: factUid variable name (scalar number[])
   *   - [1]: entity variable name (ResolvedRef[] — uid + name from wildcard side)
   *
   * Syntax: `let [$factVar, $entityVar] = query: $lh > relUid > *`
   * When absent, the query uses the legacy opaque form (`let $name = query: ...`).
   */
  destructuredNames?: [string, string];
  /**
   * Post-query string filter on the matched facts' lh_object_name (#892).
   * Holds the `$param` token from `[lhName=$param]` bracket metadata; the
   * interpreter resolves it against ctx.params and keeps only facts whose
   * lh_object_name equals the resolved string. Needed because a fact whose
   * identity lives in a NAME slot (the self-referential 1981/1986 phrase
   * shape, #872) has no UID handle a plain `not_exists` guard could test.
   */
  lhNameFilter?: string;
}

/** A GEL-routed query binding: multi-line GEL block dispatched through the GEL pipeline. */
export interface DSLGelQueryBinding {
  type: "gelQuery";
  name: string;
  lines: string[];
  destructuredNames?: [string, string];
}

/** A single result item from a query binding. */
export interface QueryResultItem {
  uid: number;
  name: string;
  factUid: number;
}

/**
 * A for_each step: zip-iterate over parallel collections, executing body steps per item.
 *
 * Syntax: `for_each $v1, $v2 in $col1, $col2:`
 *   - loopVars: per-iteration binding names ([$v1, $v2])
 *   - collections: source collection names to zip ([$col1, $col2])
 *   - body: executable steps to run per iteration
 *
 * Supports arbitrary N collections. Iterates to shortest collection length.
 */
export interface DSLForEachStep {
  type: "for_each";
  loopVars: string[];
  collections: string[];
  body: DSLExecutableStep[];
}

/** A return step: declares which refs to hydrate via the resolution layer. Sugar form auto-keys from variable name; block form uses explicit keys. */
export interface DSLReturnStep {
  type: "return";
  entries: Array<{ key: string; ref: string }>; // e.g., [{ key: 'event', ref: '$event' }]
}

/**
 * A fact-capture step: creates a fact AND captures the resulting fact_uid into a ref.
 *
 * Syntax: `let $f = $lh > relUid > $rh`
 * Optional bracket metadata: `let $f = $lh > relUid > $rh [k=$ref]`
 *
 * Parsed into steps[] (not bindings[]) because it performs work (fact submission).
 * After the fact is submitted, the returned fact_uid is stored in refs as { uid: factUid, name: '' }.
 */
export interface DSLFactCaptureStep {
  type: "factCapture";
  varName: string; // e.g., '$f'
  lhRef: string; // e.g., '$entityRef'
  relUid: number | string; // numeric literal or '$paramName' — see DSLv2b (#688)
  rhRef: string; // e.g., '$targetRef'
  metadata: Record<string, string>;
}

/**
 * A call step: invoke another method on a target entity and optionally capture
 * the first returned entity UID into a caller-side ref.
 *
 * Syntax:
 *   invoke: methodName($targetRef, k1=$ref1, k2=$ref2)              // no capture
 *   let $var = invoke: methodName($targetRef, k1=$ref1, k2=$ref2)   // with capture
 *   invoke: create($kindRef)                                        // no extra args
 *
 * The target is always the first positional argument. Remaining tokens are
 * `key=$ref` pairs where the key is a param name and the value resolves to a
 * ref in the current refs map (or falls back to ctx.params).
 *
 * KNOWN LIMITATIONS (documented here, intentionally unfixed in this issue):
 *   1. (Fixed by #1054.) A real invoke runs on one transaction, nested calls
 *      included: if a call step fails partway through, nothing the invoke
 *      wrote remains. A dry run runs in a rolled-back scope (#1046).
 *   2. No dynamic method resolution. The method name is a parser-time literal,
 *      not a runtime-computed string.
 *   3. No cycle detection beyond the callDepth limit. Legitimate deep chains
 *      may false-positive at the configured limit — adjust MAX_CALL_DEPTH in
 *      method-runtime.service.ts if the catalog grows legitimately.
 */
export interface DSLCallStep {
  type: "call";
  /** Optional: capture the returned entity UID into this ref in the caller's map. */
  varName?: string;
  /** Target entity ref, always starts with `$` (e.g. `$periodKindRef`). */
  targetRef: string;
  /** Method name — parser-time literal. */
  methodName: string;
  /** Argument name → ref value map: a `$ref` or a bare numeric UID (#821). */
  args: Record<string, string>;
  /** Argument name → text, from `key="…"` (#1270), already decoded; passed as is. */
  literalArgs?: Record<string, string>;
  /** Param names whose refs may be absent — skip instead of throwing. */
  optionalArgs?: string[];
  /** Destructured capture: extract multiple keys from nested returnMap.
   *  When present, varName is empty — all captures are explicit per-key. */
  destructuredCaptures?: Array<{ key: string; varName: string }>;
}

/** Union of all executable DSL step types, ordered by definition line. */
export type DSLExecutableStep =
  | DSLFactStep
  | DSLDeprecateStep
  | DSLDeleteStep
  | DSLGuardStep
  | DSLAssertStep
  | DSLIfStep
  | DSLForEachStep
  | DSLReturnStep
  | DSLFactCaptureStep
  | DSLCallStep;

/**
 * @deprecated Use DSLFactStep instead. Kept for backward compatibility.
 */
export type DSLStep = Omit<DSLFactStep, "type">;

/** Parsed DSL output. */
export interface ParsedMethodDSL {
  bindings: DSLBinding[];
  steps: DSLExecutableStep[];
}
