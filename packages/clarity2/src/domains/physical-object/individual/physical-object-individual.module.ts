import { Module } from '@nestjs/common';
import { CoreModule } from '../../../foundation/core/core.module';
import { PhysicalObjectIndividualReader } from './physical-object-individual.reader';
import { PhysicalObjectIndividualWriter } from './physical-object-individual.writer';
import { PhysicalObjectValidator } from '../shared/physical-object.validator';

/**
 * Physical Object Individual Module
 * 
 * Provides services for managing individual physical objects.
 * This is part of the four knowledge orders architecture,
 * separating individual instance operations from kind/type operations.
 */
@Module({
  imports: [CoreModule],
  providers: [
    PhysicalObjectIndividualReader,
    PhysicalObjectIndividualWriter,
    PhysicalObjectValidator, // Shared validator works for both kinds and individuals
    {
      provide: 'ARCHIVIST_CLIENT',
      useFactory: () => {
        // This will be injected from CoreModule
        // The actual client is provided in the main app module
        return null; // Placeholder, will be overridden
      },
    },
  ],
  exports: [
    PhysicalObjectIndividualReader,
    PhysicalObjectIndividualWriter,
    PhysicalObjectValidator,
  ],
})
export class PhysicalObjectIndividualModule {}