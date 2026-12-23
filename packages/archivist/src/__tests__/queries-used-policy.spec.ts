import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import * as ts from "typescript";
import * as queries from "../graph/queries.pg";

const SRC = join(__dirname, "..");
const MODULE = /(?:^|\/)queries\.pg(?:\.ts)?$/;
const TEST = /\.spec\.ts$|(?:^|\/)(?:__tests__|test-utils)\//;

type Sources = Record<string, string>;

interface Uses {
  names: Set<string>;
  takesAll: boolean;
}

const namesModule = (node: ts.Node | undefined): boolean =>
  !!node && ts.isStringLiteral(node) && MODULE.test(node.text);

const loadsModule = (node: ts.Node): boolean =>
  ts.isCallExpression(node) &&
  (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
    node.expression.getText() === "require") &&
  namesModule(node.arguments[0]);

function isReference(node: ts.Identifier): boolean {
  const { parent } = node;
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) {
    return false;
  }
  if (ts.isPropertyAccessExpression(parent)) return parent.expression === node;
  if (ts.isShorthandPropertyAssignment(parent)) return true;
  return !("name" in parent && parent.name === node);
}

/** Answers which queries a source uses, and whether it takes the whole module. */
function usesIn(file: string, source: string): Uses {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const imported = new Map<string, string>();
  const uses: Uses = { names: new Set(), takesAll: false };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && namesModule(node.moduleSpecifier)) {
      const bindings = node.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) {
        for (const { name, propertyName } of bindings.elements) {
          imported.set(name.text, (propertyName ?? name).text);
        }
      } else {
        uses.takesAll = true;
      }
    }
    if (ts.isExportDeclaration(node) && namesModule(node.moduleSpecifier)) {
      uses.takesAll = true;
    }
    if (loadsModule(node)) uses.takesAll = true;
    if (ts.isIdentifier(node) && isReference(node)) {
      const query = imported.get(node.text);
      if (query) uses.names.add(query);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return uses;
}

const ownSources = (sources: Sources) =>
  Object.entries(sources).filter(([file]) => !TEST.test(file));

/** Lists the queries no source outside the tests uses. */
function unused(names: string[], sources: Sources): string[] {
  const used = new Set(
    ownSources(sources).flatMap(([file, source]) => [
      ...usesIn(file, source).names,
    ]),
  );
  return names.filter((name) => !used.has(name));
}

/** Lists the sources outside the tests that take the whole module, which hides what they use. */
const takingAll = (sources: Sources): string[] =>
  ownSources(sources)
    .filter(([file, source]) => usesIn(file, source).takesAll)
    .map(([file]) => file);

const archivist: Sources = Object.fromEntries(
  readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.ts$/.test(file) && !/\.d\.ts$/.test(file))
    .map((file) => [file, readFileSync(join(SRC, file), "utf8")]),
);

const exportedQueries = Object.entries(queries)
  .filter(([, value]) => typeof value === "string")
  .map(([name]) => name);

describe("the queries of queries.pg.ts", () => {
  it("every exported query is used by Archivist's own code", () => {
    expect(exportedQueries).toContain("createFact");
    expect(unused(exportedQueries, archivist)).toEqual([]);
  });

  it("reports a query that is only imported, only shares its name with something else, or is only used by a test", () => {
    const from = 'from "../graph/queries.pg";';
    const using = (body: string) => `import { facts } ${from}\n${body}`;

    expect(unused(["facts"], { "a.ts": using("run(facts, []);") })).toEqual([]);
    expect(unused(["facts"], { "a.ts": using("run({ facts });") })).toEqual([]);
    expect(
      unused(["facts"], {
        "a.ts": `import { facts as all } ${from}\nrun(all);`,
      }),
    ).toEqual([]);

    for (const sources of [
      { "a.ts": using("") },
      { "a.ts": using("answer.facts; const row = { facts: 1 };") },
      { "a.ts": "const facts = []; run(facts);" },
      { "a.ts": 'import { facts } from "./other";\nrun(facts);' },
      { "a.ts": 'run("facts");' },
      { "a.spec.ts": using("run(facts);") },
      { "fact/__tests__/a.ts": using("run(facts);") },
      { "test-utils/a.ts": using("run(facts);") },
    ] as Sources[]) {
      expect([sources, unused(["facts"], sources)]).toEqual([
        sources,
        ["facts"],
      ]);
    }
  });

  it("refuses an import or re-export of the whole queries module, in a sample and in Archivist's sources", () => {
    const taking = [
      'import * as queries from "./queries.pg";',
      'import queries from "./queries.pg";',
      'export * from "../graph/queries.pg";',
      'export { facts } from "../graph/queries.pg";',
      'const queries = require("./queries.pg");',
      'const queries = await import("./queries.pg");',
    ];
    for (const source of taking) {
      expect([source, takingAll({ "a.ts": source })]).toEqual([
        source,
        ["a.ts"],
      ]);
    }
    expect(
      takingAll({ "a.ts": 'import { facts } from "./queries.pg";' }),
    ).toEqual([]);
    expect(takingAll(archivist)).toEqual([]);
  });
});
