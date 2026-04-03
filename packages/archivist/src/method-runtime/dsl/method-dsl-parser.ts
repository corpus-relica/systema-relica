import {
  DSLBinding,
  DSLDeleteStep,
  DSLDeprecateStep,
  DSLExecutableStep,
  DSLFactStep,
  DSLGuardStep,
  DSLQueryBinding,
  ParsedMethodDSL,
} from '../method-runtime.types';

/**
 * Parse a method DSL definition into structured bindings and steps.
 *
 * DSL syntax:
 *   let $ref = $uid.$name                          — reference binding (param/context pair)
 *   let $ref = $uid.$name?                         — optional reference (skipped if param absent)
 *   let $ref = new($nameExpr)                      — new entity binding (allocates temp UID)
 *   let $ref = findOrNew($nameExpr, relUid, $var)  — find existing or create new entity
 *   let $ref = query: $lh > relUid > *             — query binding (graph pattern match)
 *   $lh > relUid > $rh                             — fact step (GEL-style triple)
 *   $lh > relUid > $rh [k=$ref]                    — fact step with bracket metadata
 *   deprecate: $ref                                — deprecate (delete) a fact by UID
 *   delete: $ref                                   — delete an entity and all its facts by UID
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
  let nextTempUid = 1;

  const lines = definition
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  for (const line of lines) {
    if (line.startsWith('let ')) {
      bindings.push(parseLetBinding(line, nextTempUid));
      if (line.includes('new(') || line.includes('findOrNew(')) {
        nextTempUid++;
      }
    } else if (line.startsWith('deprecate:')) {
      steps.push(parseDeprecateStep(line));
    } else if (line.startsWith('delete:')) {
      steps.push(parseDeleteStep(line));
    } else if (line.startsWith('guard:')) {
      steps.push(parseGuardStep(line));
    } else {
      steps.push(parseFactStep(line));
    }
  }

  if (steps.length === 0) {
    throw new Error('Method DSL must contain at least one step');
  }

  return { bindings, steps };
}

/**
 * Parse a let binding line.
 *
 * Forms:
 *   let $ref = $uid.$name       → { type: 'ref', name: '$ref', uidVar: '$uid', nameVar: '$name' }
 *   let $ref = new($nameExpr)   → { type: 'new', name: '$ref', nameExpr: '...', tempUid: N }
 */
function parseLetBinding(line: string, tempUid: number): DSLBinding {
  // Strip "let " prefix
  const body = line.slice(4).trim();

  // Split on " = "
  const eqIdx = body.indexOf('=');
  if (eqIdx === -1) {
    throw new Error(`Invalid let binding (missing =): ${line}`);
  }

  const name = body.slice(0, eqIdx).trim();
  const expr = body.slice(eqIdx + 1).trim();

  if (!name.startsWith('$')) {
    throw new Error(`Binding name must start with $: ${line}`);
  }

  // findOrNew($nameExpr, relUid, $classifyVar) form
  const findOrNewMatch = expr.match(/^findOrNew\((.+?),\s*(\d+),\s*(\$\w+)\)$/);
  if (findOrNewMatch) {
    return {
      type: 'findOrNew',
      name,
      nameExpr: findOrNewMatch[1],
      classifyRelUid: parseInt(findOrNewMatch[2], 10),
      classifyVar: findOrNewMatch[3],
      tempUid,
    };
  }

  // new(...) form
  const newMatch = expr.match(/^new\((.+)\)$/);
  if (newMatch) {
    return {
      type: 'new',
      name,
      nameExpr: newMatch[1],
      tempUid,
    };
  }

  // query: $lh > relUid > * form
  if (expr.startsWith('query:')) {
    return parseQueryBinding(name, expr, line);
  }

  // $uid.$name form (optional trailing ?)
  const refMatch = expr.match(/^(\$\w+)\.(\$\w+(?:-\$\w+)*)(\?)?$/);
  if (refMatch) {
    return {
      type: 'ref',
      name,
      uidVar: refMatch[1],
      nameVar: refMatch[2],
      ...(refMatch[3] ? { optional: true } : {}),
    };
  }

  throw new Error(`Invalid let expression: ${line}`);
}

/**
 * Parse a query binding expression.
 *
 * Form: query: $lh > relUid > *   (or query: * > relUid > $rh)
 * Exactly one side must be a wildcard (*).
 */
function parseQueryBinding(name: string, expr: string, line: string): DSLQueryBinding {
  const body = expr.slice('query:'.length).trim();

  const parts = body.split('>').map((s) => s.trim());
  if (parts.length !== 3) {
    throw new Error(
      `Query pattern must have exactly 3 parts (LH > REL > RH): ${line}`,
    );
  }

  const [lh, relStr, rh] = parts;

  const relUid = parseInt(relStr, 10);
  if (isNaN(relUid)) {
    throw new Error(`Query relation must be a numeric UID: ${relStr} in ${line}`);
  }

  const lhIsWild = lh === '*';
  const rhIsWild = rh === '*';

  if (lhIsWild && rhIsWild) {
    throw new Error(`Query pattern cannot have wildcards on both sides: ${line}`);
  }

  if (!lhIsWild && !rhIsWild) {
    throw new Error(
      `Query pattern must have a wildcard (*) on exactly one side: ${line}`,
    );
  }

  // Validate non-wildcard side is a $ref
  const nonWild = lhIsWild ? rh : lh;
  if (!nonWild.startsWith('$')) {
    throw new Error(
      `Query pattern non-wildcard side must be a $reference: ${line}`,
    );
  }

  return {
    type: 'query',
    name,
    pattern: { lh, relUid, rh },
  };
}

/**
 * Parse a deprecate step line.
 *
 * Form: deprecate: $ref
 */
function parseDeprecateStep(line: string): DSLDeprecateStep {
  // Strip "deprecate:" prefix
  const ref = line.slice('deprecate:'.length).trim();

  if (!ref) {
    throw new Error(`Deprecate step requires a $reference: ${line}`);
  }

  if (!ref.startsWith('$')) {
    throw new Error(
      `Deprecate reference must start with $: ${line}`,
    );
  }

  return { type: 'deprecate', factRef: ref };
}

/**
 * Parse a delete step line.
 *
 * Form: delete: $ref
 */
function parseDeleteStep(line: string): DSLDeleteStep {
  // Strip "delete:" prefix
  const ref = line.slice('delete:'.length).trim();

  if (!ref) {
    throw new Error(`Delete step requires a $reference: ${line}`);
  }

  if (!ref.startsWith('$')) {
    throw new Error(
      `Delete reference must start with $: ${line}`,
    );
  }

  return { type: 'delete', entityRef: ref };
}

/**
 * Parse a guard step line.
 *
 * Form: guard: $ref exists
 */
function parseGuardStep(line: string): DSLGuardStep {
  const body = line.slice('guard:'.length).trim();

  if (!body) {
    throw new Error(`Guard step requires a condition: ${line}`);
  }

  // Currently only supports: $ref exists
  const existsMatch = body.match(/^(\$\w+)\s+exists$/);
  if (existsMatch) {
    return {
      type: 'guard',
      condition: { kind: 'exists', ref: existsMatch[1] },
    };
  }

  // Check for common errors to give better messages
  if (body === 'exists') {
    throw new Error(`Guard condition missing $reference before 'exists': ${line}`);
  }

  if (body.startsWith('$') && !body.includes(' ')) {
    throw new Error(`Guard condition missing 'exists' keyword: ${line}`);
  }

  if (!body.startsWith('$')) {
    throw new Error(`Guard reference must start with $: ${line}`);
  }

  throw new Error(`Invalid guard condition: ${line}`);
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
    for (const pair of metaStr.split(',')) {
      const [key, value] = pair.split('=').map((s) => s.trim());
      if (!key || !value) {
        throw new Error(`Invalid bracket metadata: ${pair} in ${line}`);
      }
      metadata[key] = value;
    }
  }

  // Split on " > "
  const parts = factPart.split('>').map((s) => s.trim());
  if (parts.length !== 3) {
    throw new Error(
      `Fact step must have exactly 3 parts (LH > REL > RH): ${line}`,
    );
  }

  const [lhRef, relStr, rhRef] = parts;

  const relUid = parseInt(relStr, 10);
  if (isNaN(relUid)) {
    throw new Error(`Relation must be a numeric UID: ${relStr} in ${line}`);
  }

  if (!lhRef.startsWith('$') || !rhRef.startsWith('$')) {
    throw new Error(
      `LH and RH must be $references: ${line}`,
    );
  }

  return { type: 'fact', lhRef, relUid, rhRef, metadata };
}
