import { Module } from "@nestjs/common";
import { FoundationModule } from "../../../foundation/foundation.module";
import { OccurrenceIndividualReader } from "./occurrence-individual.reader";
import { OccurrenceIndividualWriter } from "./occurrence-individual.writer";
import { OccurrenceValidator } from "../shared/occurrence.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";

/**
 * Occurrence Individual Module
 *
 * Handles operations on individual occurrences (specific instances)
 * as opposed to kinds of occurrences (types/classes)
 */
@Module({
  imports: [FoundationModule],
  providers: [
    OccurrenceIndividualReader,
    OccurrenceIndividualWriter,
    OccurrenceValidator,
    NameReader,
  ],
  exports: [OccurrenceIndividualReader, OccurrenceIndividualWriter],
})
export class OccurrenceIndividualModule {}
