"use strict";

/**
 * The selectors behind eslint/uid-rules.cjs (#27): see that file for what
 * they flag, why, and their limits. Kept apart so the rule's test can load
 * them (ESLint refuses unknown keys on a config).
 *
 * Each selector matches the expression itself (the call, the comparison),
 * by the attribute paths of its operands, so `a.uid - b.uid` is reported
 * once. ESLint 8's esquery has no `:has(> …)`, hence paths, not children.
 * esquery regexes can't contain "/", so the divide operator is a string.
 */

/** Identifier and property names that hold a UID. */
const UID_NAME = "^(uid|uids|UID|UIDs)$|_(uid|UID)s?$|[a-z0-9](Uid|UID)s?$";

/** Properties that hold UIDs under other names (#26's codemod missed them). */
const EXTRA_UID_PROPERTIES = [
  "members",
  "ends",
  "definedOn",
  "via",
  "found",
  "excluded",
  "under",
];

const PROPERTY_NAME = `${UID_NAME}|^(${EXTRA_UID_PROPERTIES.join("|")})$`;

/**
 * Attribute tests: the node at `path` is a UID, a UID-named identifier or a
 * non-computed UID-named property (`row.fact_uid`, `tree.ends`).
 */
const uidAt = (path) => [
  `[${path}.type='Identifier'][${path}.name=/${UID_NAME}/]`,
  `[${path}.type='MemberExpression'][${path}.computed=false][${path}.property.name=/${PROPERTY_NAME}/]`,
];

/** `node` with a UID at any of `paths`. */
const withUidAt = (node, paths) =>
  `${node}:matches(${paths.flatMap(uidAt).join(", ")})`;

const OPERANDS = ["left", "right"];
const FIRST_ARGUMENT = ["arguments.0"];
const FIRST_ARGUMENTS = [
  "arguments.0",
  "arguments.1",
  "arguments.0.argument",
  "arguments.1.argument",
];

/** A number literal on either side. */
const NUMBER_LITERAL = `:matches([left.type='Literal'][left.raw=/^-?[0-9]/], [right.type='Literal'][right.raw=/^-?[0-9]/])`;

const PREDICATES =
  "Use a predicate from @relica/types (isTempUid, isStoredUid, isLibraryCollection, isDateUid, isMintedFactUid, uidClassOf) or compareUids/lowestUid, or the SQL twin (#27).";

const ARITHMETIC = `UID: no arithmetic on a UID: it is text. ${PREDICATES}`;

const selectors = [
  {
    selector: withUidAt(
      "CallExpression[callee.name=/^(Number|parseInt|parseFloat|isNaN|isFinite|BigInt)$/]",
      FIRST_ARGUMENT,
    ),
    message: `UID: a UID is text ("730000" or "#34E-1"), never a number: Number(), parseInt(), isNaN() and the like answer NaN for "#34E-1". ${PREDICATES}`,
  },
  {
    selector: withUidAt(
      "CallExpression[callee.object.name='Number'][callee.property.name=/^(isNaN|isInteger|isSafeInteger|isFinite|parseInt|parseFloat)$/]",
      FIRST_ARGUMENT,
    ),
    message:
      "UID: a UID is text, so Number.isInteger() and the like answer false for every UID. Test its shape: isUid, isDigitUid or a predicate from @relica/types (#27).",
  },
  {
    selector: withUidAt("UnaryExpression[operator=/^[-+]$/]", ["argument"]),
    message: `UID: unary + or - turns a UID into a number, NaN for "#34E-1". ${PREDICATES}`,
  },
  {
    selector: withUidAt("BinaryExpression[operator=/^(<|>|<=|>=)$/]", OPERANDS),
    message: `UID: < and > compare UIDs as text ("1000000000" < "730000") or as NaN (always false). ${PREDICATES}`,
  },
  {
    selector: withUidAt("BinaryExpression[operator=/^[-*%]$/]", OPERANDS),
    message: ARITHMETIC,
  },
  {
    selector: withUidAt('BinaryExpression[operator="/"]', OPERANDS),
    message: ARITHMETIC,
  },
  {
    selector: withUidAt(
      `BinaryExpression[operator=/^[!=]==?$/]${NUMBER_LITERAL}`,
      OPERANDS,
    ),
    message:
      'UID: a UID is text, so it never equals a number: compare with the UID as text ("730000", or a constant from @relica/types\' uid-constants) (#26, #27).',
  },
  {
    selector: withUidAt(
      "CallExpression[callee.object.name='Math'][callee.property.name=/^(min|max)$/]",
      FIRST_ARGUMENTS,
    ),
    message:
      'UID: Math.min/max read UIDs as numbers (NaN for "#34E-1"). Use lowestUid or compareUids from @relica/types (#27).',
  },
  {
    selector: withUidAt(
      "CallExpression[arguments.length=0][callee.property.name='sort']",
      ["callee.object"],
    ),
    message:
      'UID: sort() with no comparator sorts UIDs as text ("1000000000" before "730000"). Pass compareUids from @relica/types (#27).',
  },
];

/** Test files: they build fixtures and assert on numbers, so they are exempt for now. */
const TEST_FILES = [
  "**/*.spec.ts",
  "**/*.spec.tsx",
  "**/*.test.ts",
  "**/*.test.tsx",
  "**/__tests__/**",
  "**/test/**",
  "**/content-checks/**",
];

/**
 * The shareable config at `severity`, tests exempt. The exemption is an
 * override inside the shared config, so a package must not set the rule's
 * severity in its own `rules`: that comes after the override and switches
 * the rule back on in tests. It extends uid-rules.cjs (error) or
 * uid-rules-warn.cjs (warn) instead.
 */
const uidRulesConfig = (severity) => ({
  rules: {
    "no-restricted-syntax": [severity, ...selectors],
  },
  overrides: [
    {
      files: TEST_FILES,
      rules: { "no-restricted-syntax": "off" },
    },
  ],
});

module.exports = {
  UID_NAME,
  EXTRA_UID_PROPERTIES,
  TEST_FILES,
  selectors,
  uidRulesConfig,
};
