import { Module } from "@nestjs/common";
import { AspectReader } from "./aspect.reader";
import { AspectWriter } from "./aspect.writer";
import { QualifyAspectWriter } from "./qualify-aspect.writer";
import { AspectValidator } from "../shared/aspect.validator";
import { FoundationModule } from "../../../foundation/foundation.module";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";

@Module({
  imports: [FoundationModule],
  providers: [
    AspectReader,
    AspectWriter,
    QualifyAspectWriter,
    AspectValidator,
    NameReader, // Provide NameReader directly to avoid circular dependency
  ],
  exports: [AspectReader, AspectWriter, QualifyAspectWriter, AspectValidator],
})
export class AspectDefinitionModule {}
