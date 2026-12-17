import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { TypeOrmModule } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { AuthModule } from "./auth/auth.module";
import { UsersModule } from "./users/users.module";
import { TokensModule } from "./tokens/tokens.module";
import { UserSettingsModule } from "./user-settings/user-settings.module";
import { User } from "./entities/user.entity";
import { AccessToken } from "./entities/access-token.entity";
import { RefreshToken } from "./entities/refresh-token.entity";
import { UserSettings } from "./entities/user-settings.entity";
import {
  assertUidColumnsAreText,
  UidColumnsNotTextError,
  type DatabaseAddress,
} from "./database/text-uid-columns";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ["../../.env", "../../.env.local"],
    }),
    TypeOrmModule.forRootAsync({
      useFactory: () => ({
        type: "postgres" as const,
        host: process.env.POSTGRES_HOST || "localhost",
        port: parseInt(process.env.POSTGRES_PORT, 10) || 5432,
        username: process.env.POSTGRES_USER || "postgres",
        password: process.env.POSTGRES_PASSWORD || "password",
        database: process.env.POSTGRES_DB || "postgres",
        entities: [User, AccessToken, RefreshToken, UserSettings],
        synchronize: true, // Disable in production
        logging: process.env.NODE_ENV === "development",
        // A database whose UID columns aren't text stays that way however
        // often it is asked, so don't retry that one.
        toRetry: (error: unknown) => !(error instanceof UidColumnsNotTextError),
      }),
      // Before TypeORM connects, and so before `synchronize` changes
      // anything: refuse a database that still holds UIDs as whole numbers
      // (#29, database/text-uid-columns.ts).
      dataSourceFactory: async (options) => {
        await assertUidColumnsAreText(options as DatabaseAddress);
        return new DataSource(options);
      },
    }),
    AuthModule,
    UsersModule,
    TokensModule,
    UserSettingsModule,
  ],
})
export class AppModule {}
