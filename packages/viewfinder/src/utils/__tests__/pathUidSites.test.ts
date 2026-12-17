import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative } from "path";

// Every value put into a URL path or a hash route's query goes through
// pathUid (#33): a bare `#34E-1` cuts the request off at the `#`, and
// nothing fails. A path template is a backtick string starting with "/".
const SRC = join(__dirname, "..", "..");
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory())
      return name === "__tests__" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

it("puts no unencoded value into a URL path", () => {
  const bare: string[] = [];
  for (const file of sourceFiles(SRC)) {
    const text = readFileSync(file, "utf8");
    for (const template of text.match(/`\/[^`]*`/g) ?? [])
      for (const value of template.match(/\$\{[^}]*\}/g) ?? [])
        if (!value.startsWith("${pathUid("))
          bare.push(`${relative(SRC, file)}: ${template}`);
  }
  expect(bare).toEqual([]);
});
