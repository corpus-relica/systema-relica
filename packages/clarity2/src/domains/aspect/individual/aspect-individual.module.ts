import { Module } from '@nestjs/common';
import { CoreModule } from '../../../foundation/core/core.module';
import { InstancingModule } from '../../../foundation/primitives/instancing/instancing.module';
import { AspectIndividualReader } from './aspect-individual.reader';
import { AspectIndividualWriter } from './aspect-individual.writer';
import { AspectValidator } from '../shared/aspect.validator';

/**
 * Aspect Individual Module
 * 
 * Provides services for managing individual aspects.
 * This is part of the four knowledge orders architecture,
 * separating individual instance operations from kind/type operations.
 */
@Module({
  imports: [CoreModule, InstancingModule],
  providers: [
    AspectIndividualReader,
    AspectIndividualWriter,
    AspectValidator, // Shared validator works for both kinds and individuals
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
    AspectIndividualReader,
    AspectIndividualWriter,
    AspectValidator,
  ],
})
export class AspectIndividualModule {}