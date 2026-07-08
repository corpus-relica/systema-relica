import { Module } from "@nestjs/common";
import { CoreModule } from "../../../foundation/core/core.module";
import { InformationIndividualReader } from "./information-individual.reader";

/**
 * Information Individual Module
 *
 * Provides services for reading individual information entities
 * (documents, notes, datasets, ...).
 */
@Module({
  imports: [CoreModule],
  providers: [InformationIndividualReader],
  exports: [InformationIndividualReader],
})
export class InformationIndividualModule {}
