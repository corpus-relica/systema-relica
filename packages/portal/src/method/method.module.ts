import { Module } from "@nestjs/common";
import { MethodController } from "./method.controller";
import { MethodService } from "./method.service";
import { SharedModule } from "../shared/shared.module";

@Module({
  imports: [SharedModule],
  controllers: [MethodController],
  providers: [MethodService],
  exports: [MethodService],
})
export class MethodModule {}
