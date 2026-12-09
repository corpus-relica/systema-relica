"use strict";

/**
 * eslint/uid-rules.cjs at warn (#27), for a package whose UID sites are
 * still to convert (#30-#34). When they are, the package extends
 * uid-rules.cjs instead. See uid-rules.cjs for what the rule flags.
 */
const { uidRulesConfig } = require("./uid-selectors.cjs");

module.exports = uidRulesConfig("warn");
