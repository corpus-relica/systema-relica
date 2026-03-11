import { Injectable } from '@nestjs/common';
import { Fact } from '@relica/types';
import { GELAtom, Position, isVariableRef } from './gel-ir';

/**
 * Service responsible for processing SQL query results and resolving variables.
 * Extracted from QueryService to improve separation of concerns.
 */
@Injectable()
export class QueryResultProcessor {
  /**
   * Process PostgreSQL SQL results into facts and variables
   * @param sqlResults - Raw PostgreSQL query results (array of row objects)
   * @returns Object containing extracted facts and variables
   */
  processSQLResults(sqlResults: any[]): {
    facts: Fact[];
    variables: Map<string, any>;
  } {
    const uniqueFacts = new Map<string, Fact>();
    const variables = new Map<string, any>();

    sqlResults.forEach((row) => {
      // Extract fact data from row
      // PostgreSQL rows are already flat objects with fact fields
      if (row.fact_uid !== undefined) {
        const fact: Fact = {
          fact_uid: row.fact_uid,
          lh_object_uid: row.lh_object_uid,
          lh_object_name: row.lh_object_name,
          rel_type_uid: row.rel_type_uid,
          rel_type_name: row.rel_type_name,
          rh_object_uid: row.rh_object_uid,
          rh_object_name: row.rh_object_name,
          partial_definition: row.partial_definition,
          full_definition: row.full_definition,
          collection_uid: row.collection_uid,
          collection_name: row.collection_name,
        };
        const factKey = JSON.stringify(fact);
        if (!uniqueFacts.has(factKey)) {
          uniqueFacts.set(factKey, fact);
        }
      }

      // Extract variables (columns starting with var_)
      Object.keys(row).forEach((key) => {
        if (
          key.startsWith('var_') &&
          row[key] !== null &&
          row[key] !== undefined
        ) {
          const s: Set<number> = variables.get(key) || new Set<number>();
          s.add(Number(row[key]));
          variables.set(key, s);
        }
      });
    });

    return {
      facts: Array.from(uniqueFacts.values()),
      variables,
    };
  }

  /**
   * Resolve variables based on SQL results and original GEL atoms.
   * Keys by VariableRef.id (not display label) to avoid lossy collapsing.
   *
   * @param variables - Variables extracted from SQL results (var_N → Set<uid>)
   * @param originalAtoms - Original GELAtom[] from the parsed query
   * @returns Array of resolved variable objects
   */
  resolveVariables(
    variables: Map<string, any>,
    originalAtoms: GELAtom[],
  ): any[] {
    const result: Record<
      number,
      { uid: number; name: string; possibleValues: number[]; isResolved: boolean }
    > = {};

    for (const atom of originalAtoms) {
      const positions: Array<{ key: 'lh' | 'rel' | 'rh' }> = [
        { key: 'lh' },
        { key: 'rel' },
        { key: 'rh' },
      ];

      for (const { key } of positions) {
        const pos: Position = atom[key];
        if (isVariableRef(pos) && !pos.anonymous) {
          const varName = `var_${pos.id}`;
          const matchingVar: Set<number> | undefined = variables.get(varName);
          const resolvedValues = matchingVar ? Array.from(matchingVar) : [];

          if (!result[pos.id]) {
            result[pos.id] = {
              uid: pos.id,
              name: pos.label || `?${pos.id}`,
              possibleValues: resolvedValues,
              isResolved: !!matchingVar,
            };
          } else {
            if (pos.label) {
              result[pos.id].name = pos.label;
            }
            if (resolvedValues.length > 0) {
              result[pos.id].possibleValues = resolvedValues;
              result[pos.id].isResolved = true;
            }
          }
        }
      }
    }

    return Object.values(result);
  }
}
