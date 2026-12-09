/**
 * The UID lint rule (#27, eslint/uid-rules.cjs): what it flags, what it
 * leaves alone, and that a site can be excused with a reason. Run through
 * ESLint's Linter on plain JavaScript, so no TypeScript parser is needed.
 */
import { Linter } from "eslint";
import path from "path";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { selectors } = require(
  path.resolve(__dirname, "../../../../eslint/uid-selectors.cjs"),
);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const config = require(
  path.resolve(__dirname, "../../../../eslint/uid-rules.cjs"),
);

const linter = new Linter();
const lint = (code: string) =>
  linter.verify(code, {
    parserOptions: { ecmaVersion: 2022, sourceType: "module" },
    rules: { "no-restricted-syntax": ["error", ...selectors] },
  });

const flagged = (code: string) =>
  lint(code).filter((m) => m.ruleId === "no-restricted-syntax");

describe("the UID lint rule", () => {
  it("is one rule, at error, off in tests", () => {
    expect(config.rules["no-restricted-syntax"][0]).toBe("error");
    expect(config.overrides[0].rules["no-restricted-syntax"]).toBe("off");
  });

  it.each([
    // Turning a UID into a number.
    "Number(uid)",
    "Number(row.fact_uid)",
    "parseInt(kindUid, 10)",
    "parseFloat(req.params.uid)",
    "isNaN(collectionUID)",
    "isFinite(uid)",
    "BigInt(fact.rh_object_uid)",
    "Number.isInteger(uid)",
    "Number.isSafeInteger(scope.defaultCollectionUid)",
    "Number.isNaN(UID)",
    "+uid",
    "-row.lh_object_uid",
    // Comparing or computing by size.
    "uid < 1000000000",
    "row.collection_uid >= 1e9",
    "15000000 <= uid",
    "fact.fact_uid > lastUid",
    "a.uid - b.uid",
    "uid * 2",
    "uid / 10",
    "uid % 100",
    "x < METHOD_KIND_UID",
    // A UID never equals a number.
    "row.rel_type_uid === 1146",
    "1225 == fact.rel_type_uid",
    "uid !== 0",
    // Min, max and plain sort.
    "Math.min(...uids)",
    "Math.max(a.uid, b.uid)",
    "Math.min(...row.members)",
    "uids.sort()",
    "scope.visibleCollectionUids.sort()",
    // Properties that hold UIDs under other names.
    "Number(tree.ends)",
    "Number(node.definedOn)",
    "step.via < 2000",
  ])("flags %s", (code) => {
    expect(flagged(code)).toHaveLength(1);
    expect(flagged(code)[0].message).toMatch(/^UID: /);
  });

  it.each([
    // Not UIDs, or not by size.
    "Number(count)",
    "fluid < 3",
    "liquid - 1",
    "page * size",
    "uid === other.uid",
    "uid === '730000'",
    "row.rel_type_uid === SPECIALIZATION",
    "`${uid}:lineage`",
    "'uid:' + uid",
    "uids.sort(compareUids)",
    "uids.length > 0",
    "isTempUid(uid)",
    "compareUids(a.uid, b.uid) < 0",
    "Math.min(...counts)",
    // A plain local named like a property on the extra list.
    "Number(found)",
    "ends < 3",
  ])("leaves %s alone", (code) => {
    expect(flagged(code)).toHaveLength(0);
  });

  it("accepts a site excused with a reason", () => {
    const code = [
      "// eslint-disable-next-line no-restricted-syntax -- uid: a counter, not a UID",
      "const next = nextUid + 1, over = nextUid > 99;",
    ].join("\n");
    expect(flagged(code)).toHaveLength(0);
    expect(flagged("const over = nextUid > 99;")).toHaveLength(1);
  });
});
