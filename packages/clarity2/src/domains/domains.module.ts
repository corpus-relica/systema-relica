import { Module } from "@nestjs/common";
import { PhysicalObjectModule } from "./physical-object/physical-object.module";
import { AspectModule } from "./aspect/aspect.module";
import { RoleModule } from "./role/role.module";
import { RelationModule } from "./relation/relation.module";
import { OccurrenceModule } from "./occurrence/occurrence.module";

@Module({
  imports: [
    PhysicalObjectModule,
    AspectModule,
    RoleModule,
    RelationModule,
    OccurrenceModule,
  ],
  exports: [
    PhysicalObjectModule,
    AspectModule,
    RoleModule,
    RelationModule,
    OccurrenceModule,
  ],
})
export class DomainsModule {}
