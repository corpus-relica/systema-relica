import { Controller, Post, Body, BadRequestException } from "@nestjs/common";
import { UseInterceptors } from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiBody,
} from "@nestjs/swagger";
import { QueryService, QueryExecuteOptions } from "./query.service";
import { User } from "../shared/decorators/user.decorator";
import { CollectionScopeInterceptor } from "../shared/interceptors/collection-scope.interceptor";
import { AuthenticatedRequest } from "../shared/middleware/auth.middleware";
import {
  ExecuteQueryDto,
  ValidateQueryDto,
  QueryExecuteResponseDto,
  QueryValidateResponseDto,
} from "./dto/query.dto";

@ApiTags("Query")
@Controller("query")
export class QueryController {
  constructor(private readonly queryService: QueryService) {}

  @Post("execute")
  @ApiOperation({
    summary: "Execute a GEL (Gellish Expression Language) query",
    description: `
Executes a GEL query against the knowledge graph and returns matching facts.

**GEL Query Examples:**
- Basic pattern: \`101 > 1190 > ?\` (find all objects related to 101 via relation 1190)
- Placeholder: \`101 > 1190 > ?1\` then \`?1 > 5935 > 40043\` (multi-hop queries)
- Unknown position: \`? > 1190 > 201\`, \`101 > ? > 201\`

**Text Search Filtering:**

Optionally filter results by text search on name fields:

\`\`\`json
{
  "query": "?1 > 1726 > 1733",
  "filterOptions": {
    "search": {
      "field": "lh_object_name",
      "term": "centi",
      "mode": "contains"
    }
  }
}
\`\`\`

- \`field\`: Which name field to search (\`lh_object_name\`, \`rh_object_name\`, \`rel_type_name\`)
- \`term\`: Search term (case-insensitive)
- \`mode\`: Search mode:
  - \`contains\` (default): Match anywhere in the field (%term%)
  - \`prefix\`: Match at start of field (term%)
  - \`fuzzy\`: Match characters in sequence (%t%e%r%m%)

**Response includes:**
- \`facts\`: Matching fact triples from the query
- \`groundingFacts\`: Specialization/classification facts for context
- \`vars\`: Resolved placeholder variables
- \`totalCount\`: Total matching facts (for pagination)
    `,
  })
  @ApiBearerAuth()
  @ApiBody({ type: ExecuteQueryDto })
  @ApiResponse({
    status: 200,
    description: "Query executed successfully",
    type: QueryExecuteResponseDto,
  })
  @ApiResponse({ status: 400, description: "Invalid query syntax" })
  @ApiResponse({ status: 500, description: "Query execution failed" })
  @UseInterceptors(CollectionScopeInterceptor)
  async executeQuery(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: ExecuteQueryDto,
  ): Promise<QueryExecuteResponseDto> {
    try {
      if (!body.query) {
        throw new BadRequestException("query field is required");
      }

      const options: QueryExecuteOptions = {
        page: body.page,
        pageSize: body.pageSize,
        filterOptions: body.filterOptions,
      };

      const visibleCollections = (user?.visibleCollections || [])
        .map((uid) => Number(uid))
        .filter((uid) => Number.isFinite(uid));
      const results = await this.queryService.executeQuery(
        body.query,
        options,
        visibleCollections,
      );

      return {
        success: true,
        data: results,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to execute query",
      };
    }
  }

  // Scope read per request, not from the login token (#1288)
  @UseInterceptors(CollectionScopeInterceptor)
  @Post("validate")
  @ApiOperation({
    summary: "Validate a GEL query without executing it",
    description: `
Checks if a GEL query has valid syntax without actually executing it.
Useful for validating queries before execution or providing real-time syntax feedback.

**Example queries to try:**
- Valid: \`101 > 1190 > ?\`
- Valid: \`101 > 1190 > ?1\` (newline) \`?1 > 5935 > 40043\`
- Invalid: \`101 > > ?\` (missing relation)
- Invalid: \`101 > 1190\` (incomplete triple)
    `,
  })
  @ApiBearerAuth()
  @ApiBody({ type: ValidateQueryDto })
  @ApiResponse({
    status: 200,
    description: "Query validation result",
    type: QueryValidateResponseDto,
  })
  async validateQuery(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: ValidateQueryDto,
  ): Promise<QueryValidateResponseDto> {
    try {
      if (!body.query) {
        throw new BadRequestException("query field is required");
      }

      const visibleCollections = (user?.visibleCollections || [])
        .map((uid) => Number(uid))
        .filter((uid) => Number.isFinite(uid));
      const result = await this.queryService.validateQuery(
        body.query,
        visibleCollections,
      );

      return {
        success: true,
        ...result,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to validate query",
      };
    }
  }
}
