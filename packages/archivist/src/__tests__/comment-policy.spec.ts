import { readFileSync } from "fs";
import { join } from "path";
import * as ts from "typescript";

const REPO = join(__dirname, "..", "..", "..", "..");

const CLEANED = [
  "packages/archivist/content-checks/intended-subject-methods.content.spec.ts",
  "packages/archivist/content-checks/reanchor.content.spec.ts",
  "packages/archivist/search-eval/fixtures/benson.ts",
  "packages/archivist/src/__tests__/comment-policy.spec.ts",
  "packages/archivist/src/__tests__/fact-write-paths-policy.spec.ts",
  "packages/archivist/src/cache/taxonomy-invariant.ts",
  "packages/archivist/src/method-runtime/resolution/canonical-specs.ts",
  "packages/archivist/src/placement/placement.service.ts",
  "packages/archivist/src/placement/retrieval.ts",
  "packages/archivist/src/placement/spine.ts",
  "packages/archivist/src/resolve/__tests__/verdict-within-bounds.spec.ts",
  "packages/archivist/src/resolve/resolve.service.ts",
  "packages/archivist/src/search/__tests__/merge-hybrid.spec.ts",
  "packages/archivist/src/search/merge-hybrid.ts",
  "packages/archivist/src/stats/checks.sql.ts",
  "packages/archivist/test/e2e/template.ts",
  "packages/clarity2/src/domains/aspect/individual/aspect-individual.reader.ts",
  "packages/clarity2/src/domains/information/shared/information.constants.ts",
  "packages/clarity2/src/domains/occurrence/definition/occurrence.reader.spec.ts",
  "packages/clarity2/src/domains/role/definition/role.reader.ts",
  "packages/clarity2/src/foundation/core/entity/entity-names.ts",
  "packages/clarity2/src/gateway/handlers/session/session.handlers.ts",
  "packages/prism/src/batch/batch.service.ts",
  "packages/types/src/__tests__/gellish-2020-numbers.test.ts",
];

const CONTRACT_WITH_DOC_COMMENTS =
  "packages/types/src/schemas/quintessential/schemas.ts";

const READ_BY_A_TOOL =
  /^\/\/\s*(orientation-policy:|e2e-policy-exception:|prettier-ignore\b|@ts-expect-error\b|eslint-disable(-next-line|-line)?\s+\S+.*\s--\s+\S)/;

function commentsOf(path: string): { line: number; text: string }[] {
  const source = readFileSync(join(REPO, path), "utf8");
  const found: { line: number; text: string }[] = [];
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const seen = new Set<number>();
  const visit = (node: ts.Node) => {
    for (const ranges of [
      ts.getLeadingCommentRanges(source, node.getFullStart()),
      ts.getTrailingCommentRanges(source, node.getEnd()),
    ]) {
      for (const range of ranges ?? []) {
        if (seen.has(range.pos)) continue;
        seen.add(range.pos);
        found.push({
          line: file.getLineAndCharacterOfPosition(range.pos).line + 1,
          text: source.slice(range.pos, range.end),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe("files cleaned under the no-comments rule", () => {
  it("keep only comments a tool reads", () => {
    const stray = CLEANED.flatMap((path) =>
      commentsOf(path)
        .filter(({ text }) => !READ_BY_A_TOOL.test(text))
        .map(({ line, text }) => `${path}:${line}: ${text.split("\n")[0]}`),
    );
    expect(stray).toEqual([]);
  });

  it("keep only doc comments in the quintessential read-model contract", () => {
    const stray = commentsOf(CONTRACT_WITH_DOC_COMMENTS)
      .filter(({ text }) => !text.startsWith("/**"))
      .map(
        ({ line, text }) => `${CONTRACT_WITH_DOC_COMMENTS}:${line}: ${text}`,
      );
    expect(stray).toEqual([]);
  });
});
