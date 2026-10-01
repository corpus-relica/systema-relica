import { Module } from "@nestjs/common";
import { FoundationModule } from "../../../foundation/foundation.module";
import { OccurrenceIndividualReader } from "./occurrence-individual.reader";
import { OccurrenceValidator } from "../shared/occurrence.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";

/**
 * Occurrence Individual Module
 *
 * Reads individual occurrences (specific instances), as opposed to kinds of
 * occurrences (types/classes). They are written by OccurrenceWriter from the
 * Individual Occurrence form's payload (#1119).
 */
@Module({
  imports: [FoundationModule],
  providers: [OccurrenceIndividualReader, OccurrenceValidator, NameReader],
  exports: [OccurrenceIndividualReader],
})
export class OccurrenceIndividualModule {}
