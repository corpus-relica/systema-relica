import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  ParseIntPipe,
  UseInterceptors,
  HttpException,
  HttpStatus,
  ForbiddenException,
} from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiBody,
  ApiQuery,
} from "@nestjs/swagger";
import { MethodService } from "./method.service";
import {
  InvokeMethodDto,
  DefineMethodDto,
  UpdateMethodDefinitionDto,
} from "./dto/method.dto";
import { User } from "../shared/decorators/user.decorator";
import { CollectionScopeInterceptor } from "../shared/interceptors/collection-scope.interceptor";
import {
  ownedBesidesDefault,
  rethrowDenial,
  toDeleteScope,
} from "../shared/services/collection-scope.service";
import { AuthenticatedRequest } from "../shared/middleware/auth.middleware";
import {
  ADMIN_REQUIRED_MESSAGE,
  MethodCommitScriptInputSchema,
  MethodDryRunScriptInputSchema,
} from "@relica/websocket-contracts";

/**
 * Method definitions are global (the registry ignores collections), so only
 * an admin may define, update or remove one (#1326), as `admin.controller.ts`
 * guards its routes. Archivist checks the same rule on the caller description.
 * Viewfinder's Methods page hides New, Save and Delete from non-admins to match.
 */
function requireAdmin(user: AuthenticatedRequest["user"] | undefined) {
  if (user?.isAdmin !== true) {
    throw new ForbiddenException(ADMIN_REQUIRED_MESSAGE);
  }
}

@ApiTags("Method")
@Controller("method")
export class MethodController {
  constructor(private readonly methodService: MethodService) {}

  @Get("all")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "List all method definitions in the graph",
  })
  @ApiResponse({
    status: 200,
    description: "All method definitions returned successfully",
  })
  @ApiResponse({ status: 401, description: "Unauthorized" })
  async listAllMethods() {
    try {
      const methods = await this.methodService.listAllMethods();
      return { success: true, data: { methods } };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new HttpException(
        { statusCode: HttpStatus.UNPROCESSABLE_ENTITY, message },
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
  }

  @Get("list/:uid")
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      "List all methods available on an entity, including inherited methods",
  })
  @ApiResponse({
    status: 200,
    description: "Method list returned successfully",
  })
  @ApiResponse({ status: 401, description: "Unauthorized" })
  @ApiQuery({
    name: "forIndividuals",
    required: false,
    description:
      "For a kind: list the methods its individuals have instead of the kind's own (#1304)",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async listMethods(
    @User() user: AuthenticatedRequest["user"],
    @Param("uid", ParseIntPipe) uid: number,
    @Query("forIndividuals") forIndividuals?: string,
  ) {
    const visibleCollections = user?.visibleCollections || [];
    try {
      // Archivist answers `{ entityUid, methods }`; pass on only the list,
      // or it ends up at data.methods.methods (#1300).
      const { methods } = await this.methodService.listMethods(
        uid,
        visibleCollections,
        forIndividuals === "true",
      );
      return { success: true, data: { entityUid: uid, methods } };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new HttpException(
        {
          statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
          message,
          entityUid: uid,
        },
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
  }

  @Post("invoke")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Invoke a method on an entity" })
  @ApiBody({ type: InvokeMethodDto })
  @ApiResponse({ status: 201, description: "Method invoked successfully" })
  @ApiResponse({ status: 401, description: "Unauthorized" })
  @ApiResponse({
    status: 422,
    description:
      "Method invocation failed, nothing written: bad params, unknown method, an interpreter error, or Submit's check refusing what it would write (#1266; the message lists the refused facts' reasons, one per line). Response body carries the message.",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async invokeMethod(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: InvokeMethodDto,
  ) {
    const visibleCollections = user?.visibleCollections || [];
    const defaultCollectionId = user?.defaultCollectionId ?? null;
    try {
      // Archivist's denials (a write or delete the caller may not make,
      // #1045/#1102) answer 403, not 422.
      return await this.methodService
        .invokeMethod(
          body.entityUid,
          body.methodName,
          body.params ?? {},
          visibleCollections,
          defaultCollectionId,
          body.collectionUid,
          user?.isAdmin === true,
          ownedBesidesDefault(user ?? {}),
        )
        .catch(rethrowDenial);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new HttpException(
        {
          statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
          message,
          entityUid: body.entityUid,
          methodName: body.methodName,
        },
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
  }

  @Post("dry-run")
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      "Dry-run a method invocation — execute and return results without persisting",
  })
  @ApiBody({ type: InvokeMethodDto })
  @ApiResponse({
    status: 201,
    description:
      "Dry-run results (no facts persisted): wouldCreate, wouldDelete, returnMap, " +
      "and validation, what Submit would say about wouldCreate (#1265, report only)",
  })
  @ApiResponse({
    status: 422,
    description: "Method invocation failed during dry-run",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async dryRunMethod(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: InvokeMethodDto,
  ) {
    const visibleCollections = user?.visibleCollections || [];
    const defaultCollectionId = user?.defaultCollectionId ?? null;
    try {
      const result = await this.methodService
        .dryRunInvokeMethod(
          body.entityUid,
          body.methodName,
          body.params ?? {},
          visibleCollections,
          defaultCollectionId,
          body.collectionUid,
          (body as any).dsl,
          user?.isAdmin === true,
          ownedBesidesDefault(user ?? {}),
        )
        .catch(rethrowDenial);
      return { success: true, data: result };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new HttpException(
        {
          statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
          message,
          entityUid: body.entityUid,
          methodName: body.methodName,
        },
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
  }

  @Post("dry-run-script")
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      "Dry-run a list of method calls as one run (#1264), without persisting",
    description:
      "Body: { steps: [{ let?, target, method, args? }], collectionUid? }. " +
      "`$name` / `$name.key` in target or args stand for an earlier step's " +
      "return values. A step that fails stops the run and is part of the " +
      "answer (ok: false, failedStep), still a success status (201, as for every POST here). " +
      "`validation` is what Submit would say about the totals' wouldCreate (#1265, report only).",
  })
  @ApiBody({
    schema: {
      type: "object",
      required: ["steps"],
      properties: {
        steps: { type: "array", maxItems: 500, items: { type: "object" } },
        collectionUid: { type: "number" },
      },
    },
  })
  @ApiResponse({
    status: 201,
    description:
      "Per-step and total results (no facts persisted); ok is false when a step failed",
  })
  @ApiResponse({ status: 400, description: "Malformed script" })
  @ApiResponse({ status: 403, description: "Caller may not write here" })
  @ApiResponse({
    status: 422,
    description:
      "Script refused before running (e.g. a reference to a later step)",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async dryRunMethodScript(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: unknown,
  ) {
    const parsed = MethodDryRunScriptInputSchema.safeParse(body);
    if (!parsed.success) {
      throw new HttpException(
        {
          statusCode: HttpStatus.BAD_REQUEST,
          message: parsed.error.issues
            .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
            .join("; "),
        },
        HttpStatus.BAD_REQUEST,
      );
    }
    try {
      const result = await this.methodService
        .dryRunMethodScript({
          steps: parsed.data.steps,
          collectionUid: parsed.data.collectionUid,
          visibleCollections: user?.visibleCollections || [],
          defaultCollectionId: user?.defaultCollectionId ?? null,
          ownedCollections: ownedBesidesDefault(user ?? {}),
          isAdmin: user?.isAdmin === true,
        })
        .catch(rethrowDenial);
      return { success: true, data: result };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new HttpException(
        { statusCode: HttpStatus.UNPROCESSABLE_ENTITY, message },
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
  }

  @Post("commit-script")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Commit a dry-run method script, all or nothing (#1276)",
    description:
      "Body: the script that was dry-run and the `key` its dry run answered: " +
      "{ steps, collectionUid?, key }. The steps run again in one transaction, " +
      "which commits only if every step runs, they write what the dry run " +
      "showed (same key) and Submit's check accepts it. The answer's " +
      "`outcome` says what happened, always with a success status (201): " +
      "`committed` (with the facts written), `refused` (nothing was written; " +
      "`reason` failed-step, changed, invalid, timeout or busy: one script " +
      "commit runs at a time) or `uncertain` (it " +
      "may or may not have been written: check the graph before committing " +
      "again, or every new thing is made twice).",
  })
  @ApiBody({
    schema: {
      type: "object",
      required: ["steps", "key"],
      properties: {
        steps: { type: "array", maxItems: 500, items: { type: "object" } },
        collectionUid: { type: "number" },
        key: { type: "string" },
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: "data.outcome: committed, refused or uncertain",
  })
  @ApiResponse({ status: 400, description: "Malformed script or no key" })
  @ApiResponse({ status: 403, description: "Caller may not write here" })
  @ApiResponse({
    status: 422,
    description:
      "Script refused before running (e.g. a reference to a later step), or Archivist unreachable",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async commitMethodScript(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: unknown,
  ) {
    const parsed = MethodCommitScriptInputSchema.safeParse(body);
    if (!parsed.success) {
      throw new HttpException(
        {
          statusCode: HttpStatus.BAD_REQUEST,
          message: parsed.error.issues
            .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
            .join("; "),
        },
        HttpStatus.BAD_REQUEST,
      );
    }
    try {
      const result = await this.methodService
        .commitMethodScript({
          steps: parsed.data.steps,
          collectionUid: parsed.data.collectionUid,
          key: parsed.data.key,
          visibleCollections: user?.visibleCollections || [],
          defaultCollectionId: user?.defaultCollectionId ?? null,
          ownedCollections: ownedBesidesDefault(user ?? {}),
          isAdmin: user?.isAdmin === true,
        })
        .catch(rethrowDenial);
      return { success: true, data: result };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new HttpException(
        { statusCode: HttpStatus.UNPROCESSABLE_ENTITY, message },
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
  }

  @Post("define")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Define a new method on a kind" })
  @ApiBody({ type: DefineMethodDto })
  @ApiResponse({ status: 201, description: "Method defined successfully" })
  @ApiResponse({ status: 403, description: "Admin access required" })
  @ApiResponse({ status: 422, description: "Invalid DSL or definition" })
  @UseInterceptors(CollectionScopeInterceptor)
  async defineMethod(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: DefineMethodDto,
  ) {
    requireAdmin(user);
    try {
      const result = await this.methodService
        .defineMethod(
          {
            name: body.name,
            kindUid: body.kindUid,
            params: body.params,
            dsl: body.dsl,
            returns: body.returns,
            description: body.description,
            isStatic: body.isStatic,
          },
          toDeleteScope(user ?? {}),
        )
        .catch(rethrowDenial);
      return { success: true, data: result };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new HttpException(
        { statusCode: HttpStatus.UNPROCESSABLE_ENTITY, message },
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
  }

  @Patch(":uid")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Update an existing method definition" })
  @ApiBody({ type: UpdateMethodDefinitionDto })
  @ApiResponse({ status: 200, description: "Method definition updated" })
  @ApiResponse({ status: 403, description: "Admin access required" })
  @ApiResponse({ status: 422, description: "Invalid update or system method" })
  @UseInterceptors(CollectionScopeInterceptor)
  async updateMethodDefinition(
    @User() user: AuthenticatedRequest["user"],
    @Param("uid", ParseIntPipe) uid: number,
    @Body() body: UpdateMethodDefinitionDto,
  ) {
    requireAdmin(user);
    try {
      const result = await this.methodService
        .updateMethodDefinition(
          uid,
          {
            dsl: body.dsl,
            params: body.params,
            returns: body.returns,
            description: body.description,
          },
          toDeleteScope(user ?? {}),
        )
        .catch(rethrowDenial);
      return { success: true, data: result };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new HttpException(
        { statusCode: HttpStatus.UNPROCESSABLE_ENTITY, message },
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
  }

  @Delete(":uid")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Remove a non-system method definition" })
  @ApiResponse({ status: 200, description: "Method definition removed" })
  @ApiResponse({
    status: 403,
    description: "Admin access required, or the delete is denied",
  })
  @ApiResponse({ status: 422, description: "Cannot remove system method" })
  @UseInterceptors(CollectionScopeInterceptor)
  async removeMethodDefinition(
    @User() user: AuthenticatedRequest["user"],
    @Param("uid", ParseIntPipe) uid: number,
  ) {
    requireAdmin(user);
    try {
      const result = await this.methodService
        .removeMethodDefinition(uid, toDeleteScope(user ?? {}))
        .catch(rethrowDenial);
      return { success: true, data: result };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new HttpException(
        { statusCode: HttpStatus.UNPROCESSABLE_ENTITY, message },
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
  }
}
