import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative } from "path";

const SRC = join(__dirname, "..", "..");
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory())
      return name === "__tests__" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

const SHUTTER_ADDRESS =
  /localhost:3004|127\.0\.0\.1:3004|:3004\b|SHUTTER_API_URL|VITE_SHUTTER|shutterUrl/;

it("names no direct Shutter address", () => {
  const found: string[] = [];
  for (const file of sourceFiles(SRC)) {
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, index) => {
        if (SHUTTER_ADDRESS.test(line))
          found.push(`${relative(SRC, file)}:${index + 1}: ${line.trim()}`);
      });
  }
  expect(found).toEqual([]);
});
