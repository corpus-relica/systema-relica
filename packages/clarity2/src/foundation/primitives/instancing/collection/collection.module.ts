import { Module } from "@nestjs/common";
import { CollectionWriter } from "./collection.writer";

@Module({
  providers: [CollectionWriter],
  exports: [CollectionWriter],
})
export class CollectionModule {}
