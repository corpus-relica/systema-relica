import * as fs from "fs";
import * as path from "path";

const REPO_ROOT = path.resolve(__dirname, "../../../../..");
const SEED_DIR = path.join(REPO_ROOT, "seed_xls");
const SEED_README = path.join(SEED_DIR, "README.md");

function firstColumnTokens(readme: string): string[] {
  return readme
    .split("\n")
    .filter((line) => line.startsWith("|") && !/^\|\s*-/.test(line))
    .map((line) => line.split("|")[1] ?? "")
    .flatMap((cell) => [
      ...[...cell.matchAll(/`(\d{3})`\s*[–-]\s*`(\d{3})`/g)].map(
        (m) => `${m[1]}–${m[2]}`,
      ),
      ...[...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]),
    ]);
}

function covers(token: string, file: string): boolean {
  if (token === file) return true;
  const range = /^(\d{3})[–-](\d{3})$/.exec(token);
  const prefix = /^(\d{3})_/.exec(file)?.[1];
  if (range && prefix) return range[1] <= prefix && prefix <= range[2];
  if (/^\d{3}$/.test(token)) return token === prefix;
  if (token.endsWith("*")) return file.startsWith(token.slice(0, -1));
  return false;
}

describe("seed_xls/README.md", () => {
  it("cites no issue numbers outside file names", () => {
    const outsideCode = fs
      .readFileSync(SEED_README, "utf8")
      .replace(/`[^`]*`/g, "");
    expect(outsideCode.match(/#\d+/g) ?? []).toEqual([]);
  });

  it("covers every file in seed_xls with a row of its tables", () => {
    const files = fs
      .readdirSync(SEED_DIR)
      .filter((f) => /\.xlsx?$/i.test(f))
      .sort();
    const tokens = firstColumnTokens(fs.readFileSync(SEED_README, "utf8"));

    const uncovered = files.filter((f) => !tokens.some((t) => covers(t, f)));
    const missing = tokens.filter(
      (t) => /\.xlsx?$/i.test(t) && !files.includes(t),
    );

    expect(files.length).toBeGreaterThan(0);
    expect(uncovered).toEqual([]);
    expect(missing).toEqual([]);
  });
});
