import { Module } from "@nestjs/common";
import { CoreModule } from "../../../foundation/core/core.module";
import { InformationReader } from "./information.reader";
import { KindOfInformationWriter } from "./kind-of-information.writer";
import { QualifyInformationWriter } from "./qualify-information.writer";
import { InformationValidator } from "../shared/information.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";

@Module({
  imports: [CoreModule],
  providers: [
    InformationReader,
    KindOfInformationWriter,
    QualifyInformationWriter,
    InformationValidator,
    NameReader, // Provide NameReader directly to avoid circular dependency
  ],
  exports: [
    InformationReader,
    KindOfInformationWriter,
    QualifyInformationWriter,
    InformationValidator,
  ],
})
export class InformationDefinitionModule {}
