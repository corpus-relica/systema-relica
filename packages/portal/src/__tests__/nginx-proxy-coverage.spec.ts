import "reflect-metadata";
import { readFileSync } from "fs";
import { join } from "path";
import { MODULE_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { AppModule } from "../app.module";

/**
 * Every Portal HTTP route must be proxied by the nginx template (#1082).
 *
 * nginx forwards only a whitelist of path prefixes to Portal; anything else
 * falls through to the static Viewfinder handler (index.html, or a 405 on a
 * POST). Local dev never shows the gap, because Viewfinder calls Portal on
 * :2204 directly, so a new controller prefix fails silently on stage and prod
 * (#457: /retrieveEntity; #1082: /method and /retrieveEntities).
 *
 * Routes are read from Nest's own decorator metadata, walking AppModule's
 * imports, so constant paths (e.g. ENTITY_TYPE_ENDPOINT) resolve as Nest sees
 * them.
 */

const TEMPLATE = join(
  __dirname,
  "../../../../config/nginx/systema-relica.conf",
);

// eslint-disable-next-line @typescript-eslint/ban-types
type Ctor = Function & { prototype: Record<string, unknown> };
/** A module class, a dynamic module ({ module, imports?, controllers? }) or a forwardRef. */
type ModuleEntry = {
  module?: object;
  imports?: ModuleEntry[];
  controllers?: Ctor[];
  forwardRef?: () => ModuleEntry;
};

const asArray = (v: unknown): string[] =>
  v === undefined ? [""] : Array.isArray(v) ? v : [String(v)];

function collectControllers(root: object): Ctor[] {
  const seen = new Set<ModuleEntry>();
  const controllers = new Set<Ctor>();
  const visit = (entry: ModuleEntry) => {
    if (!entry) return;
    const mod =
      typeof entry.forwardRef === "function" ? entry.forwardRef() : entry;
    // Dynamic modules are { module, imports?, controllers? }.
    const cls = mod.module ?? mod;
    if (seen.has(mod)) return;
    seen.add(mod);
    const own = [
      ...(Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, cls) ?? []),
      ...(mod.controllers ?? []),
    ];
    own.forEach((c: Ctor) => controllers.add(c));
    [
      ...(Reflect.getMetadata(MODULE_METADATA.IMPORTS, cls) ?? []),
      ...(mod.imports ?? []),
    ].forEach(visit);
  };
  visit(root as ModuleEntry);
  return [...controllers];
}

function routesOf(controller: Ctor): string[] {
  const bases = asArray(Reflect.getMetadata(PATH_METADATA, controller));
  const routes: string[] = [];
  for (const key of Object.getOwnPropertyNames(controller.prototype)) {
    const handler = controller.prototype[key];
    if (key === "constructor" || typeof handler !== "function") continue;
    if (!Reflect.hasMetadata(PATH_METADATA, handler)) continue;
    for (const base of bases) {
      for (const path of asArray(Reflect.getMetadata(PATH_METADATA, handler))) {
        routes.push(
          ("/" + [base, path].join("/"))
            .replace(/\/+/g, "/")
            .replace(/(.)\/$/, "$1"),
        );
      }
    }
  }
  return routes;
}

/** Prefix locations in the template that proxy to Portal (not the SPA root). */
export function proxiedPrefixes(template: string): string[] {
  const prefixes: string[] = [];
  const blocks = template.matchAll(/^\s*location\s+(\/\S*)\s*\{([^}]*)\}/gm);
  for (const [, prefix, body] of blocks) {
    if (
      prefix !== "/" &&
      /proxy_pass\s+http:\/\/127\.0\.0\.1:2204/.test(body)
    ) {
      prefixes.push(prefix);
    }
  }
  return prefixes;
}

/** Routes no proxied prefix matches, the way nginx matches: plain string prefix. */
export function unproxied(routes: string[], prefixes: string[]): string[] {
  return routes.filter((r) => !prefixes.some((p) => r.startsWith(p)));
}

describe("nginx template proxies every Portal route (#1082)", () => {
  const routes = collectControllers(AppModule).flatMap(routesOf);
  const prefixes = proxiedPrefixes(readFileSync(TEMPLATE, "utf8"));

  it("finds Portal's controllers and the template's proxy locations", () => {
    // Sanity: an empty walk or parse would make the real check vacuous.
    expect(routes.length).toBeGreaterThan(40);
    expect(routes).toEqual(
      expect.arrayContaining([
        "/method/all",
        "/retrieveEntities/metadata",
        "/fact/all-related",
      ]),
    );
    expect(prefixes).toEqual(expect.arrayContaining(["/fact", "/auth"]));
  });

  it("every route starts with a proxied location prefix", () => {
    expect(unproxied(routes, prefixes)).toEqual([]);
  });

  it("matches like nginx: /retrieveEntity does not cover /retrieveEntities", () => {
    expect(
      unproxied(
        ["/retrieveEntity/type", "/retrieveEntities/metadata"],
        ["/retrieveEntity"],
      ),
    ).toEqual(["/retrieveEntities/metadata"]);
  });

  it("ignores locations that don't proxy to Portal", () => {
    const template = `
      location / { try_files $uri /index.html; }
      location /.well-known/acme-challenge/ { root /var/www/certbot; }
      location /fact { proxy_pass http://127.0.0.1:2204; }`;
    expect(proxiedPrefixes(template)).toEqual(["/fact"]);
  });
});
