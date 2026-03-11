import {
  GELIRResult,
  GELAtom,
  isFactsIRResult,
  isOrBlocksIRResult,
  isOrStatementsIRResult,
} from './gel-ir';

// Re-export type guards from gel-ir for convenience
export { isFactsIRResult, isOrBlocksIRResult, isOrStatementsIRResult };

/**
 * Flatten a GELIRResult to a simple array of GELAtoms
 * Used for variable resolution after SQL execution
 */
export function flattenToAtoms(result: GELIRResult): GELAtom[] {
  if (isFactsIRResult(result)) {
    return result.content;
  }

  // For OR structures, collect all atoms from all branches
  const atoms: GELAtom[] = [];
  for (const subResult of result.content as GELIRResult[]) {
    atoms.push(...flattenToAtoms(subResult));
  }

  return atoms;
}

/**
 * Recursively extract all GELAtoms from a GELIRResult structure
 * Preserves duplicates that may exist across OR branches
 */
export function extractAllAtoms(result: GELIRResult): GELAtom[] {
  if (isFactsIRResult(result)) {
    return [...result.content];
  }

  const allAtoms: GELAtom[] = [];
  for (const subResult of result.content as GELIRResult[]) {
    allAtoms.push(...extractAllAtoms(subResult));
  }

  return allAtoms;
}

/**
 * Get the depth of the GELIRResult structure
 */
export function getParserResultDepth(result: GELIRResult): number {
  if (isFactsIRResult(result)) {
    return 1;
  }

  let maxDepth = 0;
  for (const subResult of result.content as GELIRResult[]) {
    maxDepth = Math.max(maxDepth, getParserResultDepth(subResult));
  }

  return maxDepth + 1;
}

/**
 * Count the total number of atom nodes in the GELIRResult tree
 */
export function countAtomNodes(result: GELIRResult): number {
  if (isFactsIRResult(result)) {
    return result.content.length;
  }

  let total = 0;
  for (const subResult of result.content as GELIRResult[]) {
    total += countAtomNodes(subResult);
  }

  return total;
}

/**
 * Transform a GELIRResult structure using a visitor function
 */
export function transformParserResult(
  result: GELIRResult,
  visitor: (atoms: GELAtom[]) => GELAtom[],
): GELIRResult {
  if (isFactsIRResult(result)) {
    return {
      type: 'facts',
      content: visitor(result.content),
    };
  }

  return {
    type: result.type,
    content: (result.content as GELIRResult[]).map((subResult) =>
      transformParserResult(subResult, visitor),
    ),
  };
}
