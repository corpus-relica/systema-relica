import "reflect-metadata";
import { MODULE_METADATA } from "@nestjs/common/constants";

import { CoreModule } from "../../core/core.module";
import { FactModule } from "../../fact/fact.module";
import { FactService } from "../../fact/fact.service";
import { EmbeddingBackfillModule } from "../../embedding/embedding-backfill.module";
import { EmbeddingRefreshService } from "../../embedding/embedding-refresh.service";
import { DeletionEventBus } from "../deletion-event-bus.service";
import { ThingChangeBus } from "../thing-change-bus.service";

/**
 * #964: the write paths take the buses as optional, so a missing provider
 * compiles, boots and passes every other spec, and embeddings go stale.
 */
describe("thing change wiring (#964)", () => {
  const providersOf = (module: unknown): any[] =>
    Reflect.getMetadata(MODULE_METADATA.PROVIDERS, module as object) ?? [];

  it("CoreModule provides and exports both buses", () => {
    expect(providersOf(CoreModule)).toEqual(
      expect.arrayContaining([DeletionEventBus, ThingChangeBus]),
    );
    expect(Reflect.getMetadata(MODULE_METADATA.EXPORTS, CoreModule)).toEqual(
      expect.arrayContaining([DeletionEventBus, ThingChangeBus]),
    );
  });

  it("FactModule's factory injects both buses into FactService", () => {
    const factory = providersOf(FactModule).find(
      (provider) => provider?.provide === FactService,
    );
    expect(factory.inject).toEqual(
      expect.arrayContaining([DeletionEventBus, ThingChangeBus]),
    );
    expect(factory.useFactory.length).toBe(factory.inject.length);
  });

  it("the embeddings module runs the refresh", () => {
    expect(providersOf(EmbeddingBackfillModule)).toContain(
      EmbeddingRefreshService,
    );
  });
});
