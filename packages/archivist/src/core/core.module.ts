import { Module } from "@nestjs/common";
import { CacheService } from "../cache/cache.service";
import { TaxonomyRebuildService } from "../cache/taxonomy-rebuild.service";
import { GellishBaseService } from "../gellish-base/gellish-base.service";
import { LinearizationService } from "../linearization/linearization.service";
import { SubmissionService } from "../submission/submission.service";
import { ConceptService } from "../concept/concept.service";
import { GraphModule } from "../graph/graph.module";
import { UIDModule } from "../uid/uid.module";
import { DeletionEventBus } from "../events/deletion-event-bus.service";
import { ThingChangeBus } from "../events/thing-change-bus.service";
import { FactsTouchedService } from "../events/facts-touched.service";

/**
 * CoreModule manages circular dependencies between core services.
 * These services have complex interdependencies that require careful management.
 */
@Module({
  imports: [GraphModule, UIDModule],
  providers: [
    CacheService,
    TaxonomyRebuildService,
    GellishBaseService,
    {
      provide: "LinearizationService",
      useClass: LinearizationService,
    },
    LinearizationService, // Also provide directly for services that import it by class name
    SubmissionService,
    ConceptService,
    DeletionEventBus,
    ThingChangeBus,
    FactsTouchedService,
  ],
  exports: [
    CacheService,
    TaxonomyRebuildService,
    GellishBaseService,
    "LinearizationService",
    LinearizationService,
    SubmissionService,
    ConceptService,
    DeletionEventBus,
    ThingChangeBus,
    FactsTouchedService,
  ],
})
export class CoreModule {}
