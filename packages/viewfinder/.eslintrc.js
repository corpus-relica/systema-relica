module.exports = {
  extends: [
    "eslint:recommended",
    "plugin:react/recommended",
    "plugin:react/jsx-runtime",
    "plugin:react-hooks/recommended",
    "prettier",
    // No size comparisons or arithmetic on UIDs (#27); an error since the
    // package went to text UIDs (#33).
    require.resolve("../../eslint/uid-rules.cjs"),
  ],
  parser: "@typescript-eslint/parser",
  plugins: ["@typescript-eslint"],
  env: {
    browser: true,
    es2021: true,
  },
  settings: {
    react: {
      version: "detect",
    },
  },
  rules: {
    "no-unused-vars": [
      "warn",
      {
        args: "none",
        caughtErrors: "none",
        varsIgnorePattern: "^_",
        ignoreRestSiblings: true,
      },
    ],
    "no-undef": "warn",
    "no-redeclare": "warn",
    "no-case-declarations": "warn",
    "no-empty": "warn",
    "react/prop-types": "off",
    "react/no-unescaped-entities": "warn",
    "react-hooks/exhaustive-deps": "warn",
    "react-hooks/rules-of-hooks": "warn",
    "react/jsx-key": "warn",
  },
};
