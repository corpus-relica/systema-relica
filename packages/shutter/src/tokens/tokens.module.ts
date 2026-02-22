import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { TokensService } from "./tokens.service";
import { TokensController } from "./tokens.controller";
import { AccessToken } from "../entities/access-token.entity";

@Module({
  imports: [TypeOrmModule.forFeature([AccessToken])],
  providers: [TokensService],
  controllers: [TokensController],
  exports: [TokensService],
})
export class TokensModule {}
