import { Module } from "@nestjs/common";
import { SharedModule } from "../shared/shared.module";
import { TokensController } from "./tokens.controller";

@Module({
  imports: [SharedModule],
  controllers: [TokensController],
})
export class TokensModule {}
