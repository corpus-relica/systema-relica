import { Module } from "@nestjs/common";
import { GraphModule } from "../graph/graph.module";
import { MethodRuntimeModule } from "../method-runtime/method-runtime.module";
import { LibraryEditService } from "./library-edit.service";

/**
 * Changing the library on purpose (#1340): an admin's deliberate edits,
 * never a graph method.
 */
@Module({
  imports: [GraphModule, MethodRuntimeModule],
  providers: [LibraryEditService],
  exports: [LibraryEditService],
})
export class LibraryModule {}
