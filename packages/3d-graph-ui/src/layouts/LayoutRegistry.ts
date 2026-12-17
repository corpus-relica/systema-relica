import type { LayoutDefinition, LayoutStrategy } from "./types";

function canonical(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value))
    return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (
    typeof value === "object" &&
    value &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonical(
            (value as Record<string, unknown>)[key],
          )}`,
      )
      .join(",")}}`;
  }
  throw new TypeError("Normalized layout options must be finite JSON values");
}
export default class LayoutRegistry {
  private definitions = new Map<
    string,
    { prepare(input: unknown): { key: string; create(): LayoutStrategy } }
  >();
  register<Options>(definition: LayoutDefinition<Options>) {
    if (this.definitions.has(definition.name))
      throw new Error(`Duplicate layout: ${definition.name}`);
    this.definitions.set(definition.name, {
      prepare(input) {
        const options = definition.parseOptions(input);
        return {
          key: `${definition.name}:${canonical(options)}`,
          create: () => definition.create(options),
        };
      },
    });
  }
  prepare(name: string, options?: unknown) {
    const definition = this.definitions.get(name);
    if (!definition) throw new Error(`Unknown layout: ${name}`);
    return definition.prepare(options);
  }
}
