import { Module } from "@nestjs/common";
import { ModelReader } from "./model.reader";
import { NameReader } from "./name.reader";
import { DefinitionReader } from "./definition.reader";
import { PullReader } from "./pull.reader";

// Import foundation for core services
import { FoundationModule } from "../../../foundation/foundation.module";

// Import domain readers
import { PhysicalObjectModule } from "../../../domains/physical-object/physical-object.module";
import { AspectModule } from "../../../domains/aspect/aspect.module";
import { InformationModule } from "../../../domains/information/information.module";
import { RoleModule } from "../../../domains/role/role.module";
import { RelationModule } from "../../../domains/relation/relation.module";
import { OccurrenceModule } from "../../../domains/occurrence/occurrence.module";
import { StateModule } from "../../../domains/state/state.module";

// Import validation for type detection
import { ValidationModule } from "../validation/validation.module";

@Module({
  imports: [
    FoundationModule, // Provides ArchivistService and EntityBaseService
    PhysicalObjectModule,
    AspectModule,
    InformationModule,
    RoleModule,
    RelationModule,
    OccurrenceModule,
    StateModule,
    ValidationModule,
  ],
  providers: [ModelReader, NameReader, DefinitionReader, PullReader],
  exports: [ModelReader, NameReader, DefinitionReader, PullReader],
})
export class ReadersModule {}
