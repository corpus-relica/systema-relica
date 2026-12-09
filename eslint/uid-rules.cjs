"use strict";

/**
 * No arithmetic or size comparison on UIDs (#27).
 *
 * A UID is text (#26): "730000", or a Gellish 2020 number "#34E-1". A rule
 * written as a number range doesn't fail on text, it quietly answers wrong:
 * "1000000000" < "730000" is true, Number("#34E-1") and isNaN's argument
 * are NaN, and NaN compares false either way round. So UIDs are tested
 * with the predicates in @relica/types (isTempUid, isLibraryCollection,
 * isDateUid, isMintedFactUid, compareUids, ...) or their SQL twins, never
 * with Number(), parseInt(), +, <, > or arithmetic.
 *
 * Every package extends this file:
 *
 *   extends: [require.resolve("../../eslint/uid-rules.cjs")]
 *
 * A package whose sites are still to convert (#30-#34) lowers it with
 * `"no-restricted-syntax": "warn"`, which keeps these selectors.
 *
 * LIMITS. `Uid` is a plain string, so a UID is recognised by its NAME:
 * - an identifier or property named uid/uids, or ending in _uid, _UID,
 *   Uid or UID (fact_uid, kindUid, collectionUID, METHOD_KIND_UID; not
 *   "fluid");
 * - a property named in EXTRA_UID_PROPERTIES (UIDs under other names that
 *   #26's codemod missed).
 * A UID under any other name is missed: add the name here. A number counter
 * with a UID-like name (nextUid) is flagged: rename it, or excuse it.
 * Comparing two UIDs (uidA < uidB) compiles, so this rule is its only guard;
 * a UID compared with a number literal is a compile error too, except on
 * `any` rows.
 *
 * EXCUSING A SITE. A line that is right as it is says why:
 *
 *   // eslint-disable-next-line no-restricted-syntax -- uid: <reason>
 *
 * Tests are exempt for now (they build fixtures and assert on numbers).
 */

const { selectors } = require("./uid-selectors.cjs");

module.exports = {
  rules: {
    "no-restricted-syntax": ["error", ...selectors],
  },
  overrides: [
    {
      // Tests build fixtures and assert on numbers; exempt for now.
      files: [
        "**/*.spec.ts",
        "**/*.spec.tsx",
        "**/*.test.ts",
        "**/*.test.tsx",
        "**/__tests__/**",
        "**/test/**",
        "**/content-checks/**",
      ],
      rules: { "no-restricted-syntax": "off" },
    },
  ],
};
