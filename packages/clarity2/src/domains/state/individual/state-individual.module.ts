import { Module } from "@nestjs/common";
import { CoreModule } from "../../../foundation/core/core.module";
import { InstancingModule } from "../../../foundation/primitives/instancing/instancing.module";
import { StateIndividualReader } from "./state-individual.reader";

/**
 * State Individual Module (#1155)
 * Reads individual states; InstancingModule gives the period reader.
 */
@Module({
  imports: [CoreModule, InstancingModule],
  providers: [StateIndividualReader],
  exports: [StateIndividualReader],
})
export class StateIndividualModule {}
