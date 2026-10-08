import { Module } from "@nestjs/common";
import { AuthGuard } from "./guards/auth.guard";
import { CollectionScopeInterceptor } from "./interceptors/collection-scope.interceptor";
import { AuthMiddleware } from "./middleware/auth.middleware";
import { CollectionScopeService } from "./services/collection-scope.service";
import { CollectionsService } from "./services/collections.service";
import { ScopedTokenService } from "./services/scoped-token.service";
import { RestClientsModule } from "./services/rest-clients.module";
import { WebSocketClientsModule } from "./services/websocket-clients.module";

@Module({
  imports: [RestClientsModule, WebSocketClientsModule],
  providers: [
    AuthGuard,
    AuthMiddleware,
    CollectionScopeService,
    CollectionsService,
    CollectionScopeInterceptor,
    ScopedTokenService,
  ],
  exports: [
    AuthGuard,
    AuthMiddleware,
    CollectionScopeService,
    CollectionsService,
    CollectionScopeInterceptor,
    ScopedTokenService,
    RestClientsModule,
    WebSocketClientsModule,
  ],
})
export class SharedModule {}
