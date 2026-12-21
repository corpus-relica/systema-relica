import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { UsersModule } from "../users/users.module";
import { TokensModule } from "../tokens/tokens.module";
import { JwtModule } from "@nestjs/jwt";
import { jwtConstants, tokenConfig } from "./constants";
import { APP_GUARD } from "@nestjs/core";
import { AuthGuard } from "./auth.guard";
import { InternalServiceGuard } from "./internal-service.guard";
import { ConfigModule } from "@nestjs/config";
import { TypeOrmModule } from "@nestjs/typeorm";
import { RefreshToken } from "../entities/refresh-token.entity";
import { LoginThrottle } from "./login-throttle";

@Module({
  imports: [
    ConfigModule,
    UsersModule,
    TokensModule,
    TypeOrmModule.forFeature([RefreshToken]),
    JwtModule.register({
      global: true,
      secret: jwtConstants.secret,
      signOptions: { expiresIn: tokenConfig.accessTokenExpiresIn },
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    InternalServiceGuard,
    { provide: LoginThrottle, useFactory: () => new LoginThrottle() },
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
  ],
  exports: [AuthService, LoginThrottle],
})
export class AuthModule {}
