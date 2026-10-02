import { Module } from "@nestjs/common";
import { CoreModule } from "../../../core/core.module";
import { NameWriter } from "./name.writer";

@Module({
  imports: [CoreModule],
  providers: [NameWriter],
  exports: [NameWriter],
})
export class NameModule {}
