import { readdirSync, readFileSync } from "fs";
import { join, relative } from "path";
import * as ts from "typescript";

const SRC = join(__dirname, "..");
const AODF = join(__dirname, "..", "..", "AODF.md");
const SECTION = "## READS ACROSS COLLECTIONS";
const NAMES_HEADING = "### Names that read every collection";
const HEADER = "| File | Symbols | Reads | Affects others | Covered by |";

const KINDS = ["sql", "cache", "helper", "scope"] as const;
type Kind = (typeof KINDS)[number];

const FACT_TABLES =
  /(?<!\bDELETE\s+)\b(?:FROM|JOIN)\s+(?:public\.)?(?:facts|fact_history|fact_rows|entities|entity_embeddings)\b/i;
const CACHE_READERS =
  /^(?:lineageOf|allDescendantsOf|hasSubtype|coneOf|conesOf)$/;
const CACHE_KEY = /\brlc:entity:/;
const INTERNAL = /^_\w+Internal$/;
const SCOPE_NAME = /^(?:visible\w*|scope|callerScope|collections)$/;
const SCOPE_VALUE = /\b(?:visible(?:Collections)?|collections)\b/;
const RUNS_QUERY = /^exec(?:Write)?Query$/;
const NOT_A_READ = /^(?:JSON\.stringify|Object\.create)$/;

const AFFECTS =
  /^(?:no|(?:sees|is refused|runs)(?:, (?:sees|is refused|runs))*)$/;
const COVERED = /^(?:#\d+(?:, #\d+)*(?::? .+)?|safe: \S.{9,})$/;

type Reads = Map<string, number>;

const keyOf = (file: string, symbol: string, kind: Kind) =>
  `${file} ${symbol} ${kind}`;

const isFunction = (node: ts.Node | undefined): boolean =>
  !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

const isEmpty = (node: ts.Node): boolean =>
  node.kind === ts.SyntaxKind.NullKeyword ||
  (ts.isIdentifier(node) && node.text === "undefined");

const lastName = (node: ts.Node): string =>
  ts.isPropertyAccessExpression(node)
    ? node.name.text
    : ts.isIdentifier(node)
      ? node.text
      : "";

const isTopLevelVariable = (node: ts.Node): node is ts.VariableDeclaration =>
  ts.isVariableDeclaration(node) &&
  ts.isVariableStatement(node.parent.parent) &&
  ts.isSourceFile(node.parent.parent.parent);

function nameOfContainer(node: ts.Node): string | null {
  if (ts.isConstructorDeclaration(node)) return "constructor";
  const names =
    ts.isMethodDeclaration(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isAccessor(node) ||
    ts.isPropertyDeclaration(node) ||
    isTopLevelVariable(node) ||
    ((ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) &&
      isFunction(node.initializer));
  if (!names) return null;
  return (node as ts.NamedDeclaration).name?.getText() ?? null;
}

/** Names the innermost function, method or object member a node is in, by its path within the file. */
function symbolOf(node: ts.Node): string {
  const names: string[] = [];
  for (let at: ts.Node | undefined = node; at; at = at.parent) {
    const name = nameOfContainer(at);
    if (name) names.unshift(name);
  }
  return names.join(".") || "(file)";
}

const isText = (node: ts.Node): boolean =>
  ts.isStringLiteral(node) ||
  ts.isNoSubstitutionTemplateLiteral(node) ||
  ts.isTemplateExpression(node);

function isEmptyScope(node: ts.Node): boolean {
  if (ts.isCallExpression(node)) {
    if (NOT_A_READ.test(node.expression.getText())) return false;
    return node.arguments.some(
      (argument) =>
        argument.kind === ts.SyntaxKind.NullKeyword ||
        (ts.isArrayLiteralExpression(argument) &&
          argument.elements.some(isEmpty)),
    );
  }
  if (ts.isConditionalExpression(node)) {
    const { whenTrue, whenFalse } = node;
    return (
      (isEmpty(whenFalse) && SCOPE_VALUE.test(whenTrue.getText())) ||
      (isEmpty(whenTrue) && SCOPE_VALUE.test(whenFalse.getText()))
    );
  }
  if (ts.isPropertyAssignment(node)) {
    return isEmpty(node.initializer) && SCOPE_NAME.test(node.name.getText());
  }
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    return (
      (operator === ts.SyntaxKind.QuestionQuestionToken ||
        operator === ts.SyntaxKind.BarBarToken) &&
      isEmpty(node.right) &&
      SCOPE_NAME.test(lastName(node.left))
    );
  }
  return (
    ts.isParameter(node) &&
    !!node.initializer &&
    isEmpty(node.initializer) &&
    SCOPE_NAME.test(node.name.getText())
  );
}

const runsNamedQuery = (node: ts.Node): boolean =>
  ts.isCallExpression(node) &&
  RUNS_QUERY.test(lastName(node.expression)) &&
  !!node.arguments[0] &&
  ts.isStringLiteral(node.arguments[0]) &&
  /^\w+$/.test(node.arguments[0].text);

function usesName(node: ts.Node, names: Set<string>): boolean {
  if (!ts.isIdentifier(node)) return false;
  const { parent } = node;
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) {
    return false;
  }
  const isDeclared =
    "name" in parent &&
    parent.name === node &&
    !ts.isPropertyAccessExpression(parent);
  if (isDeclared) return false;
  if (INTERNAL.test(node.text) || names.has(node.text)) return true;
  return (
    ts.isPropertyAccessExpression(parent) &&
    parent.name === node &&
    names.has(`${lastName(parent.expression)}.${node.text}`)
  );
}

/** Counts, by file, symbol and kind, the reads of a source that can cross collections. */
function readsIn(file: string, source: string, names: Set<string>): Reads {
  const reads: Reads = new Map();
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const add = (node: ts.Node, kind: Kind) => {
    const key = keyOf(file, symbolOf(node), kind);
    reads.set(key, (reads.get(key) ?? 0) + 1);
  };
  const visit = (node: ts.Node, inSql: boolean) => {
    const text = isText(node) ? node.getText() : "";
    const isSql = !inSql && FACT_TABLES.test(text);
    if (isSql) add(node, "sql");
    if (!inSql && CACHE_KEY.test(text)) add(node, "cache");
    if (
      ts.isCallExpression(node) &&
      CACHE_READERS.test(lastName(node.expression))
    ) {
      add(node, "cache");
    }
    if (usesName(node, names) || runsNamedQuery(node)) add(node, "helper");
    if (isEmptyScope(node)) add(node, "scope");
    ts.forEachChild(node, (child) => visit(child, inSql || isSql));
  };
  visit(tree, false);
  return reads;
}

interface Row {
  file: string;
  symbols: string;
  reads: string;
  affects: string;
  covered: string;
}

interface List {
  rows: Row[];
  names: Set<string>;
}

/** Reads the list of reads, and the names that read every collection, out of the document. */
function listIn(document: string): List {
  const start = document.indexOf(`\n${SECTION}`);
  if (start < 0) return { rows: [], names: new Set() };
  const rest = document.slice(start + 1);
  const end = rest.slice(SECTION.length).search(/\n## /);
  const section = end < 0 ? rest : rest.slice(0, SECTION.length + end);
  const rows: Row[] = [];
  let inTable = false;
  for (const line of section.split("\n")) {
    if (line.trim() === HEADER) inTable = true;
    else if (!line.startsWith("|")) inTable = false;
    else if (inTable && !/^\|[-| ]+\|$/.test(line)) {
      const [file, symbols, reads, affects, covered] = line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim());
      rows.push({
        file: (file ?? "").replace(/`/g, ""),
        symbols: symbols ?? "",
        reads: reads ?? "",
        affects: affects ?? "",
        covered: covered ?? "",
      });
    }
  }
  const [, after = ""] = section.split(`\n${NAMES_HEADING}`);
  const list = after.split(/\n### /)[0];
  const names = new Set(
    [...list.matchAll(/`([\w.]+)`/g)].map(([, name]) => name),
  );
  return { rows, names };
}

/** Answers the reads a row lists; a symbols cell it can't read throws. */
function readsOf(row: Row): Reads {
  const reads: Reads = new Map();
  for (const entry of row.symbols.split(";")) {
    const match = entry.trim().match(/^`([^`]+)` (.+)$/);
    if (!match) throw new Error(`${row.file}: can't read "${entry.trim()}"`);
    for (const part of match[2].split(",")) {
      const [, kind, count] = part.trim().match(/^(\w+)(?: ×(\d+))?$/) ?? [];
      if (!KINDS.includes(kind as Kind)) {
        throw new Error(`${row.file} ${match[1]}: no kind "${part.trim()}"`);
      }
      reads.set(keyOf(row.file, match[1], kind as Kind), Number(count ?? 1));
    }
  }
  return reads;
}

/** Says where the code and the list disagree. */
function differences(found: Reads, rows: Row[]): string[] {
  const problems: string[] = [];
  const listed: Reads = new Map();
  for (const row of rows) {
    for (const [key, count] of readsOf(row)) {
      if (listed.has(key)) problems.push(`${key}: listed twice`);
      listed.set(key, count);
    }
  }
  for (const [key, count] of found) {
    if (!listed.has(key)) {
      problems.push(`${key} ×${count}: not listed. ${WHAT_TO_DO}`);
    } else if (listed.get(key) !== count) {
      problems.push(
        `${key}: ${count} in the code, ${listed.get(key)} listed. ${WHAT_TO_DO}`,
      );
    }
  }
  for (const key of listed.keys()) {
    if (!found.has(key)) problems.push(`${key}: listed, but not in the code`);
  }
  return problems;
}

const WHAT_TO_DO =
  "Say in AODF.md, READS ACROSS COLLECTIONS, whether it can change what another user sees, is refused or runs, and which issue covers it or why it is safe.";

/** Says which rows leave out a verdict. */
function unjudged(rows: Row[]): string[] {
  return rows.flatMap(({ file, symbols, reads, affects, covered }) => {
    const row = `${file} ${symbols}`;
    const problems: string[] = [];
    if (!reads) problems.push(`${row}: doesn't say what it reads`);
    if (!AFFECTS.test(affects)) {
      problems.push(`${row}: doesn't say whether it affects others`);
    }
    if (!COVERED.test(covered)) {
      problems.push(`${row}: names neither an issue nor a reason`);
    }
    return problems;
  });
}

const sourceFiles = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter(
    (file) =>
      /\.ts$/.test(file) &&
      !/\.spec\.ts$|\.d\.ts$/.test(file) &&
      !/(?:^|\/)(?:__tests__|test-utils)\//.test(file),
  )
  .map((file) => relative(SRC, join(SRC, file)))
  .sort();

const list = listIn(readFileSync(AODF, "utf8"));

/** Counts the reads of every Archivist source. */
function readsInArchivist(): Reads {
  const all: Reads = new Map();
  for (const file of sourceFiles) {
    const source = readFileSync(join(SRC, file), "utf8");
    for (const [key, count] of readsIn(file, source, list.names)) {
      all.set(key, count);
    }
  }
  return all;
}

const found = readsInArchivist();

const sample = (source: string, names: string[] = []) =>
  Object.fromEntries(readsIn("a.ts", source, new Set(names)));

const row = (over: Partial<Row> = {}): Row => ({
  file: "a.ts",
  symbols: "`read` sql",
  reads: "facts",
  affects: "no",
  covered: "safe: the caller's collections are passed in",
  ...over,
});

describe("the detector of reads across collections", () => {
  it("finds each kind of read in sample sources", () => {
    expect(
      sample(`
const query = \`SELECT * FROM facts\`;
class A {
  read() { return this.db.run("select 1 from x join fact_rows r on true"); }
  drop() { return this.db.run("DELETE FROM facts"); }
}`),
    ).toEqual({ "a.ts query sql": 1, "a.ts read sql": 1 });

    expect(
      sample(`
class A {
  kinds = async () => this.cache.allDescendantsOf("1146");
  raw(uid) { return this.redis.get(\`rlc:entity:\${uid}:lineage\`); }
}`),
    ).toEqual({ "a.ts kinds cache": 1, "a.ts raw cache": 1 });

    expect(
      sample(
        `
import { everything } from "./queries";
class A {
  one(uid) { return this.base._getFactInternal(uid); }
  two() { return this.db.execQuery(everything, []); }
  three() { return this.registry.lookup("x"); }
  four() { return this.other.lookup("x"); }
  five(uid) { return this.db.execQuery("entity", [uid]); }
}`,
        ["everything", "registry.lookup"],
      ),
    ).toEqual({
      "a.ts one helper": 1,
      "a.ts two helper": 1,
      "a.ts three helper": 1,
      "a.ts five helper": 1,
    });

    expect(
      sample(`
class A {
  argument(uid) { return this.facts(uid, null); }
  inParameters(uid) { return this.db.execQuery(q, [uid, null]); }
  nullish(data) { return this.lineage(data.visibleCollections || null); }
  ternary(visibleCollections) {
    return { visibleCollections: visibleCollections?.length ? visibleCollections : null };
  }
  asUndefined(ctx) {
    return ctx.visibleCollections.length > 0
      ? { collections: ctx.visibleCollections }
      : undefined;
  }
  asProperty(uid) { return this.facts({ uid, visibleCollections: null }); }
  byDefault(uid, visibleCollections = null) { return uid; }
  notAScope(a) { return JSON.stringify(a, null, 2) + (a.name ?? null); }
}`),
    ).toEqual({
      "a.ts argument scope": 1,
      "a.ts inParameters scope": 1,
      "a.ts nullish scope": 1,
      "a.ts ternary scope": 1,
      "a.ts asUndefined scope": 1,
      "a.ts asProperty scope": 1,
      "a.ts byDefault scope": 1,
    });
  });

  it("names the innermost member of an object of functions", () => {
    expect(
      sample(`
export const CHECKS = {
  one: async (db) => db.run("SELECT 1 FROM facts"),
  two(db) { return db.run("SELECT 2 FROM facts"); },
};`),
    ).toEqual({ "a.ts CHECKS.one sql": 1, "a.ts CHECKS.two sql": 1 });
  });

  it("fails on a read that is not listed", () => {
    const reads = readsIn(
      "a.ts",
      'const q = "SELECT 1 FROM facts";',
      new Set(),
    );
    expect(differences(reads, [])).toEqual([
      expect.stringMatching(/^a\.ts q sql ×1: not listed/),
    ]);
    expect(differences(reads, [row({ symbols: "`q` sql" })])).toEqual([]);
  });

  it("fails on a listed read that no longer exists", () => {
    expect(differences(new Map(), [row()])).toEqual([
      "a.ts read sql: listed, but not in the code",
    ]);
  });

  it("fails on a second read added to a listed symbol", () => {
    const twice = readsIn(
      "a.ts",
      'function read() { one("SELECT 1 FROM facts"); two("SELECT 2 FROM facts"); }',
      new Set(),
    );
    expect(differences(twice, [row()])).toEqual([
      expect.stringMatching(/^a\.ts read sql: 2 in the code, 1 listed/),
    ]);
    expect(differences(twice, [row({ symbols: "`read` sql ×2" })])).toEqual([]);
  });

  it("refuses an entry with neither an issue nor a reason", () => {
    for (const covered of ["", "safe:", "safe: ok", "todo", "scoped"]) {
      expect(unjudged([row({ covered })])).toHaveLength(1);
    }
    expect(unjudged([row(), row({ covered: "#190, #195" })])).toEqual([]);
  });

  it("refuses an entry that doesn't say whether it affects others", () => {
    for (const affects of ["", "maybe", "yes"]) {
      expect(unjudged([row({ affects, covered: "#190" })])).toHaveLength(1);
    }
    expect(unjudged([row({ affects: "sees, runs", covered: "#190" })])).toEqual(
      [],
    );
  });
});

describe("the reads across collections in Archivist", () => {
  it("AODF has the list of reads across collections", () => {
    expect(list.rows.length).toBeGreaterThan(30);
    expect(list.names.size).toBeGreaterThan(5);
  });

  it("every read in Archivist is listed and nothing else", () => {
    expect(sourceFiles.length).toBeGreaterThan(100);
    expect(differences(found, list.rows)).toEqual([]);
  });

  it("every listed read names an issue or a reason", () => {
    expect(list.rows.length).toBeGreaterThan(0);
    expect(unjudged(list.rows)).toEqual([]);
  });

  it("every name that reads every collection is still used", () => {
    const sources = sourceFiles.map((file) =>
      readFileSync(join(SRC, file), "utf8"),
    );
    const unused = [...list.names].filter((name) => {
      const word = new RegExp(`\\b${name.split(".").pop()}\\b`);
      return !sources.some((source) => word.test(source));
    });
    expect(unused).toEqual([]);
  });

  it("finds the known reads whose scope can be empty in the real code", () => {
    const known = [
      ["search/search.service.ts", "executeSearch"],
      ["entity/entity.service.ts", "factsInvolving"],
      [
        "method-runtime/dsl/method-interpreter.service.ts",
        "executeQueryBinding",
      ],
      ["websocket/handlers/lineage.handlers.ts", "handleLineageGet"],
    ];
    for (const [file, symbol] of known) {
      expect([file, symbol, found.has(keyOf(file, symbol, "scope"))]).toEqual([
        file,
        symbol,
        true,
      ]);
    }
  });
});
