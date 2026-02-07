import { Module } from "@nestjs/common";
import { FactWriter } from "./fact.writer";

// Import foundation for core services
import { FoundationModule } from "../../../foundation/foundation.module";

// Import domain modules for writers
import { PhysicalObjectModule } from "../../../domains/physical-object/physical-object.module";
import { AspectModule } from "../../../domains/aspect/aspect.module";
import { RoleModule } from "../../../domains/role/role.module";
import { RelationModule } from "../../../domains/relation/relation.module";
import { OccurrenceModule } from "../../../domains/occurrence/occurrence.module";

// Import validation module
import { ValidationModule } from "../validation/validation.module";

@Module({
  imports: [
    FoundationModule, // Provides ArchivistService
    PhysicalObjectModule,
    AspectModule,
    RoleModule,
    RelationModule,
    OccurrenceModule,
    ValidationModule,
  ],
  providers: [FactWriter],
  exports: [FactWriter],
})
export class WritersModule {}
