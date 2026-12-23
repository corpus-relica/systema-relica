import { readdirSync, readFileSync } from "fs";
import { join, relative } from "path";
import * as ts from "typescript";

const SRC = join(__dirname, "..");

const WRITES_FACTS =
  /\b(?:INSERT\s+INTO|UPDATE)\s+(?:public\.)?(?:facts|fact_history)\b/i;
const WRITE_TEMPLATES = new Set(["createFact"]);
const SHARED_CHECKS = new Set(["assertCreatesAllowed", "assertUpdateAllowed"]);
const TAKES_A_SCOPE = new Set([
  "assertCreatesAllowed",
  "assertMayStore",
  "assertThingsAvailable",
  "assertUpdateAllowed",
  "assertUpdatesAllowed",
  "checkBatch",
  "persist",
  "relateByTriple",
  "submitBinaryFact",
  "submitBinaryFacts",
  "upsertFact",
  "upsertFactsBatch",
]);

const UNCHECKED: Record<string, string> = {
  "graph/queries.pg.ts createFact": "a template; what uses it is checked here",
  "submission/submission.service.ts insertOwnedCollection":
    "a new collection's own classification, under a kind the code names",
  "entity-retrieval/entity-retrieval.service.ts updateCollection":
    "a collection's name and definition; it changes no UID column",
  "entity-retrieval/entity-retrieval.service.ts renameEntity":
    "a thing's name in the facts that have it; it changes no UID column",
};

const NULL_SCOPES: Record<string, string> = {
  "method-runtime/method-author.service.ts defineMethod":
    "a method definition is global; the handler lets only admins in",
  "method-runtime/method-author.service.ts defineNativeMethod":
    "a method definition is global; the handler lets only admins in",
  "method-runtime/method-author.service.ts updateDefinition":
    "a method definition is global; the handler lets only admins in",
};

const FIX =
  "Send the write through FactService's shared check, or list it here with the reason it needs none.";

interface Found {
  unchecked: string[];
  nullScopes: string[];
}

const calledName = (call: ts.CallExpression): string =>
  ts.isPropertyAccessExpression(call.expression)
    ? call.expression.name.text
    : call.expression.getText();

const isFunction = (node: ts.Node | undefined): boolean =>
  !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

/** Names the outermost member or variable a node is in, and answers that member. */
function memberOf(node: ts.Node): { name: string; member: ts.Node } {
  for (let at: ts.Node | undefined = node; at; at = at.parent) {
    const isMember =
      ts.isMethodDeclaration(at) ||
      ts.isFunctionDeclaration(at) ||
      (ts.isPropertyDeclaration(at) && isFunction(at.initializer)) ||
      (ts.isVariableDeclaration(at) &&
        ts.isSourceFile(at.parent.parent.parent));
    if (isMember) {
      const { name } = at as ts.NamedDeclaration;
      return { name: name?.getText() ?? "(unnamed)", member: at };
    }
  }
  return { name: "(file)", member: node.getSourceFile() };
}

function some(node: ts.Node, test: (node: ts.Node) => boolean): boolean {
  return (
    test(node) ||
    !!ts.forEachChild(node, (child) => some(child, test) || undefined)
  );
}

const goesThroughTheCheck = (member: ts.Node): boolean =>
  some(
    member,
    (node) => ts.isCallExpression(node) && SHARED_CHECKS.has(calledName(node)),
  );

/** Finds the members of a source that write facts unchecked, and those that pass a write a null scope. */
function writesIn(file: string, source: string): Found {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const unchecked = new Set<string>();
  const nullScopes = new Set<string>();
  const visit = (node: ts.Node) => {
    const isSql =
      (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) &&
      WRITES_FACTS.test(node.getText());
    const isTemplate =
      ts.isIdentifier(node) &&
      WRITE_TEMPLATES.has(node.text) &&
      ts.isCallExpression(node.parent);
    if (isSql || isTemplate) {
      const { name, member } = memberOf(node);
      if (!goesThroughTheCheck(member)) unchecked.add(`${file} ${name}`);
    }
    if (
      ts.isCallExpression(node) &&
      TAKES_A_SCOPE.has(calledName(node)) &&
      node.arguments.some((arg) => arg.kind === ts.SyntaxKind.NullKeyword)
    ) {
      nullScopes.add(`${file} ${memberOf(node).name}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return { unchecked: [...unchecked], nullScopes: [...nullScopes] };
}

const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter(
  (file) =>
    file.endsWith(".ts") &&
    !file.endsWith(".spec.ts") &&
    !file.includes("__tests__"),
);

const all = sources.map((file) =>
  writesIn(
    relative(SRC, join(SRC, file)),
    readFileSync(join(SRC, file), "utf8"),
  ),
);

const listed = (list: Record<string, string>) => Object.keys(list).sort();

describe("every write of facts asks whether the caller sees what it names (#190)", () => {
  it("every write of facts goes through the shared check or is listed with its reason", () => {
    expect(sources.length).toBeGreaterThan(100);
    const found = all.flatMap(({ unchecked }) => unchecked).sort();
    expect({ found, fix: FIX }).toEqual({ found: listed(UNCHECKED), fix: FIX });
  });

  it("reports a planted write that skips the check", () => {
    const planted = `
      class Planted {
        insert = async () => this.graph.execQuery("INSERT INTO facts (fact_uid) VALUES ($1)");
        async update() { return this.graph.execQuery(\`UPDATE facts SET rh_object_uid = \${x}\`); }
        async lower() { return this.graph.execQuery("insert into facts (fact_uid) values ($1)"); }
        async template() { return this.graph.execWriteQuery(createFact, []); }
        async checked() {
          await this.assertCreatesAllowed([fact], scope);
          return this.graph.execWriteQuery(createFact, []);
        }
        async read() { return this.graph.execQuery("SELECT * FROM facts"); }
      }`;
    expect(writesIn("planted.ts", planted).unchecked).toEqual([
      "planted.ts insert",
      "planted.ts update",
      "planted.ts lower",
      "planted.ts template",
    ]);
  });

  it("passes a null scope only where it is listed", () => {
    const found = all.flatMap(({ nullScopes }) => nullScopes).sort();
    expect({ found, fix: FIX }).toEqual({
      found: listed(NULL_SCOPES),
      fix: FIX,
    });
    expect(
      writesIn(
        "planted.ts",
        "class P { async write() { return this.facts.submitBinaryFacts([f], null); } }",
      ).nullScopes,
    ).toEqual(["planted.ts write"]);
  });
});
