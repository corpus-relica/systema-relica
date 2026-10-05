import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { FactService } from "./fact.service";
import { EntityRetrievalService } from "../entity-retrieval/entity-retrieval.service";
import { ValidationService } from "../validation/validation.service";
import { GraphModule } from "../graph/graph.module";
import { GraphServicePg } from "../graph/graph.service.pg";
import { UIDModule } from "../uid/uid.module";
import { CoreModule } from "../core/core.module";
import { QueryModule } from "../query/query.module";
import { GellishBaseService } from "../gellish-base/gellish-base.service";
import { CacheService } from "../cache/cache.service";
import { ConceptService } from "../concept/concept.service";
import { UIDService } from "../uid/uid.service";
import { QueryService } from "../query/query.service";
import { DeletionEventBus } from "../events/deletion-event-bus.service";
import { ThingChangeBus } from "../events/thing-change-bus.service";

/**
 * FactModule - PostgreSQL implementation
 *
 * All fact operations use PostgreSQL via TypeORM.
 */
@Module({
  imports: [ConfigModule, GraphModule, UIDModule, CoreModule, QueryModule],
  providers: [
    GraphServicePg,

    {
      provide: FactService,
      useFactory: (
        graphServicePg: GraphServicePg,
        gellishBaseService: GellishBaseService,
        cacheService: CacheService,
        conceptService: ConceptService,
        uidService: UIDService,
        validationService: ValidationService,
        queryService: QueryService,
        deletionEvents: DeletionEventBus,
        thingChanges: ThingChangeBus,
      ) => {
        console.log("🐘 FactModule: Using PostgreSQL implementation");
        return new FactService(
          graphServicePg,
          gellishBaseService,
          cacheService,
          conceptService,
          uidService,
          validationService,
          queryService,
          deletionEvents,
          thingChanges,
        );
      },
      inject: [
        GraphServicePg,
        GellishBaseService,
        CacheService,
        ConceptService,
        UIDService,
        ValidationService,
        QueryService,
        DeletionEventBus,
        ThingChangeBus,
      ],
    },

    EntityRetrievalService,
    ValidationService,
  ],
  exports: [FactService, EntityRetrievalService, ValidationService],
})
export class FactModule {
  constructor() {
    console.log("📦 FactModule initialized");
  }
}
