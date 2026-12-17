import { RequestMethod } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { AppService } from "./app.service";
import { AppController } from "./app.controller";
import { HealthController } from "./health/health.controller";
import { BatchController } from "./batch/batch.controller";

/**
 * `GET /` lists Prism's HTTP routes. It advertised `/setup` and `/batch`,
 * which Prism never served, and `/health`, which answered 404 (#1383).
 */
describe("AppService: the routes GET / lists (#1383)", () => {
  /** The GET routes the controllers declare, e.g. "/batch/status". */
  function getRoutes(controllers: any[]): Set<string> {
    const trim = (path: string) => (path ?? "").replace(/^\/+|\/+$/g, "");
    const routes = new Set<string>();
    for (const controller of controllers) {
      const base = trim(Reflect.getMetadata(PATH_METADATA, controller));
      for (const name of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = controller.prototype[name];
        if (name === "constructor" || typeof handler !== "function") continue;
        if (Reflect.getMetadata(METHOD_METADATA, handler) !== RequestMethod.GET)
          continue;
        const path = trim(Reflect.getMetadata(PATH_METADATA, handler));
        routes.add("/" + [base, path].filter(Boolean).join("/"));
      }
    }
    return routes;
  }

  it("lists only routes Prism serves", () => {
    const served = getRoutes([
      AppController,
      HealthController,
      BatchController,
    ]);
    const listed = Object.values(new AppService().getInfo().endpoints).filter(
      (endpoint) => endpoint.startsWith("/"),
    );

    expect(listed.length).toBeGreaterThan(0);
    for (const endpoint of listed) {
      expect(served).toContain(endpoint);
    }
  });
});
