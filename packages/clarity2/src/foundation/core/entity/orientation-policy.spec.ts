import { describe, it, expect } from "@jest/globals";
import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative } from "path";

// #1248: the details-panel readers ask which role a thing plays in a fact
// (`relatedAs`, `factsPlaying`, the readings book), never which side it is
// stored on. A reader line that reads a fact's lh/rh UID must say why, with
// an `orientation-policy: <reason>` comment on it or up to 16 lines above
// (the spine 1146/1225/1726, or rows whose sides Archivist decides).

const SRC = join(__dirname, "../../..");

/** The readers' files: the domain readers and the shared reading code. */
const READER_FILES = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === "__tests__" ? [] : READER_FILES(path);
    }
    return /\.reader\.ts$/.test(name) ? [path] : [];
  });

const files = [
  ...READER_FILES(join(SRC, "domains")),
  join(SRC, "domains/one-step.ts"),
  join(SRC, "domains/kind-grants.ts"),
  join(SRC, "orchestration/definition/readers/model.reader.ts"),
];

const SIDE = /\b(lh|rh)_object_uid\b/;
const REASON = /orientation-policy:/;
const WINDOW = 16;

function unexplained(path: string): string[] {
  const lines = readFileSync(path, "utf8").split("\n");
  return lines.flatMap((line, i) => {
    if (!SIDE.test(line)) return [];
    const above = lines.slice(Math.max(0, i - WINDOW), i + 1);
    return above.some((l) => REASON.test(l))
      ? []
      : [`${relative(SRC, path)}:${i + 1}: ${line.trim()}`];
  });
}

describe("reading fact orientation (#1248)", () => {
  it("covers the domain readers", () => {
    expect(files.length).toBeGreaterThan(15);
  });

  it("no reader fixes a fact's side without saying why", () => {
    expect(files.flatMap(unexplained)).toEqual([]);
  });
});
