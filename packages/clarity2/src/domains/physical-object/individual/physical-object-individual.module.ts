import { Module } from "@nestjs/common";
import { CoreModule } from "../../../foundation/core/core.module";
import { InstancingModule } from "../../../foundation/primitives/instancing/instancing.module";
import { PhysicalObjectIndividualReader } from "./physical-object-individual.reader";
import { PhysicalObjectValidator } from "../shared/physical-object.validator";

/**
 * Physical Object Individual Module
 *
 * Provides services for managing individual physical objects.
 * This is part of the four knowledge orders architecture,
 * separating individual instance operations from kind/type operations.
 */
@Module({
  imports: [CoreModule, InstancingModule],
  providers: [
    PhysicalObjectIndividualReader,
    PhysicalObjectValidator, // Shared validator works for both kinds and individuals
    {
      provide: "ARCHIVIST_CLIENT",
      useFactory: () => {
        // This will be injected from CoreModule
        // The actual client is provided in the main app module
        return null; // Placeholder, will be overridden
      },
    },
  ],
  exports: [PhysicalObjectIndividualReader, PhysicalObjectValidator],
})
export class PhysicalObjectIndividualModule {}
