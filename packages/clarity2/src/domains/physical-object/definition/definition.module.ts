import { Module } from "@nestjs/common";
import { PhysicalObjectReader } from "./physical-object.reader";
import { PhysicalObjectWriter } from "./physical-object.writer";
import { PhysicalObjectValidator } from "../shared/physical-object.validator";
import { FoundationModule } from "../../../foundation/foundation.module";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";

@Module({
  imports: [FoundationModule],
  providers: [
    PhysicalObjectReader,
    PhysicalObjectWriter,
    PhysicalObjectValidator,
    NameReader,
  ],
  exports: [
    PhysicalObjectReader,
    PhysicalObjectWriter,
    PhysicalObjectValidator,
  ],
})
export class PhysicalObjectDefinitionModule {}
