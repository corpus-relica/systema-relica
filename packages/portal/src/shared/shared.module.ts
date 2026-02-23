import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AuthGuard } from "./guards/auth.guard";
import { CollectionScopeInterceptor } from "./interceptors/collection-scope.interceptor";
import { AuthMiddleware } from "./middleware/auth.middleware";
import { CollectionScopeService } from "./services/collection-scope.service";
import { ScopedTokenService } from "./services/scoped-token.service";
import { RestClientsModule } from "./services/rest-clients.module";
import { WebSocketClientsModule } from "./services/websocket-clients.module";

@Module({
  imports: [
    RestClientsModule,
    WebSocketClientsModule,
    JwtModule.register({
      secret:
        process.env.JWT_SECRET ||
        "development-secret-change-in-production",
      signOptions: {
        expiresIn: process.env.ACCESS_TOKEN_TTL || "15m",
      },
    }),
  ],
  providers: [
    AuthGuard,
    AuthMiddleware,
    CollectionScopeService,
    CollectionScopeInterceptor,
    ScopedTokenService,
  ],
  exports: [
    AuthGuard,
    AuthMiddleware,
    CollectionScopeService,
    CollectionScopeInterceptor,
    ScopedTokenService,
    RestClientsModule,
    WebSocketClientsModule,
  ],
})
export class SharedModule {}
