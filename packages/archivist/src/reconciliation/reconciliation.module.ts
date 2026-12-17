import { Module } from "@nestjs/common";
import { GraphModule } from "../graph/graph.module";
import { CoreModule } from "../core/core.module";
import { FactModule } from "../fact/fact.module";
import { CutOffService } from "./cut-off.service";
import { AttachService } from "./attach.service";

/**
 * Things cut off from "anything", and re-attaching them (#1397): a person's
 * repair from the dashboard, never a graph method.
 */
@Module({
  imports: [GraphModule, CoreModule, FactModule],
  providers: [CutOffService, AttachService],
  exports: [CutOffService, AttachService],
})
export class ReconciliationModule {}
