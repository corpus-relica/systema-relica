import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { join, relative } from "path";

const PACKAGE = join(__dirname, "..", "..", "..");
const SRC = join(PACKAGE, "src");
const REPO = join(PACKAGE, "..", "..");
const VITE_CONFIG = readFileSync(join(PACKAGE, "vite.config.ts"), "utf8");

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory())
      return name === "__tests__" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

function bundledSettings(): string[] {
  const list = VITE_CONFIG.match(
    /export const BUNDLED_SETTINGS = \[([^\]]*)\]/,
  );
  if (!list) throw new Error("vite.config.ts exports no BUNDLED_SETTINGS list");
  return [...list[1].matchAll(/"([^"]+)"/g)].map((name) => name[1]);
}

const SETTING_FILES = [
  ".env.example",
  ".env.stage.example",
  "docker/appliance/appliance.env.example",
  "scripts/start-viewfinder.sh",
  "scripts/ci/build-release.sh",
].map((path) => join(REPO, path));

const SECRET_LOOKING = /\bVITE_\w*(SECRET|TOKEN|KEY|PASSWORD|PASS)\w*/g;

describe("what Viewfinder's build may write into its JavaScript", () => {
  it("defines no process.env object in the Vite config", () => {
    expect(VITE_CONFIG).not.toMatch(/["']?process\.env["']?\s*:/);
    const defined = [
      ...VITE_CONFIG.matchAll(/["']process\.env\.(\w+)["']\s*:/g),
    ].map((key) => key[1]);
    expect(defined).toEqual(["NODE_ENV"]);
    expect(VITE_CONFIG).toMatch(/envPrefix:\s*BUNDLED_SETTINGS/);
  });

  it("reads only the VITE_ settings the Vite config lists", () => {
    const read = new Set<string>();
    const dynamic: string[] = [];
    for (const file of sourceFiles(SRC)) {
      const text = readFileSync(file, "utf8");
      for (const name of text.matchAll(/import\.meta\.env\.(VITE_\w+)/g))
        read.add(name[1]);
      if (/import\.meta\.env\s*\[/.test(text))
        dynamic.push(relative(SRC, file));
    }
    expect(dynamic).toEqual([]);
    expect([...read].sort()).toEqual([...bundledSettings()].sort());
  });

  it("names no VITE_ setting that looks like a secret", () => {
    const found: string[] = [];
    const files = [
      ...sourceFiles(SRC),
      join(PACKAGE, "vite.config.ts"),
      ...SETTING_FILES.filter((path) => existsSync(path)),
    ];
    for (const file of files) {
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, index) => {
          for (const name of line.matchAll(SECRET_LOOKING))
            found.push(`${relative(REPO, file)}:${index + 1}: ${name[0]}`);
        });
    }
    expect(found).toEqual([]);
  });
});
