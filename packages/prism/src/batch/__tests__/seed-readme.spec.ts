import * as fs from "fs";
import * as path from "path";

const REPO_ROOT = path.resolve(__dirname, "../../../../..");
const SEED_DIR = path.join(REPO_ROOT, "seed_xls");
const NOTICE = path.join(REPO_ROOT, "NOTICE");
const SEED_README = path.join(SEED_DIR, "README.md");

const VAN_RENSSEN_PERMISSION =
  "As Gellish is now Open Source, there are no constraints on the commercialization of your products when they are based on Gellish or include a part or the whole Gellish taxonomic dictionary, provided you include a proper reference to Gellish.";

const OLD_PARAPHRASE = "commercial products based on Gellish may include";

function proseOf(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/^\s*(>\s?)?/, ""))
    .join(" ")
    .replace(/\s+/g, " ");
}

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

describe("Gellish attribution in NOTICE and seed_xls/README.md", () => {
  it("NOTICE quotes van Renssen's permission exactly", () => {
    expect(proseOf(fs.readFileSync(NOTICE, "utf8"))).toContain(
      VAN_RENSSEN_PERMISSION,
    );
  });

  it("seed_xls/README.md quotes van Renssen's permission exactly", () => {
    const prose = proseOf(fs.readFileSync(SEED_README, "utf8"));
    expect(prose).toContain(VAN_RENSSEN_PERMISSION);
    expect(prose).not.toContain(OLD_PARAPHRASE);
  });

  it("every file in seed_xls is covered by a row of the seed README tables", () => {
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
