import {
  EntitiesMetadataInputSchema,
  ENTITY_METADATA_BATCH_LIMIT,
  EntityNatureSchema,
  EntityCategorySchema,
} from "@relica/websocket-contracts";
import {
  Controller,
  HttpCode,
  BadGatewayException,
  Get,
  Post,
  Query,
  Body,
  Param,
  ParseIntPipe,
  BadRequestException,
  HttpException,
  UseInterceptors,
} from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
  ApiBody,
} from "@nestjs/swagger";
import { EntitiesService } from "./entities.service";
import { User } from "../shared/decorators/user.decorator";
import { CollectionScopeInterceptor } from "../shared/interceptors/collection-scope.interceptor";
import {
  markCollections,
  rethrowDenial,
  toDeleteScope,
} from "../shared/services/collection-scope.service";
import { AuthenticatedRequest } from "../shared/middleware/auth.middleware";
import {
  ENTITY_TYPE_ENDPOINT,
  ENTITY_CATEGORY_ENDPOINT,
  COLLECTIONS_ENDPOINT,
} from "@relica/constants";

@ApiTags("Entities")
@Controller()
export class EntitiesController {
  constructor(private readonly entitiesService: EntitiesService) {}

  // @Get('kinds')
  // @ApiOperation({ summary: 'Get all available kinds' })
  // @ApiBearerAuth()
  // @ApiResponse({ status: 200, description: 'List of kinds retrieved successfully' })
  // async getKinds(@User() user: any) {
  //   try {
  //     const kinds = await this.archivistClient.getKinds();
  //     return {
  //       success: true,
  //       kinds,
  //     };
  //   } catch (error) {
  //     return {
  //       success: false,
  //       error: error.message || 'Failed to retrieve kinds',
  //     };
  //   }
  // }

  @Post("retrieveEntities/metadata")
  @HttpCode(200)
  @UseInterceptors(CollectionScopeInterceptor)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      "Resolve collection-scoped entity nature, category and depth in a batch",
    description:
      "Duplicates are removed in first-occurrence order. Empty batches return an empty entities array. Entities without visible defining facts are omitted. Scope is resolved from the authenticated user. Depth is the number of steps below the entity's category root along the longest visible route; it is omitted when unknown.",
  })
  @ApiBody({
    schema: {
      type: "object",
      required: ["uids"],
      properties: {
        uids: {
          type: "array",
          maxItems: ENTITY_METADATA_BATCH_LIMIT,
          items: {
            type: "integer",
            minimum: 1,
            maximum: Number.MAX_SAFE_INTEGER,
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    schema: {
      type: "object",
      required: ["entities"],
      properties: {
        entities: {
          type: "array",
          items: {
            type: "object",
            required: ["uid", "nature", "category"],
            properties: {
              uid: { type: "integer" },
              nature: { type: "string", enum: EntityNatureSchema.options },
              category: { type: "string", enum: EntityCategorySchema.options },
              depth: { type: "integer", minimum: 0 },
            },
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: "Invalid UID array or batch exceeds the request limit",
  })
  @ApiResponse({ status: 401, description: "Authentication required" })
  @ApiResponse({
    status: 502,
    description: "Metadata service failed or returned an invalid response",
  })
  async retrieveEntitiesMetadata(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: unknown,
  ) {
    const parsed = EntitiesMetadataInputSchema.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(
        "uids must contain at most " +
          ENTITY_METADATA_BATCH_LIMIT +
          " positive safe integers",
      );
    try {
      // The graph is this route's caller, and it places kinds by depth (#1401).
      return await this.entitiesService.getEntitiesMetadata(
        parsed.data.uids,
        user?.visibleCollections || [],
        { depth: true },
      );
    } catch {
      throw new BadGatewayException("Failed to retrieve entity metadata");
    }
  }

  // Scope read per request, not from the login token (#1288)
  @UseInterceptors(CollectionScopeInterceptor)
  @Get("concept/entities")
  @ApiOperation({ summary: "Resolve UIDs to entity information (GET)" })
  @ApiBearerAuth()
  @ApiQuery({
    name: "uids",
    description: "Comma-separated list of UIDs",
    required: true,
  })
  @ApiResponse({ status: 200, description: "Entities resolved successfully" })
  async resolveEntitiesGet(@User() user: any, @Query("uids") uids: string) {
    try {
      if (!uids) {
        throw new BadRequestException("uids query parameter is required");
      }

      // Parse the UIDs parameter (expecting format "[1,2,3]" or "1,2,3")
      let uidArray: number[];

      if (uids.startsWith("[") && uids.endsWith("]")) {
        // Remove brackets and parse as JSON
        uidArray = JSON.parse(uids);
      } else {
        // Split by comma and parse each number
        uidArray = uids.split(",").map((uid) => parseInt(uid.trim(), 10));
      }

      // Validate that all UIDs are valid numbers
      if (uidArray.some((uid) => isNaN(uid))) {
        throw new BadRequestException(
          "Invalid UID format. All UIDs must be valid numbers.",
        );
      }

      const visibleCollections = user?.visibleCollections || [];
      const result = await this.entitiesService.resolveUIDs(
        uidArray,
        visibleCollections,
      );
      if (result.success === false) {
        throw new Error(
          `Failed to resolve entities: ${result.payload || "Unknown error"}`,
        );
      }

      return result;
    } catch (error) {
      // throw error status code 500
      //throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
      return {
        success: false,
        error: error.message || "Failed to resolve entities",
      };
    }
  }

  // Scope read per request, not from the login token (#1288)
  @UseInterceptors(CollectionScopeInterceptor)
  @Post("concept/entities")
  @ApiOperation({ summary: "Resolve UIDs to entity information (POST)" })
  @ApiBearerAuth()
  @ApiBody({
    schema: {
      type: "object",
      properties: {
        uids: { type: "array", items: { type: "number" } },
      },
      required: ["uids"],
    },
  })
  @ApiResponse({ status: 200, description: "Entities resolved successfully" })
  async resolveEntitiesPost(
    @User() user: any,
    @Body() body: { uids: number[] },
  ) {
    try {
      if (!body.uids || !Array.isArray(body.uids)) {
        throw new BadRequestException("uids array is required in request body");
      }

      // Validate that all UIDs are valid numbers
      if (body.uids.some((uid) => typeof uid !== "number" || isNaN(uid))) {
        throw new BadRequestException("All UIDs must be valid numbers");
      }

      const visibleCollections = user?.visibleCollections || [];
      const entities = await this.entitiesService.resolveUIDs(
        body.uids,
        visibleCollections,
      );

      return {
        success: true,
        entities,
      };
    } catch (error) {
      return {
        success: false,
        error: "Failed to resolve entities",
      };
    }
  }

  // RETRIEVE ENTITY_
  @Get(ENTITY_TYPE_ENDPOINT)
  @ApiOperation({ summary: "Retrieve entity type" })
  @ApiBearerAuth()
  @ApiResponse({
    status: 200,
    description: "Entity type retrieved successfully",
  })
  async retrieveEntityType(
    @User() user: any,
    @Query("uid") uid: number, // Optional query parameter to filter by kind
  ) {
    try {
      const entityType = await this.entitiesService.getEntityType(+uid);
      return entityType;
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to retrieve entity collections",
      };
    }
  }

  // Scope read per request, not from the login token (#1288)
  @UseInterceptors(CollectionScopeInterceptor)
  @Get(ENTITY_CATEGORY_ENDPOINT)
  @ApiOperation({ summary: "Retrieve entity category" })
  @ApiBearerAuth()
  @ApiResponse({
    status: 200,
    description: "Entity category retrieved successfully",
  })
  async retrieveEntityCategory(
    @User() user: any,
    @Query("uid") uid: number, // Optional query parameter to filter by kind
  ) {
    try {
      const visibleCollections = user?.visibleCollections || [];
      const entityCat = await this.entitiesService.getEntityCategory(
        +uid,
        visibleCollections,
      );
      return entityCat;
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to retrieve entity category",
      };
    }
  }

  @Get(COLLECTIONS_ENDPOINT)
  @ApiOperation({
    summary:
      "Retrieve entity collections, the collections defined in the semantic model",
  })
  @ApiBearerAuth()
  @ApiResponse({
    status: 200,
    description:
      "The collections the caller can see, each marked isOwned, isDefault, isPublic and writable (may create facts there)",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async retrieveEntityCollections(@User() user: AuthenticatedRequest["user"]) {
    try {
      const visibleCollections = user?.visibleCollections || [];
      // Same marks as WS entity:collections-get (#1312): Archivist's
      // `writable` and `isPublic`, the caller's `isOwned` and `isDefault`
      const collections = await this.entitiesService.getEntityCollections(
        visibleCollections,
        toDeleteScope(user ?? {}),
      );
      return markCollections(collections, user ?? {});
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to retrieve entity collections",
      };
    }
  }

  @Post("/concept/entities/delete")
  @ApiOperation({ summary: "Delete multiple entities by UIDs" })
  @ApiBearerAuth()
  @ApiBody({
    schema: {
      type: "object",
      properties: {
        uids: {
          type: "array",
          items: { type: "number" },
          description: "Array of entity UIDs to delete",
        },
      },
      required: ["uids"],
    },
  })
  @ApiResponse({
    status: 200,
    description: "Entities deleted successfully",
  })
  @ApiResponse({
    status: 400,
    description: "Invalid request parameters",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async deleteEntities(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: { uids: number[] },
  ) {
    try {
      if (!body.uids || !Array.isArray(body.uids)) {
        throw new BadRequestException("uids array is required in request body");
      }

      if (body.uids.length === 0) {
        throw new BadRequestException("uids array cannot be empty");
      }

      // Validate that all UIDs are valid numbers
      if (body.uids.some((uid) => typeof uid !== "number" || isNaN(uid))) {
        throw new BadRequestException("All UIDs must be valid numbers");
      }

      const result = await this.entitiesService
        .deleteEntities(body.uids, toDeleteScope(user ?? {}))
        .catch(rethrowDenial);

      return {
        success: true,
        deletedUids: body.uids,
        result,
      };
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      return {
        success: false,
        error: error.message || "Failed to delete entities",
      };
    }
  }

  @Get("concept/specialization-hierarchy/:uid")
  @ApiOperation({
    summary: "Get specialization hierarchy for an entity",
    description:
      "Returns the specialization hierarchy (facts and concepts) for a given entity UID. " +
      "The concepts array is ordered from specific to general (e.g., [Car, Vehicle, PhysicalObject, Anything]). " +
      "This is used by the SDK for taxonomy-based method resolution.",
  })
  @ApiBearerAuth()
  @ApiResponse({
    status: 200,
    description: "Specialization hierarchy retrieved successfully",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean" },
        data: {
          type: "object",
          properties: {
            facts: {
              type: "array",
              items: { type: "object" },
              description: "Specialization facts in the hierarchy",
            },
            concepts: {
              type: "array",
              items: {
                type: "object",
                properties: { uid: { type: "number" } },
              },
              description:
                "Concepts in the hierarchy, ordered from specific to general",
            },
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: "Invalid UID parameter",
  })
  @ApiResponse({
    status: 500,
    description: "Internal server error",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async getSpecializationHierarchy(
    @User() user: AuthenticatedRequest["user"],
    @Param("uid", ParseIntPipe) uid: number,
  ) {
    try {
      if (!uid || uid <= 0) {
        throw new BadRequestException("Valid UID parameter is required");
      }

      const visibleCollections = user?.visibleCollections || [];
      const result = await this.entitiesService.getSpecializationHierarchy(
        uid,
        visibleCollections,
      );

      return {
        success: true,
        data: result,
      };
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      return {
        success: false,
        error: error.message || "Failed to retrieve specialization hierarchy",
        data: null,
      };
    }
  }
}
