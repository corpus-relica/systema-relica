import { Module } from "@nestjs/common";
import { CoreModule } from "../core/core.module";
import { FactModule } from "../fact/fact.module";
import { GraphModule } from "../graph/graph.module";
import { PullModule } from "../pull/pull.module";
import { QueryModule } from "../query/query.module";
import { UIDModule } from "../uid/uid.module";
import { MethodRegistry } from "./method-registry";
import { MethodRuntimeService } from "./method-runtime.service";
import { MethodAuthorService } from "./method-author.service";
import { MethodInterpreterService } from "./dsl";
import { MethodResolutionService } from "./resolution";
import { TypeDetectorService } from "./resolution";
import { MethodAuthoringGate } from "./authoring/method-authoring-gate";

@Module({
  imports: [
    CoreModule,
    FactModule,
    GraphModule,
    PullModule,
    QueryModule,
    UIDModule,
  ],
  providers: [
    MethodRegistry,
    MethodRuntimeService,
    MethodAuthorService,
    MethodInterpreterService,
    MethodResolutionService,
    TypeDetectorService,
    MethodAuthoringGate,
  ],
  exports: [
    MethodRegistry,
    MethodRuntimeService,
    MethodAuthorService,
    MethodAuthoringGate,
  ],
})
export class MethodRuntimeModule {}
