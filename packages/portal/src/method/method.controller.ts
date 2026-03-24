import {
  Controller,
  Post,
  Body,
  UseInterceptors,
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

  @Post("invoke")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Invoke a method on an entity" })
  @ApiBody({ type: InvokeMethodDto })
  @ApiResponse({ status: 200, description: "Method invoked successfully" })
  @ApiResponse({ status: 401, description: "Unauthorized" })
  @UseInterceptors(CollectionScopeInterceptor)
  async invokeMethod(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: InvokeMethodDto,
  ) {
    const visibleCollections = user?.visibleCollections || [];
    const defaultCollectionId = user?.defaultCollectionId ?? null;
    return this.methodService.invokeMethod(
      body.entityUid,
      body.methodName,
      body.params ?? {},
      visibleCollections,
      defaultCollectionId,
      body.collectionUid,
    );
  }
}
