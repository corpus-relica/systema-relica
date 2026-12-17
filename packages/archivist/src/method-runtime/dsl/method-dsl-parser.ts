import {
  DSLAssertStep,
  DSLBinding,
  DSLCallStep,
  DSLDeleteStep,
  DSLDeprecateStep,
  DSLExecutableStep,
  DSLFactCaptureStep,
  DSLFactStep,
  DSLForEachStep,
  DSLGelQueryBinding,
  DSLGuardStep,
  DSLIfStep,
  DSLQueryBinding,
  DSLReturnStep,
  ParsedMethodDSL,
} from "../method-runtime.types";
import { isDigitUid, isUid, MAX_TEMP_UID, tempUid, Uid } from "@relica/types";
import { BINDING_FUNCTIONS } from "../native/native-registry";

/** Built-in let forms; a malformed one is an invalid let, not an unknown function. */
const RESERVED_BINDING_FORMS = new Set([
  "new",
  "str",
  "first",
  "last",
  "findOrNew",
]);

/**
 * Parse a method DSL definition into structured bindings and steps.
 *
 * DSL syntax:
 *   let $ref = $uid.$name                          — reference binding (param/context pair)
 *   let $ref = $uid.$name?                         — optional reference (skipped if param absent)
 *   let $ref = new($nameExpr)                      — new entity binding (allocates temp UID)
 *   let $ref = findOrNew($nameExpr, relUid, $var)  — find existing or create new entity
 *   let $ref = str($nameExpr)                      — computed string binding (no entity; uid=0 sentinel) (#699)
 *   let $ref = first($collectionRef)               — extract first element from query result array (#738)
 *   let $ref = fn($a, 6)                           — binding function (#1269): dateOf($y, $m, $d) → the date's
 *                                                    UID + MM/DD/YYYY name; firstWords($text, n) → text
 *                                                    (native/native-registry.ts BINDING_FUNCTIONS); an argument
 *                                                    may also be "text" (#1270), e.g. firstWords("…", 3)
 *   let $ref = query: $lh > relUid > *             — query binding (graph pattern match)
 *   let [$f, $e] = query: $lh > relUid > *          — destructured query (factUid + entity arrays)
 *   let $ref = query:                               — block-form GEL query (multi-statement, negation)
 *     $entityRef > 5448 > ?1                        —   indented GEL lines, conjunctive semantics
 *     !?1 > 1199 > ?                                —   negation via ! prefix (#760)
 *   for_each $v1, $v2 in $c1, $c2:                  — zip-iterate over parallel collections
 *     body steps (indented 2+ spaces)               — executed per iteration
 *   $lh > relUid > $rh                             — fact step (GEL-style triple)
 *   $lh > relUid > $rh [k=$ref]                    — fact step with bracket metadata; keys:
 *       uom, lhRole, rhRole, collection, language   —   a ref: its uid + name (#928; language #1269)
 *       definition                                  —   a text in both definition columns (individuals)
 *       definedAs                                   —   the library split: partial = text, full = "is a(n) <RH name> " + text (#1267)
 *       partialDefinition, fullDefinition           —   one column each (#1267)
 *       lhName                                      —   overrides lh_object_name (#872)
 *     a text key's $x is a param, else a binding's name (e.g. str())
 *   deprecate: $ref                                — deprecate (delete) a fact by UID
 *   delete: $ref                                   — delete an entity and all its facts by UID
 *   invoke: method($targetRef, k=$ref)             — call another method on a target entity
 *   let $var = invoke: method($targetRef, k=$ref)  — call + capture first returned entity
 *     an invoke arg is $ref, $ref? (skipped when absent), a bare UID, or "text" (#1270):
 *     double-quoted and decoded as a JSON string (\" \\ \n \t \uXXXX), so it may hold
 *     commas and parentheses; never optional; passed to the callee as written
 *   return $ref                                    — sugar return (key = variable name minus $)
 *   return $ref1, $ref2                            — multi-ref sugar (each becomes its own key)
 *   return:                                        — block-form return with explicit keys
 *     toState: $newState                           —   key: $ref pairs (indented)
 *     viaOccurrence: $occ
 *     (a key given twice joins its values into one list, #1315)
 *
 * Example:
 *   let $aspect = new($entityName-$aspectKindName)
 *   let $entityRef = $entityUid.$entityName
 *   let $aspectKindRef = $aspectKindUid.$aspectKindName
 *   $aspect > 1225 > $aspectKindRef
 *   $entityRef > 1727 > $aspect
 */
export function parseMethodDSL(definition: string): ParsedMethodDSL {
  const bindings: DSLBinding[] = [];
  const steps: DSLExecutableStep[] = [];
  // A counter; each new thing's temporary UID is `tempUid(counter)`.
  let nextTempUid = 1;

  // Keep raw lines for indentation detection (for_each bodies)
  const rawLines = definition.split("\n");
  // Build a filtered list of { trimmed, rawIndex } for non-empty, non-comment lines
  const lines: { trimmed: string; rawIndex: number }[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    if (trimmed.length > 0 && !trimmed.startsWith("#")) {
      lines.push({ trimmed, rawIndex: i });
    }
  }

  let i = 0;
  while (i < lines.length) {
    const { trimmed: line } = lines[i];

    if (line.startsWith("let ")) {
      // Check if this is an invoke-capture step: let $v = invoke: method($target, ...)
      const invokeCapture = tryParseInvokeCaptureStep(line);
      if (invokeCapture) {
        steps.push(invokeCapture);
        i++;
        continue;
      }
      // Check if this is a fact-capture step: let $f = $a > relUid > $b
      const factCapture = tryParseFactCaptureStep(line);
      if (factCapture) {
        steps.push(factCapture);
        i++;
        continue;
      }
      // Check for block-form GEL query: let $name = query:\n  line1\n  line2
      const gelBlock = tryParseGelQueryBlock(line, lines, i, rawLines);
      if (gelBlock) {
        bindings.push(gelBlock.binding);
        i += gelBlock.linesConsumed;
        continue;
      }
      const binding = parseLetBinding(line, nextTempUid);
      bindings.push(binding);
      if (binding.type === "new" || binding.type === "findOrNew") {
        nextTempUid++;
      }
      i++;
    } else if (line.startsWith("for_each ")) {
      const { step, linesConsumed } = parseForEachBlock(lines, i, rawLines);
      steps.push(step);
      i += linesConsumed;
    } else if (line.startsWith("if:")) {
      const { step, linesConsumed } = parseIfBlock(lines, i, rawLines);
      steps.push(step);
      i += linesConsumed;
    } else if (line.startsWith("deprecate:")) {
      steps.push(parseDeprecateStep(line));
      i++;
    } else if (line.startsWith("delete:")) {
      steps.push(parseDeleteStep(line));
      i++;
    } else if (line.startsWith("guard:")) {
      steps.push(parseGuardStep(line));
      i++;
    } else if (line.startsWith("assert:")) {
      steps.push(parseAssertStep(line));
      i++;
    } else if (line.startsWith("invoke:")) {
      steps.push(parseInvokeStep(line));
      i++;
    } else if (line === "return:") {
      const { step, linesConsumed } = parseReturnBlock(lines, i, rawLines);
      steps.push(step);
      i += linesConsumed;
    } else if (line.startsWith("return ")) {
      steps.push(parseReturnStep(line));
      i++;
    } else {
      steps.push(parseFactStep(line));
      i++;
    }
  }

  if (steps.length === 0) {
    throw new Error("Method DSL must contain at least one step");
  }

  return { bindings, steps };
}

/** How many new things one body may make: a count, one per temporary UID. */
const MOST_NEW_THINGS: number = MAX_TEMP_UID;

/**
 * The temporary UID of the body's `count`th new thing. Past MAX_TEMP_UID one
 * would read as an existing thing (#1263), so the body is refused.
 */
function tempUidFor(count: number, line: string): Uid {
  if (count > MOST_NEW_THINGS) {
    throw new Error(
      `A method body can make at most ${MOST_NEW_THINGS} new things (new or findOrNew bindings): ${line}`,
    );
  }
  return tempUid(count);
}

/**
 * A UID written in a body: digits ("5644") or a `#` number ("#34E-1").
 * It stays the text that was written; nothing is converted.
 */
const UID_LITERAL = String.raw`\d+|#[-0-9E]+`;

/**
 * Parse a let binding line.
 *
 * Forms:
 *   let $ref = $uid.$name       → { type: 'ref', name: '$ref', uidVar: '$uid', nameVar: '$name' }
 *   let $ref = new($nameExpr)   → { type: 'new', name: '$ref', nameExpr: '...', tempUid: N }
 */
function parseLetBinding(line: string, newThings: number): DSLBinding {
  // Strip "let " prefix
  const body = line.slice(4).trim();

  // Split on " = "
  const eqIdx = body.indexOf("=");
  if (eqIdx === -1) {
    throw new Error(`Invalid let binding (missing =): ${line}`);
  }

  const name = body.slice(0, eqIdx).trim();
  const expr = body.slice(eqIdx + 1).trim();

  // Destructured query form: let [$factVar, $entityVar] = query: ...
  const destructuredMatch = name.match(/^\[\s*(\$\w+)\s*,\s*(\$\w+)\s*\]$/);
  if (destructuredMatch) {
    if (!expr.startsWith("query:")) {
      throw new Error(
        `Destructured let binding only supports query expressions: ${line}`,
      );
    }
    // Use a synthetic name for the underlying query binding
    const syntheticName = `__destructured_${destructuredMatch[1]}_${destructuredMatch[2]}`;
    const binding = parseQueryBinding(syntheticName, expr, line);
    binding.destructuredNames = [destructuredMatch[1], destructuredMatch[2]];
    return binding;
  }

  if (!name.startsWith("$")) {
    throw new Error(`Binding name must start with $: ${line}`);
  }

  // findOrNew($nameExpr, relUid, $classifyVar) form
  const findOrNewMatch = expr.match(/^findOrNew\((.+?),\s*(\d+),\s*(\$\w+)\)$/);
  if (findOrNewMatch) {
    return {
      type: "findOrNew",
      name,
      nameExpr: findOrNewMatch[1],
      classifyRelUid: uidLiteral(findOrNewMatch[2], line),
      classifyVar: findOrNewMatch[3],
      tempUid: tempUidFor(newThings, line),
    };
  }

  // first($collectionRef) form — extract first element from query result array
  const firstMatch = expr.match(/^first\((\$\w+)\)$/);
  if (firstMatch) {
    return {
      type: "firstElement",
      name,
      sourceRef: firstMatch[1],
    };
  }

  // last($collectionRef) form — extract last element from query result array (#759)
  const lastMatch = expr.match(/^last\((\$\w+)\)$/);
  if (lastMatch) {
    return {
      type: "lastElement",
      name,
      sourceRef: lastMatch[1],
    };
  }

  // str(...) form — computed string binding, no entity allocated (#699)
  const strMatch = expr.match(/^str\((.+)\)$/);
  if (strMatch) {
    return {
      type: "str",
      name,
      nameExpr: strMatch[1],
    };
  }

  // new(...) form
  const newMatch = expr.match(/^new\((.+)\)$/);
  if (newMatch) {
    return {
      type: "new",
      name,
      nameExpr: newMatch[1],
      tempUid: tempUidFor(newThings, line),
    };
  }

  // fn($a, $b?, 6) form — a BINDING_FUNCTIONS entry (#1269): dateOf,
  // firstWords, definitionOr, unusedValueOf (#1315). `$b?` passes undefined
  // when absent (#1262).
  // new/str/first/last/findOrNew are matched above and keep their meaning.
  const fnMatch = expr.match(/^([a-zA-Z]\w*)\((.*)\)$/);
  if (fnMatch && !RESERVED_BINDING_FORMS.has(fnMatch[1])) {
    const [, fn, argText] = fnMatch;
    if (!(fn in BINDING_FUNCTIONS)) {
      throw new Error(
        `Unknown binding function ${fn}() (known: ${Object.keys(BINDING_FUNCTIONS).join(", ")}): ${line}`,
      );
    }
    const written = argText.trim() === "" ? [] : splitArgs(argText, line);
    const args = written.map((arg, k): string | { text: string } => {
      // A text value, "…" (#1270), decoded here so it is never read as a ref.
      if (arg.startsWith('"')) {
        return { text: readStringLiteral(arg, `${k + 1} of ${fn}()`, line) };
      }
      if (!/^\$\w+\??$/.test(arg) && !/^-?\d+$/.test(arg)) {
        throw new Error(
          `Binding function argument must be a $ref, an optional $ref?, a number or "text": "${arg}" in ${line}`,
        );
      }
      return arg;
    });
    return { type: "fn", name, fn, args };
  }

  // query: $lh > relUid > * form
  if (expr.startsWith("query:")) {
    return parseQueryBinding(name, expr, line);
  }

  // $uid.$name form (optional trailing ?)
  const refMatch = expr.match(/^(\$\w+)\.(\$\w+(?:-\$\w+)*)(\?)?$/);
  if (refMatch) {
    return {
      type: "ref",
      name,
      uidVar: refMatch[1],
      nameVar: refMatch[2],
      ...(refMatch[3] ? { optional: true } : {}),
    };
  }

  // Bare UID literal — auto-resolve name at runtime
  const literalMatch = expr.match(new RegExp(`^(${UID_LITERAL})$`));
  if (literalMatch) {
    return {
      type: "ref",
      name,
      uidVar: uidLiteral(literalMatch[1], line), // the UID as written (not a $var)
      nameVar: "__auto_resolve__", // sentinel: interpreter will resolve via getNames()
    };
  }

  throw new Error(`Invalid let expression: ${line}`);
}

/**
 * Parse the relation slot of a fact step, fact-capture step, or query binding.
 *
 * Returns the relation's UID as written, or a `$paramName` string (the sigil
 * is retained so the AST is self-explanatory at debug time; the interpreter
 * strips it on resolution). See DSLv2b (#688).
 */
function parseRelSlot(relStr: string, line: string): Uid | string {
  if (relStr.startsWith("$")) {
    if (!/^\$\w+$/.test(relStr)) {
      throw new Error(
        `Invalid parameter reference in relation slot: ${relStr} in ${line}`,
      );
    }
    return relStr;
  }
  // A relation is a kind, so its UID is digits (a `#` UID is a number).
  if (!isDigitUid(relStr)) {
    throw new Error(
      `Relation must be a numeric UID or $paramName reference: ${relStr} in ${line}`,
    );
  }
  return relStr;
}

/** A UID literal of a body, checked: "007" or "#1E+6" isn't a UID. */
function uidLiteral(text: string, line: string): Uid {
  if (!isUid(text)) {
    throw new Error(
      `"${text}" isn't a UID (digits like 5644, or # and a number like #34E-1): ${line}`,
    );
  }
  return text;
}

/**
 * Detect and parse a block-form GEL query binding.
 *
 * Block form: `let $name = query:` followed by indented GEL lines.
 * Returns null if this is NOT a block-form query (e.g. single-line query).
 */
function tryParseGelQueryBlock(
  line: string,
  lines: { trimmed: string; rawIndex: number }[],
  startIdx: number,
  rawLines: string[],
): { binding: DSLGelQueryBinding; linesConsumed: number } | null {
  const body = line.slice(4).trim(); // strip "let "
  const eqIdx = body.indexOf("=");
  if (eqIdx === -1) return null;

  const name = body.slice(0, eqIdx).trim();
  const expr = body.slice(eqIdx + 1).trim();

  if (expr !== "query:") return null;

  // Handle destructured form: let [$f, $e] = query:
  const destructuredMatch = name.match(/^\[\s*(\$\w+)\s*,\s*(\$\w+)\s*\]$/);
  let bindingName: string;
  let destructuredNames: [string, string] | undefined;

  if (destructuredMatch) {
    bindingName = `__destructured_${destructuredMatch[1]}_${destructuredMatch[2]}`;
    destructuredNames = [destructuredMatch[1], destructuredMatch[2]];
  } else if (name.startsWith("$")) {
    bindingName = name;
  } else {
    throw new Error(`Binding name must start with $: ${line}`);
  }

  // Collect indented body lines (same pattern as parseForEachBlock)
  const bodyLines: string[] = [];
  let consumed = 1; // header line

  for (let j = startIdx + 1; j < lines.length; j++) {
    const rawLine = rawLines[lines[j].rawIndex];
    if (rawLine.length > 0 && rawLine[0] !== " " && rawLine[0] !== "\t") {
      break;
    }
    bodyLines.push(lines[j].trimmed);
    consumed++;
  }

  if (bodyLines.length === 0) {
    throw new Error(`query: block must contain at least one GEL line: ${line}`);
  }

  return {
    binding: {
      type: "gelQuery",
      name: bindingName,
      lines: bodyLines,
      ...(destructuredNames ? { destructuredNames } : {}),
    },
    linesConsumed: consumed,
  };
}

/**
 * Parse a query binding expression.
 *
 * Form: query: $lh > relUid > *   (or query: * > relUid > $rh, or query: $lh > relUid > $rh)
 * At least one side must be a $reference; both sides may be fixed refs.
 */
function parseQueryBinding(
  name: string,
  expr: string,
  line: string,
): DSLQueryBinding {
  let body = expr.slice("query:".length).trim();

  // Optional trailing string filter: [lhName=$param] (#892). Mirrors the
  // write-side STRING_METADATA_KEYS lhName override (#872) on the read side —
  // filters matched facts by lh_object_name so name-identified facts (the
  // self-referential 1981/1986 phrase shape) can be duplicate-guarded.
  let lhNameFilter: string | undefined;
  const filterMatch = body.match(/\s*\[\s*lhName\s*=\s*(\$\w+)\s*\]\s*$/);
  if (filterMatch) {
    lhNameFilter = filterMatch[1];
    body = body.slice(0, filterMatch.index).trim();
  }

  const parts = body.split(">").map((s) => s.trim());
  if (parts.length !== 3) {
    throw new Error(
      `Query pattern must have exactly 3 parts (LH > REL > RH): ${line}`,
    );
  }

  const [lh, rawRelStr, rh] = parts;

  // Exact-match modifier `=UID` / `=$param` (#891/#899): queries only — it
  // suppresses GEL descendant-cone expansion on the relation slot, the guard
  // that makes a deprecate-feeding query safe (GEL_SPEC §5.2b). Fact steps
  // never take `=` (writes are always to the exact relation).
  const relExact = rawRelStr.startsWith("=");
  const relStr = relExact ? rawRelStr.slice(1).trim() : rawRelStr;

  const relUid = parseRelSlot(relStr, line);

  const lhIsWild = lh === "*";
  const rhIsWild = rh === "*";

  if (lhIsWild && rhIsWild) {
    throw new Error(
      `Query pattern cannot have wildcards on both sides: ${line}`,
    );
  }

  // Validate each non-wildcard side is a $ref
  if (!lhIsWild && !lh.startsWith("$")) {
    throw new Error(
      `Query pattern non-wildcard side must be a $reference: ${line}`,
    );
  }

  if (!rhIsWild && !rh.startsWith("$")) {
    throw new Error(
      `Query pattern non-wildcard side must be a $reference: ${line}`,
    );
  }

  return {
    type: "query",
    name,
    pattern: { lh, relUid, rh, ...(relExact ? { relExact } : {}) },
    ...(lhNameFilter ? { lhNameFilter } : {}),
  };
}

/**
 * Parse a for_each block: header line + indented body.
 *
 * Form:
 *   for_each $v1, $v2 in $c1, $c2:
 *     deprecate: $v1
 *     $v2 > 1225 > $kindRef
 *
 * Returns the parsed step and how many lines were consumed.
 */
function parseForEachBlock(
  lines: { trimmed: string; rawIndex: number }[],
  startIdx: number,
  rawLines: string[],
): { step: DSLForEachStep; linesConsumed: number } {
  const headerLine = lines[startIdx].trimmed;

  // Parse header: for_each $v1, $v2 in $c1, $c2:
  const headerMatch = headerLine.match(/^for_each\s+(.+?)\s+in\s+(.+):$/);
  if (!headerMatch) {
    throw new Error(
      `Invalid for_each syntax (expected "for_each $v1, $v2 in $c1, $c2:"): ${headerLine}`,
    );
  }

  const loopVars = headerMatch[1].split(",").map((s) => s.trim());
  const collections = headerMatch[2].split(",").map((s) => s.trim());

  // Validate all loop vars start with $
  for (const v of loopVars) {
    if (!v.startsWith("$")) {
      throw new Error(
        `for_each loop variable must start with $: ${v} in ${headerLine}`,
      );
    }
  }

  // Validate all collection refs start with $
  for (const c of collections) {
    if (!c.startsWith("$")) {
      throw new Error(
        `for_each collection reference must start with $: ${c} in ${headerLine}`,
      );
    }
  }

  // Validate counts match
  if (loopVars.length !== collections.length) {
    throw new Error(
      `for_each loop variable count (${loopVars.length}) must match collection count (${collections.length}): ${headerLine}`,
    );
  }

  // Collect indented body lines
  // Body lines are identified by having indentation in the raw source
  // relative to subsequent lines in our filtered list
  const bodySteps: DSLExecutableStep[] = [];
  let consumed = 1; // header line

  for (let j = startIdx + 1; j < lines.length; j++) {
    const rawLine = rawLines[lines[j].rawIndex];
    // Body lines must be indented (start with whitespace)
    if (rawLine.length > 0 && rawLine[0] !== " " && rawLine[0] !== "\t") {
      break; // no longer indented — end of body
    }
    // Also check: if the trimmed line is non-empty (filtered lines are always non-empty)
    const bodyLine = lines[j].trimmed;

    // Reject nested for_each
    if (bodyLine.startsWith("for_each ")) {
      throw new Error(`Nested for_each is not supported: ${bodyLine}`);
    }

    // Parse as an executable step
    if (bodyLine.startsWith("assert:")) {
      // Not wired into nested execution — without this check the line would
      // silently misparse as a fact step (#892).
      throw new Error(
        `assert: is only supported at the top level (not inside for_each): ${bodyLine}`,
      );
    }
    if (bodyLine.startsWith("deprecate:")) {
      bodySteps.push(parseDeprecateStep(bodyLine));
    } else if (bodyLine.startsWith("delete:")) {
      bodySteps.push(parseDeleteStep(bodyLine));
    } else if (bodyLine.startsWith("guard:")) {
      bodySteps.push(parseGuardStep(bodyLine));
    } else if (bodyLine.startsWith("invoke:")) {
      bodySteps.push(parseInvokeStep(bodyLine));
    } else if (bodyLine.startsWith("let ")) {
      // Only invoke-capture is supported in for_each bodies; fact-capture
      // refs cannot be used because iterations re-enter the body fresh.
      const invokeCapture = tryParseInvokeCaptureStep(bodyLine);
      if (!invokeCapture) {
        throw new Error(
          `Only "let $var = invoke: ..." let-forms are supported inside for_each bodies: ${bodyLine}`,
        );
      }
      bodySteps.push(invokeCapture);
    } else {
      bodySteps.push(parseFactStep(bodyLine));
    }
    consumed++;
  }

  if (bodySteps.length === 0) {
    throw new Error(
      `for_each body must contain at least one step: ${headerLine}`,
    );
  }

  return {
    step: {
      type: "for_each",
      loopVars,
      collections,
      body: bodySteps,
    },
    linesConsumed: consumed,
  };
}

/**
 * Parse an if block: header line + indented body.
 *
 * Form:
 *   if: $ref exists
 *     invoke: helperMethod($target, ...)
 *     $lh > relUid > $rh
 *
 * Unlike `guard:` (terminal), `if:` only skips its body on fail — execution
 * continues with the next top-level step. Body grammar matches for_each body.
 *
 * Returns the parsed step and how many lines were consumed.
 */
function parseIfBlock(
  lines: { trimmed: string; rawIndex: number }[],
  startIdx: number,
  rawLines: string[],
): { step: DSLIfStep; linesConsumed: number } {
  const headerLine = lines[startIdx].trimmed;

  // Header must match: if: $ref exists
  const body = headerLine.slice("if:".length).trim();
  if (!body) {
    throw new Error(`If step requires a condition: ${headerLine}`);
  }

  const existsMatch = body.match(/^(\$\w+)\s+(exists|not_exists)$/);
  if (!existsMatch) {
    if (body === "exists" || body === "not_exists") {
      throw new Error(
        `If condition missing $reference before keyword: ${headerLine}`,
      );
    }
    if (body.startsWith("$") && !body.includes(" ")) {
      throw new Error(
        `If condition missing 'exists' or 'not_exists' keyword: ${headerLine}`,
      );
    }
    if (!body.startsWith("$")) {
      throw new Error(`If reference must start with $: ${headerLine}`);
    }
    throw new Error(`Invalid if condition: ${headerLine}`);
  }

  const condition = {
    kind: existsMatch[2] as "exists" | "not_exists",
    ref: existsMatch[1],
  };

  // Collect indented body lines (same approach as parseForEachBlock)
  const bodySteps: DSLExecutableStep[] = [];
  let consumed = 1; // header line

  for (let j = startIdx + 1; j < lines.length; j++) {
    const rawLine = rawLines[lines[j].rawIndex];
    if (rawLine.length > 0 && rawLine[0] !== " " && rawLine[0] !== "\t") {
      break; // dedent — body ends
    }
    const bodyLine = lines[j].trimmed;

    // Reject nested if and for_each for v1 — keep semantics simple
    if (bodyLine.startsWith("if:")) {
      throw new Error(`Nested if is not supported: ${bodyLine}`);
    }
    if (bodyLine.startsWith("for_each ")) {
      throw new Error(`for_each inside if body is not supported: ${bodyLine}`);
    }
    if (bodyLine.startsWith("assert:")) {
      // Not wired into nested execution — without this check the line would
      // silently misparse as a fact step (#892).
      throw new Error(
        `assert: is only supported at the top level (not inside if): ${bodyLine}`,
      );
    }

    if (bodyLine.startsWith("deprecate:")) {
      bodySteps.push(parseDeprecateStep(bodyLine));
    } else if (bodyLine.startsWith("delete:")) {
      bodySteps.push(parseDeleteStep(bodyLine));
    } else if (bodyLine.startsWith("guard:")) {
      // guard: inside if body preserves terminal semantics — a failing guard
      // will abort the whole method, not just the if body.
      bodySteps.push(parseGuardStep(bodyLine));
    } else if (bodyLine.startsWith("invoke:")) {
      bodySteps.push(parseInvokeStep(bodyLine));
    } else if (bodyLine.startsWith("let ")) {
      const invokeCapture = tryParseInvokeCaptureStep(bodyLine);
      if (invokeCapture) {
        bodySteps.push(invokeCapture);
      } else {
        const factCapture = tryParseFactCaptureStep(bodyLine);
        if (factCapture) {
          bodySteps.push(factCapture);
        } else {
          throw new Error(
            `Only "let $var = invoke: ..." or "let $var = fact-capture" let-forms are supported inside if bodies: ${bodyLine}`,
          );
        }
      }
    } else if (bodyLine === "return:") {
      const { step: returnStep, linesConsumed: returnConsumed } =
        parseReturnBlock(lines, j, rawLines);
      bodySteps.push(returnStep);
      consumed += returnConsumed - 1;
      j += returnConsumed - 1;
    } else if (bodyLine.startsWith("return ")) {
      bodySteps.push(parseReturnStep(bodyLine));
    } else {
      bodySteps.push(parseFactStep(bodyLine));
    }
    consumed++;
  }

  if (bodySteps.length === 0) {
    throw new Error(`If body must contain at least one step: ${headerLine}`);
  }

  return {
    step: { type: "if", condition, body: bodySteps },
    linesConsumed: consumed,
  };
}

/**
 * Parse a deprecate step line.
 *
 * Form: deprecate: $ref
 */
function parseDeprecateStep(line: string): DSLDeprecateStep {
  // Strip "deprecate:" prefix
  const ref = line.slice("deprecate:".length).trim();

  if (!ref) {
    throw new Error(`Deprecate step requires a $reference: ${line}`);
  }

  if (!ref.startsWith("$")) {
    throw new Error(`Deprecate reference must start with $: ${line}`);
  }

  return { type: "deprecate", factRef: ref };
}

/**
 * Parse a delete step line.
 *
 * Form: delete: $ref
 */
function parseDeleteStep(line: string): DSLDeleteStep {
  // Strip "delete:" prefix
  const ref = line.slice("delete:".length).trim();

  if (!ref) {
    throw new Error(`Delete step requires a $reference: ${line}`);
  }

  if (!ref.startsWith("$")) {
    throw new Error(`Delete reference must start with $: ${line}`);
  }

  return { type: "delete", entityRef: ref };
}

/**
 * Parse a guard step line.
 *
 * Form: guard: $ref exists
 */
function parseGuardStep(line: string): DSLGuardStep {
  const body = line.slice("guard:".length).trim();

  if (!body) {
    throw new Error(`Guard step requires a condition: ${line}`);
  }

  const existsMatch = body.match(/^(\$\w+)\s+exists$/);
  if (existsMatch) {
    return {
      type: "guard",
      condition: { kind: "exists", ref: existsMatch[1] },
    };
  }

  const notExistsMatch = body.match(/^(\$\w+)\s+not_exists$/);
  if (notExistsMatch) {
    return {
      type: "guard",
      condition: { kind: "not_exists", ref: notExistsMatch[1] },
    };
  }

  const numericMatch = body.match(/^(\$\w+)\s+numeric$/);
  if (numericMatch) {
    return {
      type: "guard",
      condition: { kind: "numeric", ref: numericMatch[1] },
    };
  }

  const notNumericMatch = body.match(/^(\$\w+)\s+not_numeric$/);
  if (notNumericMatch) {
    return {
      type: "guard",
      condition: { kind: "not_numeric", ref: notNumericMatch[1] },
    };
  }

  // Two-value ordering guard: `guard: $a gte $b` (#1015 — raw-param comparison)
  const gteMatch = body.match(/^(\$\w+)\s+gte\s+(\$\w+)$/);
  if (gteMatch) {
    return {
      type: "guard",
      condition: { kind: "gte", ref: gteMatch[1], compareRef: gteMatch[2] },
    };
  }

  // Check for common errors to give better messages
  if (
    body === "exists" ||
    body === "not_exists" ||
    body === "numeric" ||
    body === "not_numeric" ||
    body === "gte"
  ) {
    throw new Error(
      `Guard condition missing $reference before keyword: ${line}`,
    );
  }

  if (body.startsWith("$") && !body.includes(" ")) {
    throw new Error(
      `Guard condition missing 'exists', 'not_exists', 'numeric', 'not_numeric' or 'gte' keyword: ${line}`,
    );
  }

  if (!body.startsWith("$")) {
    throw new Error(`Guard reference must start with $: ${line}`);
  }

  throw new Error(`Invalid guard condition: ${line}`);
}

/**
 * Parse an assert step line.
 *
 * Form: assert: validatorName($ref1, $ref2, ...)
 * e.g.  assert: reclassificationValid($self, $newKind)
 */
function parseAssertStep(line: string): DSLAssertStep {
  const body = line.slice("assert:".length).trim();
  const match = body.match(/^(\w+)\s*\(([^)]*)\)$/);
  if (!match) {
    throw new Error(
      `Invalid assert step (expected \`assert: validator($ref, ...)\`): ${line}`,
    );
  }
  const validator = match[1];
  const args = match[2]
    .split(",")
    .map((a) => a.trim())
    .filter((a) => a.length > 0);
  if (args.length === 0) {
    throw new Error(`Assert step requires at least one $ref arg: ${line}`);
  }
  for (const arg of args) {
    if (!arg.startsWith("$")) {
      throw new Error(`Assert arg must be a $ref: "${arg}" in ${line}`);
    }
  }
  return { type: "assert", validator, args };
}

/**
 * Parse a fact step line.
 *
 * Form: $lh > relUid > $rh [key=$ref, key2=$ref2]
 */
function parseFactStep(line: string): DSLFactStep {
  // Split off bracket metadata if present
  let factPart = line;
  const metadata: Record<string, string> = {};

  const bracketMatch = line.match(/^(.+?)\s*\[(.+)\]\s*$/);
  if (bracketMatch) {
    factPart = bracketMatch[1].trim();
    const metaStr = bracketMatch[2];

    // Parse comma-separated key=$ref pairs
    for (const pair of metaStr.split(",")) {
      const [key, value] = pair.split("=").map((s) => s.trim());
      if (!key || !value) {
        throw new Error(`Invalid bracket metadata: ${pair} in ${line}`);
      }
      metadata[key] = value;
    }
  }

  // Split on " > "
  const parts = factPart.split(">").map((s) => s.trim());
  if (parts.length !== 3) {
    throw new Error(
      `Fact step must have exactly 3 parts (LH > REL > RH): ${line}`,
    );
  }

  const [lhRef, relStr, rhRef] = parts;

  const relUid = parseRelSlot(relStr, line);

  if (!lhRef.startsWith("$") || !rhRef.startsWith("$")) {
    throw new Error(`LH and RH must be $references: ${line}`);
  }

  return { type: "fact", lhRef, relUid, rhRef, metadata };
}

/**
 * Try to parse a let line as a fact-capture step.
 *
 * Form: let $f = $lh > relUid > $rh
 * Form: let $f = $lh > relUid > $rh [key=$ref]
 *
 * Returns null if the line is not a fact-capture step (falls through to binding parsing).
 */
function tryParseFactCaptureStep(line: string): DSLFactCaptureStep | null {
  // Strip "let " prefix
  const body = line.slice(4).trim();

  const eqIdx = body.indexOf("=");
  if (eqIdx === -1) return null;

  const varName = body.slice(0, eqIdx).trim();
  const expr = body.slice(eqIdx + 1).trim();

  // Must start with $ and contain ' > ' (fact triple pattern)
  if (!varName.startsWith("$")) return null;
  if (!expr.includes(">")) return null;

  // Exclude known non-fact patterns: new(), findOrNew(), first(), last(),
  // str(), binding functions (#1269), query:, $uid.$name
  if (/^[a-zA-Z]\w*\(/.test(expr) || expr.startsWith("query:")) return null;
  if (expr.match(/^\$\w+\.\$\w+/)) return null;
  if (expr.match(/^\d+$/)) return null;
  // Destructured query: [$a, $b] = ...
  if (varName.startsWith("[")) return null;

  // Split off bracket metadata if present
  let factPart = expr;
  const metadata: Record<string, string> = {};

  const bracketMatch = expr.match(/^(.+?)\s*\[(.+)\]\s*$/);
  if (bracketMatch) {
    factPart = bracketMatch[1].trim();
    const metaStr = bracketMatch[2];
    for (const pair of metaStr.split(",")) {
      const [key, value] = pair.split("=").map((s) => s.trim());
      if (!key || !value) {
        throw new Error(`Invalid bracket metadata: ${pair} in ${line}`);
      }
      metadata[key] = value;
    }
  }

  // Parse as triple: $lh > relUid > $rh
  const parts = factPart.split(">").map((s) => s.trim());
  if (parts.length !== 3) return null;

  const [lhRef, relStr, rhRef] = parts;

  // Accept numeric literal OR $paramName reference. Return null on anything
  // else so the line falls through to binding parsing.
  let relUid: Uid;
  if (relStr.startsWith("$")) {
    if (!/^\$\w+$/.test(relStr)) return null;
    relUid = relStr;
  } else {
    if (!isDigitUid(relStr)) return null;
    relUid = relStr;
  }

  if (!lhRef.startsWith("$") || !rhRef.startsWith("$")) return null;

  return {
    type: "factCapture",
    varName,
    lhRef,
    relUid,
    rhRef,
    metadata,
  };
}

/**
 * Parse a sugar-form return step line. Auto-keys from variable name (strips $).
 *
 * Form: return $ref          → entries: [{ key: 'ref', ref: '$ref' }]
 * Form: return $ref1, $ref2  → entries: [{ key: 'ref1', ref: '$ref1' }, { key: 'ref2', ref: '$ref2' }]
 */
function parseReturnStep(line: string): DSLReturnStep {
  const body = line.slice("return ".length).trim();

  if (!body) {
    throw new Error(`Return step requires at least one $reference: ${line}`);
  }

  const refs = body.split(",").map((s) => s.trim());
  const entries: Array<{ key: string; ref: string }> = [];

  for (const ref of refs) {
    if (!ref.startsWith("$")) {
      throw new Error(`Return reference must start with $: ${ref} in ${line}`);
    }
    entries.push({ key: ref.slice(1), ref });
  }

  return { type: "return", entries };
}

/**
 * Parse a block-form return step with explicit keys.
 *
 * Form:
 *   return:
 *     toState: $newState
 *     viaOccurrence: $occ
 *
 * Follows the same indentation-collection pattern as parseIfBlock.
 */
function parseReturnBlock(
  lines: Array<{ trimmed: string; rawIndex: number }>,
  headerIdx: number,
  rawLines: string[],
): { step: DSLReturnStep; linesConsumed: number } {
  const headerRawIdx = lines[headerIdx].rawIndex;
  const headerIndent = rawLines[headerRawIdx].search(/\S/);

  const entries: Array<{ key: string; ref: string }> = [];
  let consumed = 1; // header line

  for (let j = headerIdx + 1; j < lines.length; j++) {
    const rawIdx = lines[j].rawIndex;
    const rawLine = rawLines[rawIdx];
    const lineIndent = rawLine.search(/\S/);

    if (lineIndent <= headerIndent) {
      break;
    }

    const bodyLine = lines[j].trimmed;
    const colonIdx = bodyLine.indexOf(":");
    if (colonIdx === -1) {
      throw new Error(`Return block entry must be "key: $ref": ${bodyLine}`);
    }

    const key = bodyLine.slice(0, colonIdx).trim();
    const ref = bodyLine.slice(colonIdx + 1).trim();

    if (!key) {
      throw new Error(`Return block entry has empty key: ${bodyLine}`);
    }
    if (!ref.startsWith("$")) {
      throw new Error(
        `Return block value must start with $: ${ref} in ${bodyLine}`,
      );
    }

    entries.push({ key, ref });
    consumed++;
  }

  if (entries.length === 0) {
    throw new Error("Return block must contain at least one key: $ref entry");
  }

  return { step: { type: "return", entries }, linesConsumed: consumed };
}

/**
 * Parse a top-level invoke step line (no capture).
 *
 * Form: invoke: methodName($targetRef, k1=$ref1, k2=$ref2)
 * Form: invoke: methodName($targetRef)
 */
function parseInvokeStep(line: string): DSLCallStep {
  // Strip "invoke:" prefix
  const body = line.slice("invoke:".length).trim();
  return parseInvokeBody(body, line, undefined);
}

/**
 * Try to parse a let line as an invoke-capture step.
 *
 * Form: let $var = invoke: methodName($targetRef, k=$ref)
 *
 * Returns null if the line is not an invoke-capture step (falls through).
 */
function tryParseInvokeCaptureStep(line: string): DSLCallStep | null {
  // Strip "let " prefix
  const body = line.slice(4).trim();

  // Destructured invoke: let { k1: $v1, k2: $v2 } = invoke: method(...)
  if (body.startsWith("{")) {
    return tryParseDestructuredInvokeCapture(body, line);
  }

  const eqIdx = body.indexOf("=");
  if (eqIdx === -1) return null;

  const varName = body.slice(0, eqIdx).trim();
  const expr = body.slice(eqIdx + 1).trim();

  if (!varName.startsWith("$")) return null;
  if (!expr.startsWith("invoke:")) return null;
  // Destructured let: [$a, $b] = ...
  if (varName.startsWith("[")) return null;

  const invokeBody = expr.slice("invoke:".length).trim();
  return parseInvokeBody(invokeBody, line, varName);
}

function tryParseDestructuredInvokeCapture(
  body: string,
  line: string,
): DSLCallStep | null {
  const closeBrace = body.indexOf("}");
  if (closeBrace === -1) return null;

  const afterBrace = body.slice(closeBrace + 1).trim();
  // Expect "= invoke: ..."
  if (!afterBrace.startsWith("=")) return null;
  const expr = afterBrace.slice(1).trim();
  if (!expr.startsWith("invoke:")) return null;

  // Parse { key: $var, key: $var }
  const inner = body.slice(1, closeBrace).trim();
  const captures: Array<{ key: string; varName: string }> = [];
  for (const pair of inner.split(",")) {
    const trimmed = pair.trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^(\w+)\s*:\s*(\$\w+)$/);
    if (!m) {
      throw new Error(
        `Invalid destructured capture "${trimmed}" (expected "key: $var"): ${line}`,
      );
    }
    captures.push({ key: m[1], varName: m[2] });
  }
  if (captures.length === 0) {
    throw new Error(`Empty destructured capture: ${line}`);
  }

  const invokeBody = expr.slice("invoke:".length).trim();
  const step = parseInvokeBody(invokeBody, line, undefined);
  step.destructuredCaptures = captures;
  return step;
}

/**
 * Parse the body of an invoke step (after "invoke:" is stripped).
 *
 * Body form: methodName($targetRef, k1=$ref1, k2=$ref2)
 * Body form: methodName($targetRef)
 */
function parseInvokeBody(
  body: string,
  line: string,
  varName: string | undefined,
): DSLCallStep {
  // Regex: methodName ( $targetRef [, argList] )
  const match = body.match(/^(\w+)\s*\(\s*(\$\w+)\s*(?:,\s*(.*))?\s*\)$/);
  if (!match) {
    throw new Error(
      `Invalid invoke step (expected "invoke: methodName($target, k=$v)"): ${line}`,
    );
  }

  const methodName = match[1];
  const targetRef = match[2];
  const argsStr = match[3];

  const { args, literalArgs, optionalArgs } = parseInvokeArgs(argsStr, line);

  return {
    type: "call",
    ...(varName ? { varName } : {}),
    targetRef,
    methodName,
    args,
    ...(literalArgs ? { literalArgs } : {}),
    ...(optionalArgs ? { optionalArgs } : {}),
  };
}

/**
 * Parse the trailing arg list from an invoke step body.
 *
 * Form: k1=$ref1, k2=$ref2
 * Form: undefined or empty string → {}
 */
function parseInvokeArgs(
  argsStr: string | undefined,
  line: string,
): {
  args: Record<string, string>;
  literalArgs?: Record<string, string>;
  optionalArgs?: string[];
} {
  const args: Record<string, string> = {};
  const literalArgs: Record<string, string> = {};
  const optionalArgs: string[] = [];
  if (!argsStr || argsStr.trim() === "") {
    return { args };
  }

  for (const trimmed of splitArgs(argsStr, line)) {
    if (!trimmed) continue;
    // A text value, `key="…"` (#1270): kept apart from refs, so text that
    // looks like `$x` is never read as one.
    const literalMatch = trimmed.match(/^(\w+)\s*=\s*(".*)$/s);
    // Else a $ref, an optional $ref?, or a bare UID literal (e.g. from an
    // @{N} seed token resolved to a permanent UID — #790/#821; or a number,
    // `value=#34E-1`).
    const pairMatch = literalMatch
      ? null
      : trimmed.match(
          new RegExp(String.raw`^(\w+)\s*=\s*(\$\w+|${UID_LITERAL})(\?)?$`),
        );
    const key = literalMatch?.[1] ?? pairMatch?.[1];
    if (!key) {
      throw new Error(
        `Invalid invoke arg "${trimmed}" (expected "key=$ref", "key=$ref?", "key=<uid>" or 'key="text"'): ${line}`,
      );
    }
    if (key in args || key in literalArgs) {
      throw new Error(`Invoke arg "${key}" is given twice: ${line}`);
    }
    if (literalMatch) {
      literalArgs[key] = readStringLiteral(literalMatch[2], key, line);
      continue;
    }
    args[key] = pairMatch[2].startsWith("$")
      ? pairMatch[2]
      : uidLiteral(pairMatch[2], line);
    if (pairMatch[3]) {
      optionalArgs.push(key);
    }
  }

  return {
    args,
    ...(Object.keys(literalArgs).length > 0 ? { literalArgs } : {}),
    ...(optionalArgs.length > 0 ? { optionalArgs } : {}),
  };
}

/**
 * Split an argument list on the commas outside double-quoted text (#1270),
 * so a text value may hold commas and parentheses. Parts come back trimmed.
 */
function splitArgs(text: string, line: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let inText = false;
  for (let k = 0; k < text.length; k++) {
    const c = text[k];
    if (inText) {
      if (c === "\\") k++;
      else if (c === '"') inText = false;
    } else if (c === '"') {
      inText = true;
    } else if (c === ",") {
      parts.push(text.slice(start, k).trim());
      start = k + 1;
    }
  }
  const last = text.slice(start).trim();
  if (inText) {
    throw new Error(`Unclosed text value in argument ${last}: ${line}`);
  }
  parts.push(last);
  return parts;
}

/**
 * Decode a double-quoted text value (#1270) exactly as a JSON string: the
 * escapes are JSON's (\" \\ \n \t \uXXXX …), so a generator can write it with
 * its JSON encoder. Anything JSON refuses is refused, naming the argument.
 */
function readStringLiteral(token: string, what: string, line: string): string {
  if (/"\s*\?$/.test(token)) {
    throw new Error(
      `A text value can't be optional ("…"?): argument ${what} in ${line}`,
    );
  }
  try {
    return JSON.parse(token) as string;
  } catch {
    throw new Error(
      `Invalid text value for ${what}: ${token} (write it as a JSON string, e.g. "Neo said \\"hi\\""): ${line}`,
    );
  }
}
