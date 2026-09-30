import { Module } from "@nestjs/common";
import { CoreModule } from "../../../foundation/core/core.module";
import { InformationReader } from "./information.reader";
import { KindOfInformationWriter } from "./kind-of-information.writer";
import { InformationValidator } from "../shared/information.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";

@Module({
  imports: [CoreModule],
  providers: [
    InformationReader,
    KindOfInformationWriter,
    InformationValidator,
    NameReader, // Provide NameReader directly to avoid circular dependency
  ],
  exports: [InformationReader, KindOfInformationWriter, InformationValidator],
})
export class InformationDefinitionModule {}
