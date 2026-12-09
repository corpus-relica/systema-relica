module.exports = {
  parser: "@typescript-eslint/parser",
  parserOptions: {
    project: "tsconfig.json",
    tsconfigRootDir: __dirname,
    sourceType: "module",
  },
  plugins: ["@typescript-eslint/eslint-plugin", "boundaries"],
  extends: [
    "plugin:@typescript-eslint/recommended",
    "plugin:boundaries/recommended",
    "plugin:prettier/recommended",
    // No size comparisons or arithmetic on UIDs (#27): a warning until
    // the package's own text-UID issue converts its sites, then uid-rules.cjs.
    require.resolve("../../eslint/uid-rules-warn.cjs"),
  ],
  root: true,
  env: {
    node: true,
    jest: true,
  },
  ignorePatterns: [".eslintrc.js", "dist", "node_modules"],
  rules: {
    "@typescript-eslint/interface-name-prefix": "off",
    "@typescript-eslint/explicit-function-return-type": "off",
    "@typescript-eslint/explicit-module-boundary-types": "off",
    "@typescript-eslint/no-explicit-any": "warn",
    "@typescript-eslint/ban-ts-comment": "warn",
    "@typescript-eslint/ban-types": "warn",
    "@typescript-eslint/no-unused-vars": [
      "error",
      {
        args: "none",
        caughtErrors: "none",
        varsIgnorePattern: "^_",
        ignoreRestSiblings: true,
      },
    ],
    "prettier/prettier": "error",
    "prefer-const": "error",
    "boundaries/element-types": [
      "error",
      {
        default: "disallow",
        rules: [
          {
            from: "gateway",
            allow: ["orchestration", "types"],
          },
          {
            from: "orchestration",
            allow: ["domains", "foundation", "types"],
          },
          {
            from: "domains",
            allow: ["foundation", "types"],
          },
          {
            from: "foundation",
            allow: ["types"],
          },
        ],
      },
    ],
  },
  settings: {
    "boundaries/elements": [
      {
        type: "gateway",
        pattern: "src/websocket/**/*",
      },
      {
        type: "orchestration",
        pattern: "src/orchestration/**/*",
      },
      {
        type: "domains",
        pattern:
          "src/(physical-object|aspect|role|relation|occurrence|temporal|model-retrieval|validation)/**/*",
      },
      {
        type: "foundation",
        pattern: "src/foundation/**/*",
      },
      {
        type: "types",
        pattern: "src/types/**/*",
      },
    ],
  },
};
