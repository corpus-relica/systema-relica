import { MODULE_METADATA } from "@nestjs/common/constants";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { AppModule } from "../app.module";
import { ServicesModule } from "./services.module";
import { CacheModule } from "../cache/cache.module";
import { SetupModule } from "../setup/setup.module";
import { ExportModule } from "../export/export.module";

/**
 * Prism opens one Archivist socket (#1383): each module that listed
 * ArchivistSocketClient as a provider got its own client, so Prism connected
 * three times. Read from the module metadata, so nothing connects.
 */
describe("ServicesModule: one Archivist socket (#1383)", () => {
  /** Every module Nest builds from AppModule, with its own providers. */
  function modulesFrom(root: any): Map<any, any[]> {
    const modules = new Map<any, any[]>();
    const visit = (entry: any) => {
      if (!entry) return;
      if (typeof entry.forwardRef === "function")
        return visit(entry.forwardRef());
      const dynamic = typeof entry === "object" && entry.module;
      const cls = dynamic ? entry.module : entry;
      const providers = [
        ...(Reflect.getMetadata(MODULE_METADATA.PROVIDERS, cls) ?? []),
        ...(dynamic ? entry.providers ?? [] : []),
      ];
      const known = modules.get(cls);
      if (known) {
        known.push(...providers);
        return;
      }
      modules.set(cls, providers);
      [
        ...(Reflect.getMetadata(MODULE_METADATA.IMPORTS, cls) ?? []),
        ...(dynamic ? entry.imports ?? [] : []),
      ].forEach(visit);
    };
    visit(root);
    return modules;
  }

  const providesArchivist = (provider: any) =>
    provider === ArchivistSocketClient ||
    provider?.provide === ArchivistSocketClient;

  const modules = modulesFrom(AppModule);

  it("reaches the modules that talk to Archivist", () => {
    for (const module of [CacheModule, SetupModule, ExportModule]) {
      expect(modules.has(module)).toBe(true);
    }
  });

  it("provides the client in ServicesModule only", () => {
    const providing = [...modules.entries()]
      .filter(([, providers]) => providers.some(providesArchivist))
      .map(([module]) => module.name);

    expect(providing).toEqual([ServicesModule.name]);
  });
});
