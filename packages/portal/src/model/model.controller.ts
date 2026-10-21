import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Post,
  Param,
  ParseIntPipe,
  UseInterceptors,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
  ApiBody,
} from "@nestjs/swagger";
import { isTempUid } from "@relica/types";
import { User } from "../shared/decorators/user.decorator";
import { CollectionScopeInterceptor } from "../shared/interceptors/collection-scope.interceptor";
import {
  describeFactCreateForRest,
  describeFactUpdate,
  rethrowDenial,
  toDeleteScope,
} from "../shared/services/collection-scope.service";
import { AuthenticatedRequest } from "../shared/middleware/auth.middleware";
import { ModelService } from "./model.service";

@ApiTags("Model")
@Controller("model")
export class ModelController {
  constructor(private readonly modelService: ModelService) {}

  @Get(":uid")
  @ApiOperation({
    summary: "Retrieve semantic model for any entity",
    description:
      "Returns the semantic model for any entity by UID. Automatically determines the entity type and returns the appropriate model structure.",
  })
  @ApiBearerAuth()
  @ApiParam({
    name: "uid",
    description: "UID of the entity to retrieve model for",
    type: "number",
  })
  @ApiResponse({
    status: 200,
    description: "Model information retrieved successfully",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean" },
        model: {
          type: "object",
          description: "Semantic model for the entity",
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: "Invalid UID parameter",
  })
  @ApiResponse({
    status: 404,
    description: "Entity not found",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async getModel(
    @User() user: AuthenticatedRequest["user"],
    @Param("uid", ParseIntPipe) uid: number,
  ) {
    try {
      if (!uid || uid <= 0) {
        throw new BadRequestException("Valid UID parameter is required");
      }

      console.log(
        `Retrieving model for UID: ${uid}, user:`,
        user?.userId || "anonymous",
      );
      const visibleCollections = user?.visibleCollections || [];
      const modelResponse = await this.modelService.getModel(
        uid,
        visibleCollections,
      );

      const model = modelResponse.model;

      return {
        success: true,
        model,
      };
    } catch (error) {
      console.error(`Error retrieving model for UID ${uid}:`, error);

      if (error instanceof BadRequestException) {
        throw error;
      }

      return {
        success: false,
        error: error.message || "Failed to retrieve model",
        model: null,
      };
    }
  }

  @Get("kind/:uid")
  @ApiOperation({
    summary: "Retrieve semantic model for a kind",
    description:
      "Returns the semantic model for a specific kind entity, including its properties, relationships, and hierarchical information.",
  })
  @ApiBearerAuth()
  @ApiParam({
    name: "uid",
    description: "UID of the kind entity",
    type: "number",
  })
  @ApiResponse({
    status: 200,
    description: "Kind model retrieved successfully",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean" },
        model: {
          type: "object",
          description: "Semantic model for the kind entity",
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: "Invalid UID parameter",
  })
  @ApiResponse({
    status: 404,
    description: "Kind not found",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async getKindModel(
    @User() user: AuthenticatedRequest["user"],
    @Param("uid", ParseIntPipe) uid: number,
  ) {
    try {
      if (!uid || uid <= 0) {
        throw new BadRequestException("Valid UID parameter is required");
      }

      console.log(
        `Retrieving kind model for UID: ${uid}, user:`,
        user?.userId || "anonymous",
      );
      const visibleCollections = user?.visibleCollections || [];
      const kindModelResponse = await this.modelService.getKindModel(
        uid,
        visibleCollections,
      );

      const model = kindModelResponse.kind;

      return {
        success: true,
        model,
      };
    } catch (error) {
      console.error(`Error retrieving kind model for UID ${uid}:`, error);

      if (error instanceof BadRequestException) {
        throw error;
      }

      return {
        success: false,
        error: error.message || "Failed to retrieve kind model",
        model: null,
      };
    }
  }

  @Get("individual/:uid")
  @ApiOperation({
    summary: "Retrieve semantic model for an individual",
    description:
      "Returns the semantic model for a specific individual entity, including its properties, classifications, and relationships.",
  })
  @ApiBearerAuth()
  @ApiParam({
    name: "uid",
    description: "UID of the individual entity",
    type: "number",
  })
  @ApiResponse({
    status: 200,
    description: "Individual model retrieved successfully",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean" },
        model: {
          type: "object",
          description: "Semantic model for the individual entity",
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: "Invalid UID parameter",
  })
  @ApiResponse({
    status: 404,
    description: "Individual not found",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async getIndividualModel(
    @User() user: AuthenticatedRequest["user"],
    @Param("uid", ParseIntPipe) uid: number,
  ) {
    try {
      if (!uid || uid <= 0) {
        throw new BadRequestException("Valid UID parameter is required");
      }

      console.log(
        `Retrieving individual model for UID: ${uid}, user:`,
        user?.userId || "anonymous",
      );
      const visibleCollections = user?.visibleCollections || [];
      const individualModelResponse =
        await this.modelService.getIndividualModel(uid, visibleCollections);

      const model = individualModelResponse.individual;

      return {
        success: true,
        model,
      };
    } catch (error) {
      console.error(`Error retrieving individual model for UID ${uid}:`, error);

      if (error instanceof BadRequestException) {
        throw error;
      }

      return {
        success: false,
        error: error.message || "Failed to retrieve individual model",
        model: null,
      };
    }
  }

  @Get("kinds/classified-as/:uid")
  @ApiOperation({
    summary: "Retrieve all models classified under a kind",
    description:
      "Returns semantic models for all individual entities that are classified under the specified kind, including recursive sub-classifications. Useful for retrieving all instances of a particular type.",
  })
  @ApiBearerAuth()
  @ApiParam({
    name: "uid",
    description: "UID of the kind to retrieve classified models for",
    type: "number",
  })
  @ApiResponse({
    status: 200,
    description: "Classified models retrieved successfully",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean" },
        models: {
          type: "array",
          items: { type: "object" },
          description:
            "Array of semantic models for entities classified under this kind",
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
  async getClassifiedModels(
    @User() user: AuthenticatedRequest["user"],
    @Param("uid", ParseIntPipe) uid: number,
  ) {
    try {
      if (!uid || uid <= 0) {
        throw new BadRequestException("Valid UID parameter is required");
      }

      console.log(
        `Retrieving classified models for kind ${uid}, user:`,
        user?.userId || "anonymous",
      );

      const visibleCollections = user?.visibleCollections || [];
      const result = await this.modelService.getClassifiedModels(
        uid,
        visibleCollections,
      );

      return {
        success: true,
        models: result.models || [],
      };
    } catch (error) {
      console.error(
        `Error retrieving classified models for kind ${uid}:`,
        error,
      );

      if (error instanceof BadRequestException) {
        throw error;
      }

      return {
        success: false,
        error: error.message || "Failed to retrieve classified models",
        models: [],
      };
    }
  }

  @Get("individual/location-in-time/:uid")
  @ApiOperation({
    summary: "Retrieve temporal model for an individual entity",
    description:
      "Returns the location-in-time semantic model for individual temporal entities. Automatically determines if the entity represents a point-in-time (with timestamp) or period-in-time (with start/end points) and returns the appropriate temporal model structure.",
  })
  @ApiBearerAuth()
  @ApiParam({
    name: "uid",
    description: "UID of the individual temporal entity",
    type: "number",
  })
  @ApiResponse({
    status: 200,
    description: "Temporal model retrieved successfully",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean" },
        model: {
          type: "object",
          description:
            "Temporal semantic model (point-in-time or period-in-time)",
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: "Invalid UID parameter",
  })
  @ApiResponse({
    status: 404,
    description: "Entity not found or not classified as temporal",
  })
  @ApiResponse({
    status: 500,
    description: "Internal server error",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async getLocationInTimeModel(
    @User() user: AuthenticatedRequest["user"],
    @Param("uid", ParseIntPipe) uid: number,
  ) {
    try {
      if (!uid || uid <= 0) {
        throw new BadRequestException("Valid UID parameter is required");
      }

      console.log(
        `Retrieving temporal model for individual ${uid}, user:`,
        user?.userId || "anonymous",
      );

      const visibleCollections = user?.visibleCollections || [];
      const result = await this.modelService.getLocationInTimeModel(
        uid,
        visibleCollections,
      );

      return {
        success: true,
        model: result.model || null,
      };
    } catch (error) {
      console.error(
        `Error retrieving temporal model for individual ${uid}:`,
        error,
      );

      if (error instanceof BadRequestException) {
        throw error;
      }

      // Check if this is a classification error (entity not temporal)
      if (error.message && error.message.includes("not classified as")) {
        return {
          success: false,
          error: "Entity is not classified as a temporal entity",
          model: null,
        };
      }

      return {
        success: false,
        error: error.message || "Failed to retrieve temporal model",
        model: null,
      };
    }
  }

  @Post("preview")
  @ApiOperation({
    summary: "Preview semantic model facts without persistence",
    description:
      "Generates and returns facts that would be created from the provided semantic model without persisting them to the database. Useful for validating model structure before actual creation.",
  })
  @ApiBearerAuth()
  @ApiResponse({
    status: 200,
    description: "Model preview generated successfully",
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
  async previewModel(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: { model: any },
  ) {
    // The writers name referenced entities from the caller's collections,
    // resolved from the token (#1103)
    const visibleCollections = user?.visibleCollections || [];
    if (visibleCollections.length === 0) {
      throw new ForbiddenException(
        "No visible collections resolved for this session",
      );
    }

    try {
      console.log("PRVIEW MODEL REQUEST RECEIVED:", body);
      const model = body?.model;
      if (!model || typeof model !== "object") {
        throw new BadRequestException("Valid model data is required");
      }

      console.log(`Previewing model for user:`, user?.userId || "anonymous");

      const result = await this.modelService.previewModel(
        model,
        visibleCollections,
      );

      // return {
      //   success: true,
      //   facts: result.facts || [],
      //   summary: result.summary || null,
      // };
      return result.preview;
    } catch (error) {
      console.error(`Error previewing model:`, JSON.stringify(error, null, 2));

      if (error instanceof BadRequestException) {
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

  @Post("submit")
  @ApiOperation({
    summary: "Preview, check and write one modelling payload (#1261)",
    description:
      "Takes the same body as POST /model/preview, plus an optional `previewKey` (the preview's `key`). Clarity2 previews the payload again and refuses, writing nothing, when the payload's checks fail, there is nothing to write, Archivist's dry run rejects a fact, or the facts changed since the preview whose key was sent. Otherwise the facts are written as one batch, authored by the session's username. Every outcome answers 201 with `outcome`: `written` (the preview, the written facts and `factIds`), `refused` (`reasons`), or `uncertain` (the write may have happened: look the new things up before submitting again). Read `outcome`, not the status.",
  })
  @ApiBearerAuth()
  @ApiBody({
    schema: {
      type: "object",
      required: ["model"],
      properties: {
        model: {
          type: "object",
          description: "A modelling payload, with its modelType",
        },
        previewKey: {
          type: "string",
          description: "The key of the preview the caller reviewed",
        },
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: "Written, refused or uncertain (see `outcome`)",
  })
  @ApiResponse({ status: 400, description: "No model, or a bad previewKey" })
  @ApiResponse({ status: 401, description: "The session has no username" })
  @ApiResponse({
    status: 403,
    description:
      "No visible collections, or Archivist denies writing to the collection",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async submitModel(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: { model: any; previewKey?: string },
  ) {
    const visibleCollections = user?.visibleCollections || [];
    if (visibleCollections.length === 0) {
      throw new ForbiddenException(
        "No visible collections resolved for this session",
      );
    }
    const model = body?.model;
    if (!model || typeof model !== "object" || Array.isArray(model)) {
      throw new BadRequestException("Valid model data is required");
    }
    const previewKey = body?.previewKey;
    if (previewKey !== undefined && typeof previewKey !== "string") {
      throw new BadRequestException("previewKey must be a string");
    }

    // Described as any fact create (#1102): authored by the session's
    // username, written where the payload says, which must be a UID.
    const caller: Record<string, any> = {
      collection_uid: model.meta?.collection?.uid,
    };
    describeFactCreateForRest(caller, user);

    return this.modelService
      .submitModel({
        model,
        previewKey,
        visibleCollections,
        callerScope: toDeleteScope(user),
        author: caller.author,
      })
      .catch(rethrowDenial);
  }

  @Post("pull")
  @ApiOperation({
    summary: "Execute pull specification - Fetch entity with custom shape",
    description:
      "Retrieves an entity using a Pull specification to define the desired data shape. " +
      "Automatically includes _taxonomy field with the entity's type hierarchy.",
  })
  @ApiBearerAuth()
  @ApiBody({
    description: "Pull request with rootUid and spec",
    examples: {
      simpleExample: {
        summary: "Simple pull - just name (Meeting individual)",
        value: {
          rootUid: 1000000022,
          spec: {
            name: { _field: "lh_object_name" },
          },
        },
      },
      fullExample: {
        summary: "Full pull - name and classification (Meeting individual)",
        value: {
          rootUid: 1000000022,
          spec: {
            name: { _field: "lh_object_name" },
            kind: {
              _via: 1225,
              name: { _field: "rh_object_name" },
            },
          },
        },
      },
      physicalObjectExample: {
        summary: "Pull physical object kind",
        value: {
          rootUid: 730044,
          spec: {
            name: { _field: "lh_object_name" },
          },
        },
      },
    },
    schema: {
      type: "object",
      required: ["rootUid", "spec"],
      properties: {
        rootUid: {
          type: "number",
          description: "UID of the root entity to pull",
          example: 1000000022,
        },
        spec: {
          type: "object",
          description:
            "Pull specification defining the shape of data to retrieve",
          example: {
            name: { _field: "lh_object_name" },
            kind: { _via: 1225, name: { _field: "rh_object_name" } },
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description:
      "Pull executed successfully - Returns shaped object with _taxonomy",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean", example: true },
        result: {
          type: "object",
          description: "Shaped object matching the spec",
          properties: {
            _uid: { type: "number", example: 1000000022 },
            _taxonomy: {
              type: "array",
              items: { type: "number" },
              description:
                "Array of type UIDs from specific to general (e.g., [Meeting, Occurrence, ...])",
              example: [1000000022, 730000, 1],
            },
            name: {
              type: "object",
              properties: {
                _factUid: { type: "number" },
                value: { type: "string", example: "Team Standup" },
              },
            },
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: "Invalid payload - rootUid or spec missing/invalid",
  })
  @ApiResponse({ status: 500, description: "Failed to execute pull" })
  @UseInterceptors(CollectionScopeInterceptor)
  async executePull(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: { rootUid?: number; spec?: any },
  ) {
    const rootUid = body?.rootUid;
    const spec = body?.spec;

    if (typeof rootUid !== "number" || Number.isNaN(rootUid) || rootUid <= 0) {
      throw new BadRequestException("Valid numeric rootUid is required");
    }

    if (!spec || typeof spec !== "object") {
      throw new BadRequestException("Spec object is required");
    }

    const visibleCollections = user?.visibleCollections || [];
    const clarityResponse = await this.modelService.fetchPull(
      rootUid,
      spec,
      visibleCollections,
    );
    const result =
      clarityResponse?.data?.result ??
      clarityResponse?.result ??
      clarityResponse;

    return {
      success: true,
      result,
    };
  }

  @Post("scaffold")
  @ApiOperation({
    summary: "Scaffold facts from domain object",
    description:
      "Transforms a domain object into fact drafts using the Push API scaffold operation. Returns scaffolded facts WITHOUT persistence - useful for previewing transformations or preparing facts for batch operations.",
  })
  @ApiBearerAuth()
  @ApiBody({
    description: "Scaffold request with spec, payload, and optional options",
    examples: {
      simpleIndividual: {
        summary: "Create simple individual (Meeting)",
        value: {
          spec: {
            _kind: 730000,
            name: { _field: "lh_object_name" },
          },
          payload: {
            name: "Team Standup",
          },
        },
      },
      individualWithClassification: {
        summary: "Create individual with classification",
        value: {
          spec: {
            _kind: 730000,
            name: { _field: "lh_object_name" },
            kind: {
              _via: 1225,
              name: { _field: "rh_object_name" },
            },
          },
          payload: {
            name: "Project Kickoff",
            kind: { name: "Meeting" },
          },
        },
      },
      withOptions: {
        summary: "With collection context",
        value: {
          spec: {
            _kind: 730000,
            name: { _field: "lh_object_name" },
          },
          payload: {
            name: "Daily Sync",
          },
          options: {
            collectionUid: 500001,
            collectionName: "Project Meetings",
          },
        },
      },
    },
    schema: {
      type: "object",
      required: ["spec", "payload"],
      properties: {
        spec: {
          type: "object",
          description:
            "Push specification defining how to transform the payload into facts",
          properties: {
            _kind: {
              type: "number",
              description:
                "UID of the kind this individual belongs to (e.g., 730000 for occurrence)",
              example: 730000,
            },
            name: {
              type: "object",
              description: "Field mapping for the entity name",
              properties: {
                _field: { type: "string", example: "lh_object_name" },
              },
            },
          },
        },
        payload: {
          type: "object",
          description: "Domain object to transform into facts",
          properties: {
            name: {
              type: "string",
              description: "Name of the entity",
              example: "Team Standup",
            },
          },
        },
        options: {
          type: "object",
          description: "Optional configuration for scaffolding",
          properties: {
            collectionUid: {
              type: "number",
              description: "UID of collection to associate facts with",
            },
            collectionName: {
              type: "string",
              description: "Name of collection to associate facts with",
            },
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: "Facts scaffolded successfully",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean", example: true },
        drafts: {
          type: "array",
          items: {
            type: "object",
            properties: {
              lh_object_uid: { type: "number" },
              rel_type_uid: { type: "number" },
              rh_object_uid: { type: "number" },
              lh_object_name: { type: "string" },
              rel_type_name: { type: "string" },
              rh_object_name: { type: "string" },
            },
          },
          description: "Array of fact drafts ready for persistence",
        },
        summary: {
          type: "object",
          properties: {
            totalFacts: { type: "number" },
            newEntities: { type: "number" },
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: "Invalid payload - spec or payload missing/invalid",
  })
  @ApiResponse({ status: 500, description: "Failed to scaffold facts" })
  async scaffoldFacts(
    @Body() body: { spec?: any; payload?: any; options?: any },
  ) {
    const spec = body?.spec;
    const payload = body?.payload;
    const options = body?.options;

    if (!spec || typeof spec !== "object") {
      throw new BadRequestException("Spec object is required");
    }

    if (!payload || typeof payload !== "object") {
      throw new BadRequestException("Payload object is required");
    }

    const clarityResponse = await this.modelService.scaffoldFacts(
      spec,
      payload,
      options,
    );
    const result = clarityResponse?.data ?? clarityResponse;

    return {
      success: true,
      ...result,
    };
  }

  @Post("persist")
  @ApiOperation({
    summary: "Persist fact drafts to database",
    description:
      "Persists fact drafts (typically from scaffold operation) to the database using upsert logic. New facts (UIDs 1-99) are created, existing facts (UIDs 100+) are updated with only the provided fields. A draft the caller may not write (a create outside their collections, an update of a fact stored outside them, a move there) refuses the whole request before anything is written (#1102, #1051).",
  })
  @ApiBearerAuth()
  @ApiResponse({ status: 200, description: "Facts persisted successfully" })
  @ApiResponse({ status: 400, description: "Invalid payload" })
  @ApiResponse({ status: 403, description: "A draft may not be written" })
  @ApiResponse({ status: 500, description: "Failed to persist facts" })
  @UseInterceptors(CollectionScopeInterceptor)
  async persistFacts(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: { drafts: any[] },
  ) {
    const drafts = body?.drafts;

    if (!drafts || !Array.isArray(drafts)) {
      throw new BadRequestException("Drafts array is required");
    }

    if (drafts.length === 0) {
      throw new BadRequestException("Drafts array cannot be empty");
    }

    // Portal describes the caller and Archivist decides, creates (#1102) and
    // updates (#1051) alike, every draft before any is written.
    for (const draft of drafts) {
      if (!draft || typeof draft !== "object") {
        throw new BadRequestException("Each draft must be an object");
      }
      if (isTempUid(draft.fact_uid)) {
        describeFactCreateForRest(draft, user);
      } else {
        describeFactUpdate(draft);
      }
    }

    const clarityResponse = await this.modelService
      .persistDrafts(drafts, toDeleteScope(user))
      .catch(rethrowDenial);
    const result = clarityResponse?.data ?? clarityResponse;

    return {
      success: true,
      ...result,
    };
  }
}
