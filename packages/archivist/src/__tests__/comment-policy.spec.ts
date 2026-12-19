import { readFileSync } from "fs";
import { join } from "path";
import * as ts from "typescript";

const REPO = join(__dirname, "..", "..", "..", "..");

const CLEANED = [
  "packages/archivist/content-checks/deadline-methods.content.spec.ts",
  "packages/archivist/content-checks/intended-subject-methods.content.spec.ts",
  "packages/archivist/content-checks/reanchor.content.spec.ts",
  "packages/archivist/search-eval/fixtures/benson.ts",
  "packages/archivist/src/__tests__/comment-policy.spec.ts",
  "packages/archivist/src/__tests__/fact-write-paths-policy.spec.ts",
  "packages/archivist/src/cache/taxonomy-invariant.ts",
  "packages/archivist/src/entity-retrieval/__tests__/rename-entity-scope.e2e.spec.ts",
  "packages/archivist/src/entity-retrieval/__tests__/rename-entity-scope.spec.ts",
  "packages/archivist/src/entity-retrieval/entity-retrieval.service.ts",
  "packages/archivist/src/fact/__tests__/cut-off.e2e.spec.ts",
  "packages/archivist/src/fact/__tests__/fact-names.spec.ts",
  "packages/archivist/src/fact/fact-names.ts",
  "packages/archivist/src/fact/grounding.ts",
  "packages/archivist/src/fact/wire-columns.ts",
  "packages/archivist/src/library/__tests__/library-edit-caller.spec.ts",
  "packages/archivist/src/method-runtime/authoring/mount-check.ts",
  "packages/archivist/src/method-runtime/method-registry.ts",
  "packages/archivist/src/method-runtime/native/native-registry.ts",
  "packages/archivist/src/method-runtime/resolution/canonical-specs.ts",
  "packages/archivist/src/placement/placement.service.ts",
  "packages/archivist/src/placement/retrieval.ts",
  "packages/archivist/src/placement/spine.ts",
  "packages/archivist/src/reconciliation/cut-off.sql.ts",
  "packages/archivist/src/resolve/__tests__/verdict-within-bounds.spec.ts",
  "packages/archivist/src/resolve/resolve.service.ts",
  "packages/archivist/src/search/__tests__/merge-hybrid.spec.ts",
  "packages/archivist/src/search/merge-hybrid.ts",
  "packages/archivist/src/stats/checks.sql.ts",
  "packages/archivist/src/submission/submission.service.ts",
  "packages/archivist/src/websocket/__tests__/embeddings-routes.spec.ts",
  "packages/archivist/src/websocket/__tests__/method-commit-script-route.spec.ts",
  "packages/archivist/src/websocket/__tests__/method-dry-run-script-route.spec.ts",
  "packages/archivist/src/websocket/__tests__/possible-role-players-route.spec.ts",
  "packages/archivist/src/websocket/__tests__/relation-tree-route.spec.ts",
  "packages/archivist/src/websocket/__tests__/search-hybrid-route.spec.ts",
  "packages/archivist/src/websocket/__tests__/search-resolve-route.spec.ts",
  "packages/archivist/src/websocket/__tests__/search-suggest-supertype-route.spec.ts",
  "packages/archivist/test/e2e/template.ts",
  "packages/clarity2/src/domains/aspect/individual/aspect-individual.reader.ts",
  "packages/clarity2/src/domains/information/shared/information.constants.ts",
  "packages/clarity2/src/domains/occurrence/definition/occurrence.reader.spec.ts",
  "packages/clarity2/src/domains/role/definition/role.reader.ts",
  "packages/clarity2/src/domains/state/__tests__/individual-state.spec.ts",
  "packages/clarity2/src/domains/state/definition/state.writer.ts",
  "packages/clarity2/src/foundation/core/entity/entity-names.ts",
  "packages/clarity2/src/gateway/handlers/session/session.handlers.ts",
  "packages/portal/src/environment/environment-management.service.ts",
  "packages/prism/src/batch/batch.service.ts",
  "packages/types/src/__tests__/gellish-2020-numbers.test.ts",
  "packages/types/src/__tests__/relation-readings.test.ts",
  "packages/types/src/modelling/__type-tests__/payloads.ts",
  "packages/viewfinder/src/pages/Modelling/individuals/IndividualStateForm.tsx",
  "packages/viewfinder/src/pages/Modelling/payloads/individualState.ts",
];

const DOC_COMMENTS_KEPT = [
  "packages/types/src/modelling/individual-state.ts",
  "packages/types/src/modelling/kind-of-occurrence.ts",
  "packages/types/src/orientation/exceptions.ts",
  "packages/types/src/orientation/readings.ts",
  "packages/types/src/schemas/quintessential/schemas.ts",
  "packages/websocket-contracts/src/services/archivist/facts.ts",
  "packages/websocket-contracts/src/services/archivist/suggest-supertype.ts",
];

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
});

describe("files whose doc comments are kept", () => {
  it("keep only doc comments", () => {
    const stray = DOC_COMMENTS_KEPT.flatMap((path) =>
      commentsOf(path)
        .filter(({ text }) => !text.startsWith("/**"))
        .map(({ line, text }) => `${path}:${line}: ${text.split("\n")[0]}`),
    );
    expect(stray).toEqual([]);
  });
});
