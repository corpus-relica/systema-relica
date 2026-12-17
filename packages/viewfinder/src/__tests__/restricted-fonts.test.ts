import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { join, relative } from "path";

const VIEWFINDER = join(__dirname, "..", "..");
const RESTRICTED_FONT_NAMES = /pixel-?love|fipps|bmspa|bmspace|bm space/i;
const FONT_FILE = /\.(ttf|otf|woff2?|eot)$/i;

const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path);
    return [path];
  });

const isSource = (path: string) =>
  /\.(css|tsx?|html)$/.test(path) && !/\.test\.tsx?$/.test(path);

it("ships no font files and names no restricted font", () => {
  const fontFiles = filesUnder(join(VIEWFINDER, "public")).filter((path) =>
    FONT_FILE.test(path),
  );
  const naming = [
    ...filesUnder(join(VIEWFINDER, "src")),
    join(VIEWFINDER, "index.html"),
  ]
    .filter((path) => existsSync(path) && isSource(path))
    .filter((path) => RESTRICTED_FONT_NAMES.test(readFileSync(path, "utf8")));

  expect(existsSync(join(VIEWFINDER, "public", "fonts"))).toBe(false);
  expect(fontFiles.map((path) => relative(VIEWFINDER, path))).toEqual([]);
  expect(naming.map((path) => relative(VIEWFINDER, path))).toEqual([]);
});
