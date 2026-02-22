import { Module } from "@nestjs/common";
import { CoreModule } from "../../../foundation/core/core.module";
import { RelationIndividualReader } from "./relation-individual.reader";
import { RelationIndividualWriter } from "./relation-individual.writer";
import { RelationValidator } from "../shared/relation.validator";

/**
 * Relation Individual Module
 *
 * Provides services for managing individual relations.
 * This is part of the four knowledge orders architecture,
 * separating individual instance operations from kind/type operations.
 */
@Module({
  imports: [CoreModule],
  providers: [
    RelationIndividualReader,
    RelationIndividualWriter,
    RelationValidator, // Shared validator works for both kinds and individuals
    {
      provide: "ARCHIVIST_CLIENT",
      useFactory: () => {
        // This will be injected from CoreModule
        // The actual client is provided in the main app module
        return null; // Placeholder, will be overridden
      },
    },
  ],
  exports: [
    RelationIndividualReader,
    RelationIndividualWriter,
    RelationValidator,
  ],
})
export class RelationIndividualModule {}
