import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { PortalGateway } from "./gateways/portal.gateway";
import { SharedModule } from "./shared/shared.module";
import { AdminModule } from "./admin/admin.module";
import { AuthModule } from "./auth/auth.module";
import { EntitiesModule } from "./entities/entities.module";
import { EnvironmentModule } from "./environment/environment.module";
import { FactsModule } from "./facts/facts.module";
import { KindsModule } from "./kinds/kinds.module";
import { ModelModule } from "./model/model.module";
import { PrismModule } from "./prism/prism.module";
import { QueryModule } from "./query/query.module";
import { SearchModule } from "./search/search.module";
import { SystemModule } from "./system/system.module";
import { MethodModule } from "./method/method.module";
import { CollectionsModule } from "./collections/collections.module";
import { TokensModule } from "./tokens/tokens.module";
import { UserSettingsModule } from "./user-settings/user-settings.module";
import { AuthGuard } from "./shared/guards/auth.guard";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ["../../.env", "../../.env.local"],
    }),
    SharedModule,
    AdminModule,
    AuthModule,
    CollectionsModule,
    EntitiesModule,
    EnvironmentModule,
    FactsModule,
    KindsModule,
    MethodModule,
    ModelModule,
    PrismModule,
    QueryModule,
    SearchModule,
    SystemModule,
    TokensModule,
    UserSettingsModule,
  ],
  providers: [
    PortalGateway,
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
  ],
})
export class AppModule {}
