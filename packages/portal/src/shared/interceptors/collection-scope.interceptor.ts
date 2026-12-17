import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  UnauthorizedException,
} from "@nestjs/common";
import { Observable } from "rxjs";
import { AuthenticatedRequest } from "../middleware/auth.middleware";
import { CollectionScopeService } from "../services/collection-scope.service";

@Injectable()
export class CollectionScopeInterceptor implements NestInterceptor {
  constructor(
    private readonly collectionScopeService: CollectionScopeService,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const jwt = request.user?.jwt;

    if (!jwt) {
      throw new UnauthorizedException("Authenticated JWT is required");
    }

    const scope = await this.collectionScopeService.resolveForJwt(jwt);
    const { visibleCollections, defaultCollectionId, ownedCollections } = scope;

    request.user = {
      ...request.user,
      visibleCollections,
      defaultCollectionId,
      ownedCollections,
      // The person (#1454): an srt_ token's validation carries none, so
      // take the one its user's settings name, else keep the token's (the
      // guard has kept it only if it is UID text, #32)
      personUid: scope.personUid ?? request.user?.personUid ?? null,
    };

    return next.handle();
  }
}
