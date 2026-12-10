import type { Uid } from "@relica/types";
import { IsUid } from "../../shared/pipes";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsString,
  IsNumber,
  IsOptional,
  IsArray,
  ValidateNested,
  IsIn,
} from "class-validator";
import { Type } from "class-transformer";

/**
 * Date range filter for queries
 */
export class QueryDateRangeDto {
  @ApiPropertyOptional({
    description: "Start date for filtering (ISO 8601 format)",
    example: "2024-01-01T00:00:00Z",
  })
  @IsOptional()
  @IsString()
  start?: string;

  @ApiPropertyOptional({
    description: "End date for filtering (ISO 8601 format)",
    example: "2024-12-31T23:59:59Z",
  })
  @IsOptional()
  @IsString()
  end?: string;
}

/**
 * Text search filter for GEL query results
 */
export class QueryTextSearchDto {
  @ApiProperty({
    description: "Field to search in",
    enum: ["lh_object_name", "rh_object_name", "rel_type_name"],
    example: "lh_object_name",
  })
  @IsString()
  @IsIn(["lh_object_name", "rh_object_name", "rel_type_name"])
  field: "lh_object_name" | "rh_object_name" | "rel_type_name";

  @ApiProperty({
    description: "Search term (case-insensitive)",
    example: "pump",
  })
  @IsString()
  term: string;

  @ApiPropertyOptional({
    description:
      "Search mode: contains (%term%), prefix (term%), or fuzzy (%t%e%r%m%)",
    enum: ["contains", "prefix", "fuzzy"],
    default: "contains",
  })
  @IsOptional()
  @IsString()
  @IsIn(["contains", "prefix", "fuzzy"])
  mode?: "contains" | "prefix" | "fuzzy";
}

/**
 * Filter options for GEL query execution
 */
export class QueryFilterOptionsDto {
  @ApiPropertyOptional({
    description: "Collection UIDs to filter by, as text",
    example: ["500001", "500002"],
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsUid({ each: true })
  collections?: Uid[];

  @ApiPropertyOptional({
    description: "Date range filter",
    type: QueryDateRangeDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => QueryDateRangeDto)
  dateRange?: QueryDateRangeDto;

  @ApiPropertyOptional({
    description: "Creator usernames to filter by",
    example: ["user1", "user2"],
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  creators?: string[];

  @ApiPropertyOptional({
    description: "Fact type UIDs to filter by, as text",
    example: ["1146", "1225"],
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsUid({ each: true })
  factTypes?: Uid[];

  @ApiPropertyOptional({
    description: "Maximum number of records to return",
    example: 1000,
  })
  @IsOptional()
  @IsNumber()
  maxRecords?: number;

  @ApiPropertyOptional({
    description: "Text search filter for name fields",
    type: QueryTextSearchDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => QueryTextSearchDto)
  search?: QueryTextSearchDto;
}

/**
 * Execute GEL query request
 */
export class ExecuteQueryDto {
  @ApiProperty({
    description: "GEL (Gellish Expression Language) query string",
    example: "101 > 1190 > ?",
  })
  @IsString()
  query: string;

  @ApiPropertyOptional({
    description: "Page number for pagination (1-indexed)",
    example: 1,
    default: 1,
  })
  @IsOptional()
  @IsNumber()
  page?: number;

  @ApiPropertyOptional({
    description: "Number of results per page",
    example: 50,
    default: 50,
  })
  @IsOptional()
  @IsNumber()
  pageSize?: number;

  @ApiPropertyOptional({
    description: "Optional filters to apply to query results",
    type: QueryFilterOptionsDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => QueryFilterOptionsDto)
  filterOptions?: QueryFilterOptionsDto;
}

/**
 * Validate GEL query request
 */
export class ValidateQueryDto {
  @ApiProperty({
    description: "GEL (Gellish Expression Language) query string to validate",
    example: "101 > 1190 > ?1\n?1 > 5935 > 40043",
  })
  @IsString()
  query: string;
}

/**
 * Query execution response
 */
export class QueryExecuteResponseDto {
  @ApiProperty({ description: "Whether the request was successful" })
  success: boolean;

  @ApiPropertyOptional({
    description: "Query results",
    type: "object",
    properties: {
      facts: {
        type: "array",
        description: "Facts matching the query",
        items: { type: "object" },
      },
      groundingFacts: {
        type: "array",
        description: "Grounding facts (specialization/classification)",
        items: { type: "object" },
      },
      vars: {
        type: "array",
        description: "Resolved variables from query placeholders",
        items: { type: "object" },
      },
      totalCount: {
        type: "number",
        description: "Total number of matching facts",
      },
    },
  })
  data?: {
    facts: any[];
    groundingFacts: any[];
    vars: any[];
    totalCount: number;
  };

  @ApiPropertyOptional({ description: "Error message if request failed" })
  error?: string;
}

/**
 * Query validation response
 */
export class QueryValidateResponseDto {
  @ApiProperty({ description: "Whether the request was successful" })
  success: boolean;

  @ApiPropertyOptional({ description: "Whether the query syntax is valid" })
  valid?: boolean;

  @ApiPropertyOptional({ description: "Validation message or error details" })
  message?: string;

  @ApiPropertyOptional({ description: "Error message if request failed" })
  error?: string;
}
