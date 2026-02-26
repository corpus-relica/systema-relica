import { GELParserResult, Fact } from '@relica/types';

/**
 * Utility functions for handling GELParserResult structures
 */

/**
 * Check if the GELParserResult contains direct facts
 */
export function isFactsResult(
  result: GELParserResult,
): result is GELParserResult & { type: 'facts'; content: Fact[] } {
  return result.type === 'facts';
}

/**
 * Check if the GELParserResult contains OR blocks (||)
 */
export function isOrBlocksResult(
  result: GELParserResult,
): result is GELParserResult & {
  type: 'or_blocks';
  content: GELParserResult[];
} {
  return result.type === 'or_blocks';
}

/**
 * Check if the GELParserResult contains OR statements (|)
 */
export function isOrStatementsResult(
  result: GELParserResult,
): result is GELParserResult & {
  type: 'or_statements';
  content: GELParserResult[];
} {
  return result.type === 'or_statements';
}

/**
 * Flatten a GELParserResult to a simple array of Facts
 * Used for backward compatibility with existing code
 */
export function flattenToFacts(result: GELParserResult): Fact[] {
  if (isFactsResult(result)) {
    return result.content;
  }

  // For OR structures, collect all facts from all branches
  const facts: Fact[] = [];
  for (const subResult of result.content as GELParserResult[]) {
    facts.push(...flattenToFacts(subResult));
  }

  return facts;
}

/**
 * Recursively extract all Facts from a GELParserResult structure
 * Preserves duplicates that may exist across OR branches
 */
export function extractAllFacts(result: GELParserResult): Fact[] {
  if (isFactsResult(result)) {
    return [...result.content];
  }

  const allFacts: Fact[] = [];
  for (const subResult of result.content as GELParserResult[]) {
    allFacts.push(...extractAllFacts(subResult));
  }

  return allFacts;
}

/**
 * Get the depth of the GELParserResult structure
 */
export function getParserResultDepth(result: GELParserResult): number {
  if (isFactsResult(result)) {
    return 1;
  }

  let maxDepth = 0;
  for (const subResult of result.content as GELParserResult[]) {
    maxDepth = Math.max(maxDepth, getParserResultDepth(subResult));
  }

  return maxDepth + 1;
}

/**
 * Count the total number of fact nodes in the GELParserResult tree
 */
export function countFactNodes(result: GELParserResult): number {
  if (isFactsResult(result)) {
    return result.content.length;
  }

  let total = 0;
  for (const subResult of result.content as GELParserResult[]) {
    total += countFactNodes(subResult);
  }

  return total;
}

/**
 * Get unique facts from a GELParserResult based on fact_uid
 */
export function getUniqueFacts(result: GELParserResult): Fact[] {
  const allFacts = extractAllFacts(result);
  const uniqueMap = new Map<number, Fact>();

  for (const fact of allFacts) {
    if (!uniqueMap.has(fact.fact_uid)) {
      uniqueMap.set(fact.fact_uid, fact);
    }
  }

  return Array.from(uniqueMap.values());
}

/**
 * Transform a GELParserResult structure using a visitor function
 */
export function transformParserResult(
  result: GELParserResult,
  visitor: (facts: Fact[]) => Fact[],
): GELParserResult {
  if (isFactsResult(result)) {
    return {
      type: 'facts',
      content: visitor(result.content),
    };
  }

  return {
    type: result.type,
    content: (result.content as GELParserResult[]).map((subResult) =>
      transformParserResult(subResult, visitor),
    ),
  };
}
