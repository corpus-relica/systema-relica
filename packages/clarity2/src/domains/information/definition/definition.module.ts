import { Module } from "@nestjs/common";
import { CoreModule } from "../../../foundation/core/core.module";
import { InformationReader } from "./information.reader";

@Module({
  imports: [CoreModule],
  providers: [InformationReader],
  exports: [InformationReader],
})
export class InformationDefinitionModule {}
