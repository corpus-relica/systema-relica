import { Module } from "@nestjs/common";
import { PhysicalObjectModule } from "./physical-object/physical-object.module";
import { AspectModule } from "./aspect/aspect.module";
import { RoleModule } from "./role/role.module";
import { RelationModule } from "./relation/relation.module";
import { OccurrenceModule } from "./occurrence/occurrence.module";
import { StateModule } from "./state/state.module";
import { InformationModule } from "./information/information.module";
import { TemporalEntityModule } from "./temporal-entity/temporal-entity.module";

@Module({
  imports: [
    PhysicalObjectModule,
    AspectModule,
    RoleModule,
    RelationModule,
    OccurrenceModule,
    StateModule,
    InformationModule,
    TemporalEntityModule,
  ],
  exports: [
    PhysicalObjectModule,
    AspectModule,
    RoleModule,
    RelationModule,
    OccurrenceModule,
    StateModule,
    InformationModule,
    TemporalEntityModule,
  ],
})
export class DomainsModule {}
