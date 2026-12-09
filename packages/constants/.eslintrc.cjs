/**
 * Lint for this package: the shared UID rule (#27) only, at error. A
 * UID is text; see ../../eslint/uid-rules.cjs.
 */
module.exports = {
  root: true,
  parser: "@typescript-eslint/parser",
  parserOptions: { ecmaVersion: 2022, sourceType: "module" },
  extends: [require.resolve("../../eslint/uid-rules.cjs")],
  ignorePatterns: ["dist", "node_modules"],
};
