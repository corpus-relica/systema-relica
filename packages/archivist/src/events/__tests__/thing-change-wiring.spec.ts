import "reflect-metadata";
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { MODULE_METADATA } from "@nestjs/common/constants";

import { ConceptService } from "../../concept/concept.service";
import { CoreModule } from "../../core/core.module";
import { EntityRetrievalService } from "../../entity-retrieval/entity-retrieval.service";
import { SubmissionService } from "../../submission/submission.service";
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

/**
 * #951: the other services that write facts take the buses as optional too.
 * Each must keep asking for them, and be provided only where they are
 * provided: by CoreModule, or by a module that imports it.
 */
describe("the other fact writers are wired to the buses (#951)", () => {
  const providersOf = (module: unknown): any[] =>
    Reflect.getMetadata(MODULE_METADATA.PROVIDERS, module as object) ?? [];
  const importsOf = (module: unknown): any[] =>
    Reflect.getMetadata(MODULE_METADATA.IMPORTS, module as object) ?? [];

  const WRITERS: [string, unknown, unknown[], unknown][] = [
    ["ConceptService", ConceptService, [DeletionEventBus], CoreModule],
    [
      "EntityRetrievalService",
      EntityRetrievalService,
      [DeletionEventBus, ThingChangeBus],
      FactModule,
    ],
    ["SubmissionService", SubmissionService, [ThingChangeBus], CoreModule],
  ];

  it.each(WRITERS)("%s asks for its buses", (_, service, buses) => {
    expect(Reflect.getMetadata("design:paramtypes", service as object)).toEqual(
      expect.arrayContaining(buses as unknown[]),
    );
  });

  it.each(WRITERS)(
    "%s is provided where the buses are",
    (_, service, __, module) => {
      expect(providersOf(module)).toContain(service);
      const seesBuses =
        module === CoreModule || importsOf(module).includes(CoreModule);
      expect(seesBuses).toBe(true);
    },
  );

  it("no other module provides them", () => {
    const root = join(__dirname, "..", "..");
    const modules = readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".module.ts"))
      .filter((file) => !/^(core\/core|fact\/fact)\.module\.ts$/.test(file));
    expect(modules.length).toBeGreaterThan(10);
    const names = WRITERS.map(([name]) => name).concat("FactService");
    const providing = modules.filter((file) => {
      const text = readFileSync(join(root, file), "utf8");
      const providers = text.match(/providers:\s*\[([\s\S]*?)\]/)?.[1] ?? "";
      return names.some((name) => new RegExp(`\\b${name}\\b`).test(providers));
    });
    expect(providing).toEqual([]);
  });
});
