import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  ParseIntPipe,
  UseInterceptors,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiBody,
} from "@nestjs/swagger";
import { MethodService } from "./method.service";
import { InvokeMethodDto } from "./dto/method.dto";
import { User } from "../shared/decorators/user.decorator";
import { CollectionScopeInterceptor } from "../shared/interceptors/collection-scope.interceptor";
import { AuthenticatedRequest } from "../shared/middleware/auth.middleware";

@ApiTags("Method")
@Controller("method")
export class MethodController {
  constructor(private readonly methodService: MethodService) {}

  @Get("list/:uid")
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      "List all methods available on an entity, including inherited methods",
  })
  @ApiResponse({ status: 200, description: "Method list returned successfully" })
  @ApiResponse({ status: 401, description: "Unauthorized" })
  @UseInterceptors(CollectionScopeInterceptor)
  async listMethods(
    @User() user: AuthenticatedRequest["user"],
    @Param("uid", ParseIntPipe) uid: number,
  ) {
    const visibleCollections = user?.visibleCollections || [];
    try {
      const methods = await this.methodService.listMethods(
        uid,
        visibleCollections,
      );
      return { success: true, data: { entityUid: uid, methods } };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new HttpException(
        { statusCode: HttpStatus.UNPROCESSABLE_ENTITY, message, entityUid: uid },
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
  }

  @Post("invoke")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Invoke a method on an entity" })
  @ApiBody({ type: InvokeMethodDto })
  @ApiResponse({ status: 200, description: "Method invoked successfully" })
  @ApiResponse({ status: 401, description: "Unauthorized" })
  @ApiResponse({
    status: 422,
    description:
      "Method invocation failed (bad params, unknown method, interpreter error). Response body carries the interpreter error message.",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async invokeMethod(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: InvokeMethodDto,
  ) {
    const visibleCollections = user?.visibleCollections || [];
    const defaultCollectionId = user?.defaultCollectionId ?? null;
    try {
      return await this.methodService.invokeMethod(
        body.entityUid,
        body.methodName,
        body.params ?? {},
        visibleCollections,
        defaultCollectionId,
        body.collectionUid,
      );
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
}
