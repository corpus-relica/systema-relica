module.exports = {
  root: true,
  env: { browser: true, es2020: true },
  extends: [
    "eslint:recommended",
    "plugin:@typescript-eslint/recommended",
    "plugin:react-hooks/recommended",
    // No size comparisons or arithmetic on UIDs (#27): a warning until
    // the package's own text-UID issue converts its sites, then uid-rules.cjs.
    require.resolve("../../eslint/uid-rules-warn.cjs"),
  ],
  ignorePatterns: [
    "dist",
    ".eslintrc.cjs",
    "src/overlays/examples/**",
    "src/overlays/__tests__/**",
  ],
  parser: "@typescript-eslint/parser",
  plugins: ["react-refresh"],
  rules: {
    "@typescript-eslint/ban-ts-comment": "warn",
    "@typescript-eslint/no-explicit-any": "warn",
    "@typescript-eslint/no-unused-vars": [
      "warn",
      {
        args: "none",
        caughtErrors: "none",
        varsIgnorePattern: "^_",
        ignoreRestSiblings: true,
      },
    ],
    "@typescript-eslint/ban-types": "warn",
    "@typescript-eslint/no-var-requires": "warn",
    "prefer-const": "warn",
    "react-hooks/rules-of-hooks": "warn",
    "react-hooks/exhaustive-deps": "warn",
    "react-refresh/only-export-components": [
      "warn",
      { allowConstantExport: true },
    ],
  },
};
