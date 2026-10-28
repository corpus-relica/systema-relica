import { Module } from "@nestjs/common";
import { ArchivistGateway } from "./archivist.gateway";
import { FactHandlers } from "./handlers/fact.handlers";
import { SearchHandlers } from "./handlers/search.handlers";
import { QueryHandlers } from "./handlers/query.handlers";
import { ValidationHandlers } from "./handlers/validation.handlers";
import { ConceptHandlers } from "./handlers/concept.handlers";
import { KindHandlers } from "./handlers/kind.handlers";
import { UIDHandlers } from "./handlers/uid.handlers";
import { LineageHandlers } from "./handlers/lineage.handlers";
import { EntityHandlers } from "./handlers/entity.handlers";
import { SpecializationHandlers } from "./handlers/specialization.handlers";
import { PullHandlers } from "./handlers/pull.handlers";
import { MethodHandlers } from "./handlers/method.handlers";
import { TaxonomyHandlers } from "./handlers/taxonomy.handlers";
import { EmbeddingHandlers } from "./handlers/embedding.handlers";
import { TouchedHandlers } from "./handlers/touched.handlers";
import { StatsHandlers } from "./handlers/stats.handlers";
import { EmbeddingBackfillModule } from "../embedding/embedding-backfill.module";
import { StatsModule } from "../stats/stats.module";
import { ReconciliationModule } from "../reconciliation/reconciliation.module";
import { ReconcileHandlers } from "./handlers/reconcile.handlers";
import { LibraryModule } from "../library/library.module";
import { LibraryHandlers } from "./handlers/library.handlers";

// Import domain modules
import { UIDModule } from "../uid/uid.module";
import { GraphModule } from "../graph/graph.module";
import { FactModule } from "../fact/fact.module";
import { SearchModule } from "../search/search.module";
import { QueryModule } from "../query/query.module";
import { KindModule } from "../kind/kind.module";
import { CoreModule } from "../core/core.module";
import { PullModule } from "../pull/pull.module";
import { MethodRuntimeModule } from "../method-runtime/method-runtime.module";
import { ResolveModule } from "../resolve/resolve.module";
import { PlacementModule } from "../placement/placement.module";

@Module({
  imports: [
    // Core system modules
    UIDModule,
    GraphModule,

    // Domain modules
    FactModule,
    SearchModule,
    QueryModule,
    KindModule,
    CoreModule,
    PullModule,
    MethodRuntimeModule,
    EmbeddingBackfillModule,
    StatsModule,
    ReconciliationModule,
    LibraryModule,
    ResolveModule,
    PlacementModule,
  ],
  providers: [
    // Main gateway
    ArchivistGateway,

    // Handler classes only - services come from imported modules
    FactHandlers,
    SearchHandlers,
    QueryHandlers,
    ValidationHandlers,
    ConceptHandlers,
    KindHandlers,
    UIDHandlers,
    LineageHandlers,
    EntityHandlers,
    SpecializationHandlers,
    PullHandlers,
    MethodHandlers,
    TaxonomyHandlers,
    EmbeddingHandlers,
    TouchedHandlers,
    StatsHandlers,
    ReconcileHandlers,
    LibraryHandlers,
  ],
  exports: [ArchivistGateway],
})
export class WebSocketModule {}
