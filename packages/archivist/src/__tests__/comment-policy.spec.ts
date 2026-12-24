import { readFileSync } from "fs";
import { join } from "path";
import * as ts from "typescript";

const REPO = join(__dirname, "..", "..", "..", "..");

const CLEANED = [
  "packages/archivist/content-checks/deadline-methods.content.spec.ts",
  "packages/archivist/content-checks/intended-subject-methods.content.spec.ts",
  "packages/archivist/content-checks/kind-phrase-authoring.content.spec.ts",
  "packages/archivist/content-checks/reanchor.content.spec.ts",
  "packages/archivist/content-checks/role-relations-2020.content.spec.ts",
  "packages/archivist/search-eval/fixtures/benson.ts",
  "packages/archivist/search-eval/resolve.ts",
  "packages/archivist/src/__tests__/comment-policy.spec.ts",
  "packages/archivist/src/__tests__/fact-write-paths-policy.spec.ts",
  "packages/archivist/src/__tests__/queries-used-policy.spec.ts",
  "packages/archivist/src/__tests__/unscoped-read-policy.spec.ts",
  "packages/archivist/src/__tests__/write-check-policy.spec.ts",
  "packages/archivist/src/cache/taxonomy-invariant.ts",
  "packages/archivist/src/embedding/__tests__/affected-things.spec.ts",
  "packages/archivist/src/embedding/__tests__/embedding-refresh.e2e.spec.ts",
  "packages/archivist/src/embedding/affected-things.ts",
  "packages/archivist/src/embedding/embedding-refresh.service.ts",
  "packages/archivist/src/entity-retrieval/__tests__/owned-collections.e2e.spec.ts",
  "packages/archivist/src/entity-retrieval/__tests__/rename-entity-scope.e2e.spec.ts",
  "packages/archivist/src/entity-retrieval/__tests__/rename-entity-scope.spec.ts",
  "packages/archivist/src/entity-retrieval/entity-retrieval.service.ts",
  "packages/archivist/src/fact/__tests__/check-batch.spec.ts",
  "packages/archivist/src/fact/__tests__/create-fact-collection-scope.spec.ts",
  "packages/archivist/src/fact/__tests__/cut-off.e2e.spec.ts",
  "packages/archivist/src/fact/__tests__/definition-access.e2e.spec.ts",
  "packages/archivist/src/fact/__tests__/definition-access.spec.ts",
  "packages/archivist/src/fact/__tests__/fact-date-columns.spec.ts",
  "packages/archivist/src/fact/__tests__/fact-names.spec.ts",
  "packages/archivist/src/fact/__tests__/publication-access.e2e.spec.ts",
  "packages/archivist/src/fact/__tests__/publication-access.spec.ts",
  "packages/archivist/src/fact/__tests__/refusal-names.e2e.spec.ts",
  "packages/archivist/src/fact/__tests__/update-fact-collection-scope.spec.ts",
  "packages/archivist/src/fact/__tests__/visibility-access.e2e.spec.ts",
  "packages/archivist/src/fact/__tests__/visibility-access.spec.ts",
  "packages/archivist/src/fact/definition-access.ts",
  "packages/archivist/src/fact/fact-names.ts",
  "packages/archivist/src/fact/fact.service.ts",
  "packages/archivist/src/fact/grounding.ts",
  "packages/archivist/src/fact/public-collections.ts",
  "packages/archivist/src/fact/publication-access.ts",
  "packages/archivist/src/fact/universal-names.ts",
  "packages/archivist/src/fact/visibility-access.ts",
  "packages/archivist/src/fact/wire-columns.ts",
  "packages/archivist/src/gellish-base/__tests__/category-order.spec.ts",
  "packages/archivist/src/gellish-base/__tests__/definitive-facts.spec.ts",
  "packages/archivist/src/gellish-base/__tests__/get-names.spec.ts",
  "packages/archivist/src/gellish-base/__tests__/possible-role-players.spec.ts",
  "packages/archivist/src/gellish-base/gellish-base.service.ts",
  "packages/archivist/src/graph/__tests__/query-text.spec.ts",
  "packages/archivist/src/graph/graph.service.pg.ts",
  "packages/archivist/src/graph/queries.pg.ts",
  "packages/archivist/src/library/__tests__/library-edit-caller.spec.ts",
  "packages/archivist/src/method-runtime/__tests__/definition-edit.e2e.spec.ts",
  "packages/archivist/src/method-runtime/__tests__/method-runtime.service.spec.ts",
  "packages/archivist/src/method-runtime/__tests__/time-limits.spec.ts",
  "packages/archivist/src/method-runtime/authoring/mount-check.ts",
  "packages/archivist/src/method-runtime/dsl/__tests__/method-interpreter.service.spec.ts",
  "packages/archivist/src/method-runtime/dsl/method-interpreter.service.ts",
  "packages/archivist/src/method-runtime/method-registry.ts",
  "packages/archivist/src/method-runtime/method-runtime.service.ts",
  "packages/archivist/src/method-runtime/native/__tests__/binding-functions.spec.ts",
  "packages/archivist/src/method-runtime/native/__tests__/relate-and-name-validators.spec.ts",
  "packages/archivist/src/method-runtime/native/native-registry.ts",
  "packages/archivist/src/method-runtime/resolution/canonical-specs.ts",
  "packages/archivist/src/placement/placement.service.ts",
  "packages/archivist/src/placement/retrieval.ts",
  "packages/archivist/src/placement/spine.ts",
  "packages/archivist/src/pull/__tests__/pull-push.roundtrip.integration.spec.ts",
  "packages/archivist/src/pull/__tests__/push.service.spec.ts",
  "packages/archivist/src/pull/__tests__/scaffold-scope.e2e.spec.ts",
  "packages/archivist/src/pull/push.service.ts",
  "packages/archivist/src/reconciliation/__tests__/cut-off-attach.e2e.spec.ts",
  "packages/archivist/src/reconciliation/attach.service.ts",
  "packages/archivist/src/reconciliation/cut-off.sql.ts",
  "packages/archivist/src/resolve/__tests__/verdict-within-bounds.spec.ts",
  "packages/archivist/src/resolve/resolve.service.ts",
  "packages/archivist/src/search/__tests__/merge-hybrid.spec.ts",
  "packages/archivist/src/search/__tests__/search-parameters.e2e.spec.ts",
  "packages/archivist/src/search/__tests__/search.service.spec.ts",
  "packages/archivist/src/search/merge-hybrid.ts",
  "packages/archivist/src/search/search.service.ts",
  "packages/archivist/src/stats/checks.sql.ts",
  "packages/archivist/src/submission/submission.service.ts",
  "packages/archivist/src/validation/__tests__/can-play-role.spec.ts",
  "packages/archivist/src/validation/__tests__/missing-required-role.spec.ts",
  "packages/archivist/src/validation/__tests__/name-facts.spec.ts",
  "packages/archivist/src/validation/__tests__/number-uids.spec.ts",
  "packages/archivist/src/validation/validation.service.ts",
  "packages/archivist/src/websocket/__tests__/embeddings-routes.spec.ts",
  "packages/archivist/src/websocket/__tests__/method-commit-script-route.spec.ts",
  "packages/archivist/src/websocket/__tests__/method-dry-run-script-route.spec.ts",
  "packages/archivist/src/websocket/__tests__/possible-role-players-route.spec.ts",
  "packages/archivist/src/websocket/__tests__/relation-tree-route.spec.ts",
  "packages/archivist/src/websocket/__tests__/search-hybrid-route.spec.ts",
  "packages/archivist/src/websocket/__tests__/search-resolve-route.spec.ts",
  "packages/archivist/src/websocket/__tests__/search-suggest-supertype-route.spec.ts",
  "packages/archivist/src/websocket/handlers/__tests__/fact-history-columns.handler.spec.ts",
  "packages/archivist/src/websocket/handlers/__tests__/get-relation-names.handler.spec.ts",
  "packages/archivist/src/websocket/handlers/__tests__/pull.handlers.spec.ts",
  "packages/archivist/src/websocket/handlers/__tests__/validate-batch.handler.spec.ts",
  "packages/archivist/src/websocket/handlers/fact.handlers.ts",
  "packages/archivist/src/websocket/handlers/pull.handlers.ts",
  "packages/archivist/src/websocket/handlers/search.handlers.ts",
  "packages/archivist/src/websocket/websocket.module.ts",
  "packages/archivist/test/e2e/template.ts",
  "packages/clarity2/src/domains/aspect/individual/aspect-individual.reader.ts",
  "packages/clarity2/src/domains/information/shared/information.constants.ts",
  "packages/clarity2/src/domains/occurrence/definition/occurrence.reader.spec.ts",
  "packages/clarity2/src/domains/role/definition/role.reader.ts",
  "packages/clarity2/src/domains/state/__tests__/individual-state.spec.ts",
  "packages/clarity2/src/domains/state/definition/state.writer.ts",
  "packages/clarity2/src/foundation/core/archivist/archivist.service.ts",
  "packages/clarity2/src/foundation/core/entity/entity-names.ts",
  "packages/clarity2/src/gateway/handlers/definition/read.handlers.ts",
  "packages/clarity2/src/gateway/handlers/definition/scaffold-scope.spec.ts",
  "packages/clarity2/src/gateway/handlers/session/session.handlers.ts",
  "packages/clarity2/src/orchestration/definition/readers/pull.reader.ts",
  "packages/clarity2/src/workflow/session/session-previewer.ts",
  "packages/portal/src/environment/environment-management.service.ts",
  "packages/portal/src/gateways/portal.gateway.spec.ts",
  "packages/portal/src/gateways/portal.gateway.ts",
  "packages/portal/src/model/model.controller.spec.ts",
  "packages/portal/src/model/model.controller.ts",
  "packages/portal/src/model/model.service.spec.ts",
  "packages/portal/src/model/model.service.ts",
  "packages/portal/src/shared/services/collection-scope.service.spec.ts",
  "packages/portal/src/shared/services/collection-scope.service.ts",
  "packages/prism/src/batch/batch.service.ts",
  "packages/prism/src/setup/__tests__/setup.foundation-scope.spec.ts",
  "packages/prism/src/setup/__tests__/setup.foundation-uids.spec.ts",
  "packages/prism/src/setup/setup.service.ts",
  "packages/types/src/__tests__/gellish-2020-numbers.test.ts",
  "packages/types/src/__tests__/relation-readings.test.ts",
  "packages/types/src/modelling/__type-tests__/payloads.ts",
  "packages/viewfinder/src/pages/Modelling/individuals/IndividualStateForm.tsx",
  "packages/viewfinder/src/pages/Modelling/payloads/individualState.ts",
  "packages/websocket-clients/src/clients/ArchivistSocketClient.ts",
  "packages/websocket-clients/src/clients/ClaritySocketClient.ts",
  "packages/websocket-clients/src/clients/__tests__/mint-text-uids.test.ts",
  "packages/websocket-clients/src/clients/__tests__/scaffold-scope.test.ts",
  "packages/websocket-clients/src/clients/__tests__/validate-batch.test.ts",
  "packages/websocket-contracts/src/services/archivist/__tests__/validate-batch.test.ts",
];

const DOC_COMMENTS_KEPT = [
  "packages/archivist/content-checks/relica-facts-pass-submit.content.spec.ts",
  "packages/types/src/modelling/individual-state.ts",
  "packages/types/src/modelling/kind-of-occurrence.ts",
  "packages/types/src/orientation/exceptions.ts",
  "packages/types/src/orientation/readings.ts",
  "packages/types/src/schemas/quintessential/schemas.ts",
  "packages/websocket-contracts/src/services/archivist/delete-scope.ts",
  "packages/websocket-contracts/src/services/archivist/facts.ts",
  "packages/websocket-contracts/src/services/archivist/pull.ts",
  "packages/websocket-contracts/src/services/archivist/suggest-supertype.ts",
];

const READ_BY_A_TOOL =
  /^\/\/\s*(orientation-policy:|e2e-policy-exception:|prettier-ignore\b|@ts-expect-error\b|eslint-disable(-next-line|-line)?\s+\S+.*\s--\s+\S)/;

interface Comment {
  line: number;
  text: string;
  isDocstring: boolean;
}

const isFunctionWithBody = (node: ts.Node | undefined): boolean =>
  !!node && ts.isFunctionLike(node) && "body" in node && !!node.body;

function declaresFunction(node: ts.Node): boolean {
  if (ts.isVariableStatement(node)) {
    return node.declarationList.declarations.some((declaration) =>
      isFunctionWithBody(declaration.initializer),
    );
  }
  if (ts.isPropertyDeclaration(node) || ts.isPropertyAssignment(node)) {
    return isFunctionWithBody(node.initializer);
  }
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isMethodSignature(node) ||
    ts.isAccessor(node) ||
    ts.isConstructorDeclaration(node)
  );
}

/** Lists the comments of a source, telling apart the docstrings directly above a function outside any function's body. */
function commentsIn(path: string, source: string): Comment[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const found = new Map<number, Comment>();
  const add = (range: ts.CommentRange, isDocstring: boolean) => {
    if (found.has(range.pos)) return;
    found.set(range.pos, {
      line: file.getLineAndCharacterOfPosition(range.pos).line + 1,
      text: source.slice(range.pos, range.end),
      isDocstring,
    });
  };
  const visit = (node: ts.Node, inBody: boolean) => {
    const isList = node.kind === ts.SyntaxKind.SyntaxList;
    const leading = isList
      ? []
      : ts.getLeadingCommentRanges(source, node.getFullStart()) ?? [];
    const isTarget = !inBody && declaresFunction(node);
    leading.forEach((range, index) => {
      const isLast = index === leading.length - 1;
      const isDoc = source.startsWith("/**", range.pos);
      add(range, isTarget && isLast && isDoc);
    });
    for (const range of ts.getTrailingCommentRanges(source, node.getEnd()) ??
      []) {
      add(range, false);
    }
    const parentIsFunction = !!node.parent && ts.isFunctionLike(node.parent);
    const entersBody = parentIsFunction && ts.isBlock(node);
    for (const child of node.getChildren(file)) {
      visit(child, inBody || entersBody);
    }
  };
  for (const statement of file.statements) visit(statement, false);
  visit(file.endOfFileToken, false);
  return [...found.values()].sort((a, b) => a.line - b.line);
}

const commentsOf = (path: string) =>
  commentsIn(path, readFileSync(join(REPO, path), "utf8"));

const strayIn = (comments: Comment[]) =>
  comments.filter(
    ({ text, isDocstring }) => !isDocstring && !READ_BY_A_TOOL.test(text),
  );

describe("files cleaned under the comments rule", () => {
  it("keep only docstrings above functions and comments a tool reads", () => {
    const stray = CLEANED.flatMap((path) =>
      strayIn(commentsOf(path)).map(
        ({ line, text }) => `${path}:${line}: ${text.split("\n")[0]}`,
      ),
    );
    expect(stray).toEqual([]);
  });
});

describe("the comments rule", () => {
  const strayLines = (source: string) =>
    strayIn(commentsIn("sample.ts", source)).map(({ line }) => line);

  it("allows a docstring above every form of function", () => {
    expect(
      strayLines(`
/** Answers a. */
export async function a() {}
/** Answers b. */
export const b = () => 1;
interface I {
  /** Answers m. */
  m(): void;
}
@Injectable()
class C {
  /** Answers c. */
  @Get()
  c() {}
  /** Answers d. */
  private readonly d = async () => {};
}
const o = {
  /** Answers e. */
  e() {},
  /** Answers f. */
  f: () => 1,
};
`),
    ).toEqual([]);
  });

  it("refuses comments in bodies, line comments above functions and doc comments on anything else", () => {
    expect(
      strayLines(`/** A header. */
import x from "x";
/** A constant. */
const n = 1;
// A line comment.
function a() {
  // In a body.
  /** A docstring on an inner function. */
  const inner = () => 1;
  return inner(); // Trailing.
}
/** Not directly above. */
/** Answers b. */
function b() {}
class C {
  /** A field. */
  field = 1;
}
/* A block comment. */
function c() {}
// At the end.
`),
    ).toEqual([1, 3, 5, 7, 8, 10, 12, 16, 19, 21]);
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
