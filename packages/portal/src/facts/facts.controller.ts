import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  BadRequestException,
  UseInterceptors,
} from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiParam,
  ApiQuery,
  ApiBody,
} from "@nestjs/swagger";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { FactsService } from "./facts.service";
import { User } from "../shared/decorators/user.decorator";
import { CollectionScopeInterceptor } from "../shared/interceptors/collection-scope.interceptor";
import {
  CollectionScopeService,
  describeFactCreateForRest,
  rethrowDenial,
  toDeleteScope,
} from "../shared/services/collection-scope.service";
import { AuthenticatedRequest } from "../shared/middleware/auth.middleware";

@ApiTags("Facts")
@Controller("fact")
export class FactsController {
  constructor(
    private readonly factsService: FactsService,
    private readonly archivistClient: ArchivistSocketClient,
    private readonly collectionScopeService: CollectionScopeService,
  ) {}

  @Get("classified")
  @ApiOperation({ summary: "Get classification facts for an entity" })
  @ApiBearerAuth()
  @ApiQuery({ name: "uid", description: "UID of the entity", required: true })
  @ApiQuery({
    name: "recursive",
    description: "Include all subtypes of the entity",
    required: false,
    type: Boolean,
  })
  @ApiResponse({
    status: 200,
    description: "Classification facts retrieved successfully",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async getClassifiedFacts(
    @User() user: AuthenticatedRequest["user"],
    @Query("uid") uid: string,
    @Query("recursive") recursive?: string,
  ) {
    try {
      if (!uid) {
        throw new BadRequestException("uid parameter is required");
      }

      const uidNumber = parseInt(uid, 10);
      if (isNaN(uidNumber)) {
        throw new BadRequestException("uid must be a valid number");
      }

      // Parse recursive as boolean (handles "true", "false", "1", "0", etc.)
      const isRecursive = recursive === "true" || recursive === "1";
      const visibleCollections = user?.visibleCollections || [];

      const facts = await this.factsService.getClassified(
        uidNumber,
        isRecursive,
        visibleCollections,
      );

      return {
        success: true,
        facts,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to retrieve classification facts",
      };
    }
  }

  @Get("subtypes")
  @ApiOperation({ summary: "Get subtype relationships for an entity" })
  @ApiBearerAuth()
  @ApiQuery({ name: "uid", description: "UID of the entity", required: true })
  @ApiResponse({
    status: 200,
    description: "Subtype relationships retrieved successfully",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async getSubtypes(
    @User() user: AuthenticatedRequest["user"],
    @Query("uid") uid: string,
  ) {
    try {
      if (!uid) {
        throw new BadRequestException("uid parameter is required");
      }

      const uidNumber = parseInt(uid, 10);
      if (isNaN(uidNumber)) {
        throw new BadRequestException("uid must be a valid number");
      }

      const visibleCollections = user?.visibleCollections || [];
      const subtypes = await this.factsService.getSubtypes(
        uidNumber,
        visibleCollections,
      );

      return {
        success: true,
        subtypes,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to retrieve subtype relationships",
      };
    }
  }

  @Get("qualifications/:uid")
  @ApiOperation({
    summary: "Get qualifications for an entity",
    description:
      "Returns entities that are qualifications of the given entity (relation 1726). " +
      "Used to determine if an aspect kind is qualified (e.g., colour → red, blue, green) " +
      "vs quantified (e.g., mass → numeric value + UOM).",
  })
  @ApiBearerAuth()
  @ApiParam({
    name: "uid",
    description: "Entity UID to get qualifications for",
    example: 550003,
  })
  @ApiResponse({
    status: 200,
    description: "Qualifications retrieved successfully",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async getQualifications(
    @Param("uid", ParseIntPipe) uid: number,
    @User() user: AuthenticatedRequest["user"],
  ) {
    try {
      const visibleCollections = user?.visibleCollections || [];
      const qualifications = await this.factsService.getQualifications(
        uid,
        visibleCollections,
      );
      return { qualifications };
    } catch (error) {
      return {
        qualifications: [],
        error: error.message || "Failed to retrieve qualifications",
      };
    }
  }

  @Get("subtypes-cone")
  @ApiOperation({ summary: "Get subtype cone (hierarchy) for an entity" })
  @ApiBearerAuth()
  @ApiQuery({ name: "uid", description: "UID of the entity", required: true })
  @ApiResponse({
    status: 200,
    description: "Subtype cone retrieved successfully",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async getSubtypesCone(
    @User() user: AuthenticatedRequest["user"],
    @Query("uid") uid: string,
  ) {
    try {
      if (!uid) {
        throw new BadRequestException("uid parameter is required");
      }

      const uidNumber = parseInt(uid, 10);
      if (isNaN(uidNumber)) {
        throw new BadRequestException("uid must be a valid number");
      }

      const visibleCollections = user?.visibleCollections || [];
      const cone = await this.factsService.getSubtypesCone(
        uidNumber,
        visibleCollections,
      );

      return {
        success: true,
        cone,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to retrieve subtype cone",
      };
    }
  }

  @Get("related-subtypes-cone")
  @ApiOperation({
    summary:
      "Get facts related to an entity within relation type subtypes cone",
  })
  @ApiBearerAuth()
  @ApiQuery({
    name: "lh_object_uid",
    description: "Left-hand object UID",
    required: true,
    type: Number,
  })
  @ApiQuery({
    name: "rel_type_uid",
    description: "Relation type UID",
    required: true,
    type: Number,
  })
  @ApiResponse({
    status: 200,
    description: "Related facts retrieved successfully",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async getRelatedOnUIDSubtypeCone(
    @User() user: AuthenticatedRequest["user"],
    @Query("lh_object_uid") lh_object_uid: string,
    @Query("rel_type_uid") rel_type_uid: string,
  ) {
    try {
      // Validate parameters
      if (!lh_object_uid || !rel_type_uid) {
        throw new BadRequestException(
          "Both lh_object_uid and rel_type_uid parameters are required",
        );
      }

      const lhUid = parseInt(lh_object_uid, 10);
      const relTypeUid = parseInt(rel_type_uid, 10);

      if (isNaN(lhUid)) {
        throw new BadRequestException("lh_object_uid must be a valid number");
      }
      if (isNaN(relTypeUid)) {
        throw new BadRequestException("rel_type_uid must be a valid number");
      }

      const visibleCollections = user?.visibleCollections || [];
      const facts = await this.factsService.getRelatedOnUIDSubtypeCone(
        lhUid,
        relTypeUid,
        visibleCollections,
      );

      return {
        success: true,
        facts,
      };
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      return {
        success: false,
        error:
          error.message || "Failed to retrieve related facts on subtypes cone",
      };
    }
  }

  @Get("all-related")
  @ApiOperation({ summary: "Get all facts related to an entity" })
  @ApiBearerAuth()
  @ApiQuery({
    name: "uid",
    description: "Entity UID",
    required: true,
    type: Number,
  })
  @ApiResponse({
    status: 200,
    description: "All related facts retrieved successfully",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async getAllRelated(
    @User() user: AuthenticatedRequest["user"],
    @Query("uid") uid: string,
  ) {
    try {
      if (!uid) {
        throw new BadRequestException("uid parameter is required");
      }

      const entityUid = parseInt(uid, 10);

      if (isNaN(entityUid)) {
        throw new BadRequestException("uid must be a valid number");
      }

      const visibleCollections = user?.visibleCollections || [];
      const facts = await this.factsService.getAllRelated(
        entityUid,
        visibleCollections,
      );

      return {
        success: true,
        facts,
      };
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      return {
        success: false,
        error: error.message || "Failed to retrieve all related facts",
      };
    }
  }

  @Get("relation-instances")
  @ApiOperation({
    summary:
      "Get fact instances of a relation kind (rows using it as predicate)",
  })
  @ApiBearerAuth()
  @ApiQuery({
    name: "uid",
    description: "Relation kind UID",
    required: true,
    type: Number,
  })
  @ApiQuery({
    name: "includeCone",
    description: "Include subtype-cone instances (default true)",
    required: false,
    type: Boolean,
  })
  @ApiQuery({
    name: "page",
    description: "1-based page number (default 1)",
    required: false,
    type: Number,
  })
  @ApiQuery({
    name: "pageSize",
    description: "Page size (default 25)",
    required: false,
    type: Number,
  })
  @ApiResponse({
    status: 200,
    description: "Fact instances retrieved successfully",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async getRelationInstances(
    @User() user: AuthenticatedRequest["user"],
    @Query("uid") uid: string,
    @Query("includeCone") includeCone?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ) {
    try {
      if (!uid) {
        throw new BadRequestException("uid parameter is required");
      }

      const relTypeUid = parseInt(uid, 10);
      if (isNaN(relTypeUid)) {
        throw new BadRequestException("uid must be a valid number");
      }

      const pageNum = page !== undefined ? parseInt(page, 10) : 1;
      const pageSizeNum = pageSize !== undefined ? parseInt(pageSize, 10) : 25;
      if (isNaN(pageNum) || pageNum < 1) {
        throw new BadRequestException("page must be a positive number");
      }
      if (isNaN(pageSizeNum) || pageSizeNum < 1 || pageSizeNum > 100) {
        throw new BadRequestException("pageSize must be between 1 and 100");
      }

      const visibleCollections = user?.visibleCollections || [];
      const result = await this.factsService.getFactInstancesOfRelation(
        relTypeUid,
        visibleCollections,
        {
          includeCone: includeCone !== "false",
          page: pageNum,
          pageSize: pageSizeNum,
        },
      );

      return {
        success: true,
        facts: result?.facts || [],
        totalCount: result?.totalCount ?? 0,
      };
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      return {
        success: false,
        error: error.message || "Failed to retrieve relation fact instances",
      };
    }
  }

  @Get("required-roles")
  @ApiOperation({
    summary:
      "Get a relation kind's effective required role-1/role-2 (inherited up the 1146 hierarchy)",
  })
  @ApiBearerAuth()
  @ApiQuery({
    name: "uid",
    description: "Relation kind UID",
    required: true,
    type: Number,
  })
  @ApiResponse({
    status: 200,
    description: "Required roles retrieved successfully",
  })
  async getRequiredRoles(@Query("uid") uid: string) {
    try {
      if (!uid) {
        throw new BadRequestException("uid parameter is required");
      }

      const relTypeUid = parseInt(uid, 10);
      if (isNaN(relTypeUid)) {
        throw new BadRequestException("uid must be a valid number");
      }

      // Required roles are unscoped ontological data on the relation kind
      // (no visibleCollections threading — mirrors the WS client contract).
      const result = await this.factsService.getRequiredRoles(relTypeUid);

      return {
        success: true,
        role1: result?.role1 ?? null,
        role2: result?.role2 ?? null,
      };
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      return {
        success: false,
        error: error.message || "Failed to retrieve required roles",
      };
    }
  }

  @Get("between")
  @ApiOperation({
    summary: "Get facts between two entities",
    description:
      "Returns all facts where both uid1 and uid2 appear as subject or object, " +
      "filtered to the caller's visible collections.",
  })
  @ApiBearerAuth()
  @ApiQuery({
    name: "uid1",
    description: "UID of the first entity",
    required: true,
    type: Number,
  })
  @ApiQuery({
    name: "uid2",
    description: "UID of the second entity",
    required: true,
    type: Number,
  })
  @ApiResponse({
    status: 200,
    description: "Facts between the two entities retrieved successfully",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async getFactsRelatingEntities(
    @User() user: AuthenticatedRequest["user"],
    @Query("uid1") uid1: string,
    @Query("uid2") uid2: string,
  ) {
    try {
      if (!uid1 || !uid2) {
        throw new BadRequestException(
          "Both uid1 and uid2 parameters are required",
        );
      }

      const uid1Number = parseInt(uid1, 10);
      const uid2Number = parseInt(uid2, 10);

      if (isNaN(uid1Number)) {
        throw new BadRequestException("uid1 must be a valid number");
      }
      if (isNaN(uid2Number)) {
        throw new BadRequestException("uid2 must be a valid number");
      }

      const visibleCollections = user?.visibleCollections || [];
      const facts = await this.factsService.getFactsRelatingEntities(
        uid1Number,
        uid2Number,
        visibleCollections,
      );

      return {
        success: true,
        facts,
      };
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      return {
        success: false,
        error: error.message || "Failed to retrieve facts between entities",
      };
    }
  }

  @Post("submit-batch")
  @ApiOperation({
    summary: "Persist a batch of facts",
    description:
      "This endpoint allows you to submit a batch of facts to be persisted in the system. The facts should be provided in the request body as an array of objects.",
  })
  @ApiBearerAuth()
  @ApiResponse({
    status: 200,
    description: "Batch of facts submitted successfully",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean" },
        facts: {
          type: "array",
          items: { type: "object" },
          description: "Array of generated facts that would be created",
        },
        summary: {
          type: "object",
          properties: {
            totalFacts: { type: "number" },
            byRelationType: { type: "object" },
          },
          description: "Summary statistics of the generated facts",
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: "Invalid model data",
  })
  @ApiResponse({
    status: 500,
    description: "Internal server error",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async submitBatch(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: { facts: any },
  ) {
    try {
      const facts = body?.facts;
      if (!Array.isArray(facts) || facts.length === 0) {
        throw new BadRequestException("A non-empty facts array is required");
      }

      // Portal describes the caller; Archivist decides where they may write
      // (#1102).
      for (const fact of facts) {
        describeFactCreateForRest(fact, user);
      }

      const result = await this.archivistClient
        .submitFactBatch({ facts, callerScope: toDeleteScope(user) })
        .catch(rethrowDenial);

      return result;
    } catch (error) {
      console.error(`Error previewing model:`, JSON.stringify(error, null, 2));

      if (error instanceof HttpException) {
        throw error;
      }

      return {
        success: false,
        error: error.message || "Failed to preview model",
        facts: [],
        summary: null,
      };
    }
  }

  @Post("relate")
  @ApiOperation({
    summary: "Create a relationship fact between two entities",
    description:
      "Establishes a semantic relationship by creating a fact with the specified triple. " +
      "Assumes all entities (lh_object_uid, rel_type_uid, rh_object_uid) are already grounded in the database.",
  })
  @ApiBearerAuth()
  @ApiBody({
    description:
      "Relationship triple with optional fields. Entity and relation names are auto-looked up from UIDs if not provided.",
    examples: {
      example1: {
        summary: "Simple classification (minimal)",
        value: {
          lh_object_uid: 1000000022,
          rel_type_uid: 1225,
          rh_object_uid: 730044,
        },
      },
      example2: {
        summary: "With definitions and collection",
        value: {
          lh_object_uid: 1000000022,
          rel_type_uid: 1225,
          rh_object_uid: 730044,
          partial_definition: "My custom meeting is a physical object",
          collection_uid: 500001,
        },
      },
      example3: {
        summary: "Comprehensive with temporal and metadata fields",
        value: {
          lh_object_uid: 123456,
          rel_type_uid: 1146,
          rh_object_uid: 789012,
          lh_object_name: "Tesla Model 3",
          rel_type_name: "is a specialization of",
          rh_object_name: "electric vehicle",
          partial_definition: "Tesla Model 3 is an electric vehicle",
          full_definition:
            "The Tesla Model 3 is a battery electric mid-size sedan",
          effective_from: "2024-01-01",
          collection_uid: 500001,
          collection_name: "Vehicles",
          remarks: "Production model introduced in 2017",
          author: "System",
          approval_status: "accepted",
        },
      },
    },
    schema: {
      type: "object",
      required: ["lh_object_uid", "rel_type_uid", "rh_object_uid"],
      properties: {
        // Required fields
        lh_object_uid: {
          type: "number",
          description: "UID of left-hand entity",
        },
        rel_type_uid: { type: "number", description: "UID of relation type" },
        rh_object_uid: {
          type: "number",
          description: "UID of right-hand entity",
        },

        // Optional - entity/relation names (auto-looked up if not provided)
        lh_object_name: {
          type: "string",
          description: "Name of left-hand entity (optional, auto-looked up)",
        },
        rel_type_name: {
          type: "string",
          description: "Name of relation type (optional, auto-looked up)",
        },
        rh_object_name: {
          type: "string",
          description: "Name of right-hand entity (optional, auto-looked up)",
        },

        // Optional - definitions and collection
        partial_definition: {
          type: "string",
          description: "Optional partial definition",
        },
        full_definition: {
          type: "string",
          description: "Optional full definition",
        },
        collection_uid: {
          type: "number",
          description: "Optional collection UID",
        },
        collection_name: {
          type: "string",
          description: "Optional collection name",
        },

        // Optional - language
        language_uid: { type: "number", description: "Optional language UID" },
        language: { type: "string", description: "Optional language name" },

        // Optional - metadata
        approval_status: {
          type: "string",
          description:
            "Optional approval status (default: accepted); replaced, history and deleted are refused (#1452)",
        },
        author: { type: "string", description: "Optional author" },
        reference: { type: "string", description: "Optional reference" },
        sequence: { type: "number", description: "Optional sequence number" },

        // Optional - context fields
        lh_context_uid: {
          type: "number",
          description: "Optional left-hand context UID",
        },
        lh_context_name: {
          type: "string",
          description: "Optional left-hand context name",
        },
        validity_context_uid: {
          type: "number",
          description: "Optional validity context UID",
        },
        validity_context_name: {
          type: "string",
          description: "Optional validity context name",
        },

        // Optional - role fields
        lh_role_uid: {
          type: "number",
          description: "Optional left-hand role UID",
        },
        lh_role_name: {
          type: "string",
          description: "Optional left-hand role name",
        },
        rh_role_uid: {
          type: "number",
          description: "Optional right-hand role UID",
        },
        rh_role_name: {
          type: "string",
          description: "Optional right-hand role name",
        },

        // Optional - cardinalities
        lh_cardinalities: {
          type: "string",
          description: "Optional left-hand cardinalities",
        },
        rh_cardinalities: {
          type: "string",
          description: "Optional right-hand cardinalities",
        },

        // Optional - unit of measure
        uom_uid: {
          type: "number",
          description: "Optional unit of measure UID",
        },
        uom_name: {
          type: "string",
          description: "Optional unit of measure name",
        },

        // Optional - additional fields
        remarks: { type: "string", description: "Optional remarks" },
        successor_uid: {
          type: "number",
          description:
            "Ignored: the platform sets a fact's successor when it ends (#1452)",
        },
        intention: { type: "string", description: "Optional intention" },

        // Optional - temporal fields
        effective_from: {
          type: "string",
          description:
            "Optional start of validity (ISO 8601 date or date-time, no offset meaning UTC), kept on a create (#1451, #1452); read back as ISO text or null (#1453)",
        },
        latest_update: {
          type: "string",
          description:
            "Ignored: the date of latest change is the write time (#1452); read back as ISO text or null (#1453)",
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: "Relationship fact created successfully",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean", example: true },
        fact: {
          type: "object",
          description: "Created fact object",
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: "Invalid triple or entities not grounded",
  })
  @ApiResponse({
    status: 500,
    description: "Failed to create relationship fact",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async relateFacts(
    @User() user: AuthenticatedRequest["user"],
    @Body()
    body: {
      lh_object_uid: number;
      rel_type_uid: number;
      rh_object_uid: number;
      [key: string]: any;
    },
  ) {
    try {
      if (!body.lh_object_uid || !body.rel_type_uid || !body.rh_object_uid) {
        throw new BadRequestException(
          "lh_object_uid, rel_type_uid, and rh_object_uid are required",
        );
      }

      // Describe the caller BEFORE destructuring so the author and
      // collection it fills are included in additionalFields (#1102).
      describeFactCreateForRest(body, user);

      const {
        lh_object_uid,
        rel_type_uid,
        rh_object_uid,
        ...additionalFields
      } = body;

      const result = await this.archivistClient
        .relateByTriple(lh_object_uid, rel_type_uid, rh_object_uid, {
          ...additionalFields,
          callerScope: toDeleteScope(user),
        })
        .catch(rethrowDenial);

      // Extract the actual fact from Archivist's wrapped response
      return {
        success: true,
        fact: result.fact,
      };
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      return {
        success: false,
        error: error.message || "Failed to create relationship fact",
      };
    }
  }

  @Patch(":uid")
  @ApiOperation({
    summary: "Update metadata on an existing fact",
    description:
      "Partial update of a fact's descriptive metadata (full_definition, " +
      "partial_definition, remarks). The fact's triple, roles, and collection " +
      "are never touched — REST parity for the metadata-only subset of the " +
      "fact:update WebSocket action. Only a fact in a collection you may " +
      "write (your default or one you own) can be changed; global facts and " +
      "other collections are for admins (#1051).",
  })
  @ApiBearerAuth()
  @ApiParam({ name: "uid", description: "fact_uid of the fact to update" })
  @ApiBody({
    description: "Metadata fields to update (at least one required)",
    schema: {
      type: "object",
      properties: {
        full_definition: { type: "string" },
        partial_definition: { type: "string" },
        remarks: { type: "string" },
      },
    },
  })
  @ApiResponse({ status: 200, description: "Fact metadata updated" })
  @ApiResponse({ status: 400, description: "No updatable fields provided" })
  @ApiResponse({ status: 403, description: "Write access denied" })
  @ApiResponse({ status: 404, description: "Fact not found" })
  @UseInterceptors(CollectionScopeInterceptor)
  async updateFactMetadata(
    @User() user: AuthenticatedRequest["user"],
    @Param("uid", ParseIntPipe) uid: number,
    @Body()
    body: {
      full_definition?: string;
      partial_definition?: string;
      remarks?: string;
    },
  ) {
    try {
      const metadata: Record<string, string> = {};
      for (const key of [
        "full_definition",
        "partial_definition",
        "remarks",
      ] as const) {
        if (body?.[key] !== undefined) {
          metadata[key] = body[key];
        }
      }
      if (Object.keys(metadata).length === 0) {
        throw new BadRequestException(
          "At least one of full_definition, partial_definition, remarks is required",
        );
      }

      // Collection-scoped read: a fact outside the caller's visible
      // collections is indistinguishable from a nonexistent one. On a miss
      // the socket client resolves the {success, data: null} envelope itself
      // (truthy!), so presence must be tested via fact_uid, not truthiness.
      const visibleCollections = user?.visibleCollections || [];
      const existingFact = await this.archivistClient.getFact(
        uid,
        visibleCollections,
      );
      if (!existingFact?.fact_uid) {
        throw new NotFoundException(`Fact ${uid} not found`);
      }

      // Archivist decides from the session's description, on the fact's
      // stored collection (#1051): only the WHERE key and the metadata go,
      // so the fact stays in its collection.
      const result = await this.archivistClient
        .updateFact({ fact_uid: uid, ...metadata }, toDeleteScope(user ?? {}))
        .catch(rethrowDenial);

      return {
        success: true,
        fact: result?.updatedFact ?? null,
      };
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      return {
        success: false,
        error: error.message || "Failed to update fact metadata",
      };
    }
  }

  @Post("unrelate")
  @ApiOperation({
    summary: "Delete a relationship fact between two entities",
    description:
      "Removes a semantic relationship by deleting the fact with the specified triple. " +
      "Internally looks up the fact_uid from the triple and deletes it. When " +
      "several facts share the triple (duplicates, or a thing's names), nothing " +
      "is deleted: the answer lists them as `matches`, to delete by fact UID " +
      "(DELETE /fact/{uid}).",
  })
  @ApiBearerAuth()
  @ApiBody({
    description: "Relationship triple to delete",
    examples: {
      example1: {
        summary: "Remove classification",
        value: {
          lh_object_uid: 1000000022,
          rel_type_uid: 1225,
          rh_object_uid: 730044,
        },
      },
    },
    schema: {
      type: "object",
      required: ["lh_object_uid", "rel_type_uid", "rh_object_uid"],
      properties: {
        lh_object_uid: {
          type: "number",
          description: "UID of left-hand entity",
        },
        rel_type_uid: { type: "number", description: "UID of relation type" },
        rh_object_uid: {
          type: "number",
          description: "UID of right-hand entity",
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: "Relationship fact deleted successfully or not found",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean" },
        fact_uid: {
          type: "number",
          description: "UID of deleted fact (if found)",
        },
        message: { type: "string" },
        matches: {
          type: "array",
          description:
            "When several facts share the triple: each one's fact_uid and names",
          items: { type: "object" },
        },
      },
    },
  })
  @ApiResponse({ status: 400, description: "Invalid triple" })
  @ApiResponse({
    status: 500,
    description: "Failed to delete relationship fact",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async unrelateFacts(
    @User() user: AuthenticatedRequest["user"],
    @Body()
    body: {
      lh_object_uid: number;
      rel_type_uid: number;
      rh_object_uid: number;
    },
  ) {
    try {
      const { lh_object_uid, rel_type_uid, rh_object_uid } = body;

      if (!lh_object_uid || !rel_type_uid || !rh_object_uid) {
        throw new BadRequestException(
          "lh_object_uid, rel_type_uid, and rh_object_uid are required",
        );
      }

      // Not-found (including a fact the caller can't see) stays a 200 with
      // success:false; a denial becomes a 403 with the generic message.
      const result = await this.archivistClient
        .unrelateByTriple(
          lh_object_uid,
          rel_type_uid,
          rh_object_uid,
          toDeleteScope(user ?? {}),
        )
        .catch(rethrowDenial);

      return result;
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      return {
        success: false,
        error: error.message || "Failed to delete relationship fact",
      };
    }
  }

  @Delete(":uid")
  @ApiOperation({
    summary: "Delete one fact by its fact UID",
    description:
      "Deletes exactly the fact named, e.g. one of several facts that share a " +
      "triple (#810). Archivist decides: the caller may delete only where they " +
      "may write, a fact they can't see answers like a missing one, and a " +
      "delete that would leave a thing without a supertype or classification " +
      'while other facts mention it, cut a thing off from "anything" ' +
      "(#1073), or unlink a value still in use, is refused (success: false " +
      "with the reason).",
  })
  @ApiBearerAuth()
  @ApiParam({ name: "uid", description: "fact_uid of the fact to delete" })
  @ApiResponse({
    status: 200,
    description: "Fact deleted, or refused with the reason",
  })
  @ApiResponse({ status: 403, description: "Delete access denied" })
  @ApiResponse({ status: 404, description: "Fact not found" })
  @UseInterceptors(CollectionScopeInterceptor)
  async deleteFact(
    @User() user: AuthenticatedRequest["user"],
    @Param("uid", ParseIntPipe) uid: number,
  ) {
    try {
      const result = await this.archivistClient
        .deleteFact(uid, toDeleteScope(user ?? {}))
        .catch(rethrowDenial);
      // Archivist answers `success: false` for a fact that is missing or
      // that the caller can't see, alike (#1045).
      if (!result?.success) {
        throw new NotFoundException(`Fact ${uid} not found`);
      }
      return { success: true, fact_uid: uid };
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      return {
        success: false,
        error: error.message || "Failed to delete fact",
      };
    }
  }
}
