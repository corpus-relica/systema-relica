import { Injectable } from '@nestjs/common';
import { Fact } from '@relica/types';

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
   * Resolve variables based on SQL results and original query facts
   * @param variables - Variables extracted from SQL results
   * @param originalQuery - Original facts from the query
   * @returns Array of resolved variable objects
   */
  resolveVariables(variables: Map<string, any>, originalQuery: Fact[]): any[] {
    const result = {};
    originalQuery.forEach((queryFact) => {
      return ['lh_object_uid', 'rel_type_uid', 'rh_object_uid'].forEach(
        (key, position) => {
          const uid = queryFact[key];
          if (this.isTempUID(uid)) {
            const varName = `var_${uid}`;
            const name =
              queryFact[
                ['lh_object_name', 'rel_type_name', 'rh_object_name'][position]
              ];
            const matchingVar: Set<number> = variables.get(varName);
            if (!result[name]) {
              result[name] = {
                uid,
                name,
                possibleValues: matchingVar ? Array.from(matchingVar) : [],
                isResolved: !!matchingVar,
              };
            }
          }
        },
      );
    });
    return Object.values(result);
  }

  /**
   * Check if a UID is a temporary variable UID
   * @param uid - UID to check
   * @returns true if UID is in temporary range (1-99)
   */
  private isTempUID(uid: number): boolean {
    return uid >= 1 && uid <= 99;
  }
}
