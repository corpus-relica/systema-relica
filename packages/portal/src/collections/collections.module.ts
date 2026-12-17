import { Module } from "@nestjs/common";
import { SharedModule } from "../shared/shared.module";
import { CollectionsController } from "./collections.controller";

@Module({
  imports: [SharedModule],
  controllers: [CollectionsController],
})
export class CollectionsModule {}
