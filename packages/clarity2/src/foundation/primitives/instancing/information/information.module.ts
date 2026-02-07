import { Module } from "@nestjs/common";
import { InformationWriter } from "./information.writer";
import { ArchivistModule } from "src/foundation/core/archivist/archivist.module";

@Module({
  imports: [ArchivistModule],
  providers: [InformationWriter],
  exports: [InformationWriter],
})
export class InformationModule {}
