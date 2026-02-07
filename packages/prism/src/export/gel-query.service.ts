import { Injectable, Logger } from "@nestjs/common";
// TODO: Import GellishParser from archivist package once it's properly exported
// For now, we'll create a simplified parser interface
import { GelQueryValidationResult, FactExportData } from "./export.interfaces";
import { ArchivistSocketClient } from "@relica/websocket-clients";

@Injectable()
export class GelQueryService {
  private readonly logger = new Logger(GelQueryService.name);

  constructor(private readonly archivistClient: ArchivistSocketClient) {}

  async validateGelQuery(query: string): Promise<GelQueryValidationResult> {
    if (!query || !query.trim()) {
      return {
        isValid: false,
        errors: ["Query cannot be empty"],
      };
    }

    try {
      // Basic syntax validation
      // TODO: Implement proper GEL parsing when parser is available
      const basicValidation = this.validateBasicSyntax(query.trim());

      const validationResult = await this.archivistClient.validateQuery(query);

      // if (!basicValidation.isValid) {
      //   return basicValidation;
      // }

      // // TODO: Add more sophisticated validation
      // // - Check for potentially slow patterns
      // // - Estimate result count
      // // - Validate entity references exist

      // const warnings: string[] = [];

      // // MVP limitation warning
      // warnings.push(
      //   "GEL query execution is not yet fully implemented - export will use standard filtering",
      // );

      // // Simple heuristic warnings
      // if (query.includes("v") && query.includes("?")) {
      //   warnings.push(
      //     "Subtype queries with placeholders may return large result sets",
      //   );
      // }

      // if (query.split("\n").length > 10) {
      //   warnings.push("Complex multi-line queries may take longer to execute");
      // }

      if (!validationResult.valid) {
        return {
          isValid: false,
          errors: validationResult.error ? [validationResult.error] : ["Unknown validation error"],
        };
      }

      // If we reach here, the query is valid
      return {
        isValid: validationResult.valid,
        warnings: validationResult.error ? [validationResult.error] : undefined,
        estimatedResultCount: this.estimateResultCount(query),
        estimatedExecutionTime: this.estimateExecutionTime(query),
      };
    } catch (error) {
      this.logger.error("GEL query validation failed:", error);

      return {
        isValid: false,
        errors: [
          error instanceof Error ? error.message : "Unknown parsing error",
        ],
      };
    }
  }

  async executeGelQuery(query: string): Promise<FactExportData[]> {
    try {
      // Validate query first
      const validation = await this.validateGelQuery(query);


      if (!validation.isValid) {
        throw new Error(`Invalid GEL query: ${validation.errors?.join(", ")}`);
      }

      const result = await this.archivistClient.executeQuery(query);

      this.logger.warn(
        "GEL query execution not yet fully implemented - throwing to trigger fallback",
      );

      // Throw an error to trigger fallback to regular export logic
      // In the full implementation, this would:
      // 1. Convert GEL to SQL using GellishToSQLConverter
      // 2. Execute the SQL query via Archivist
      // 3. Transform results to FactExportData format

      throw new Error(
        "GEL query execution not yet implemented - falling back to standard export",
      );
    } catch (error) {
      this.logger.error("GEL query execution failed:", error);
      throw new Error(
        `GEL query execution failed: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }
  }

  private estimateResultCount(query: string): number {
    // Analyze query structure for better estimation
    const lines = query
      .trim()
      .split("\n")
      .filter((line) => line.trim());
    const placeholderCount = (query.match(/\d+\.\?/g) || []).length;
    const specificEntityCount = (query.match(/\d+\.[^?]/g) || []).length;

    // More realistic estimates based on query analysis
    if (query.includes("v") && placeholderCount > 0) {
      // Subtype expansion with placeholders - high result count
      return Math.min(500 + placeholderCount * 100, 2000);
    }

    if (placeholderCount >= 3) {
      // Complex multi-placeholder queries
      return Math.min(200 + placeholderCount * 50, 1000);
    }

    if (placeholderCount > 0) {
      // Standard placeholder queries
      return Math.min(50 + placeholderCount * 25, 300);
    }

    if (specificEntityCount > 0) {
      // Specific entity queries - usually fewer results
      return Math.min(10 + specificEntityCount * 5, 50);
    }

    // Unknown pattern - conservative estimate
    return 25;
  }

  private estimateExecutionTime(query: string): string {
    // Simple heuristics for execution time estimation
    const lineCount = query.split("\n").length;
    const hasSubtypes = query.includes("v");
    const hasPlaceholders = query.includes("?");

    if (hasSubtypes && hasPlaceholders && lineCount > 5) {
      return "10-30 seconds";
    } else if (hasSubtypes || (hasPlaceholders && lineCount > 3)) {
      return "2-10 seconds";
    } else {
      return "< 2 seconds";
    }
  }

  private validateBasicSyntax(
    query: string,
  ): Pick<GelQueryValidationResult, "isValid" | "errors"> {
    const errors: string[] = [];

    // Basic GEL syntax checks
    const lines = query.split("\n").filter((line) => line.trim().length > 0);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();

      // Skip comment lines
      if (line.startsWith("//") || line.startsWith("/*")) {
        continue;
      }

      // Skip metadata lines
      if (line.startsWith("@")) {
        continue;
      }

      // Basic fact structure: LH > REL > RH
      if (!line.includes(">")) {
        errors.push(`Line ${i + 1}: Missing '>' separators in fact statement`);
        continue;
      }

      const parts = line.split(">");
      if (parts.length !== 3) {
        errors.push(
          `Line ${i + 1}: Fact statements must have exactly 3 parts (LH > REL > RH)`,
        );
        continue;
      }

      // Check that parts are not empty
      for (let j = 0; j < parts.length; j++) {
        if (!parts[j].trim()) {
          errors.push(`Line ${i + 1}: Empty part in fact statement`);
          break;
        }
      }
    }

    return {
      isValid: errors.length === 0,
      errors: errors.length > 0 ? errors : undefined,
    };
  }
}
