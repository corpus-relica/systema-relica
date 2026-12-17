#!/usr/bin/env node

'use strict';

// Checks that every workspace package declares the dependencies listed in
// PINNED with the SAME exact version (#1135). One version means yarn
// installs one hoisted copy, so a schema built by @relica/types or
// @relica/websocket-contracts and a consumer's own `z` are the same zod.

const fs = require('fs');
const path = require('path');

const PINNED = ['zod'];
const SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies'];
const EXACT = /^\d+\.\d+\.\d+$/;

const packagesDir = path.resolve(__dirname, '..', 'packages');
const problems = [];

for (const name of PINNED) {
  const declared = [];
  for (const dir of fs.readdirSync(packagesDir).sort()) {
    const file = path.join(packagesDir, dir, 'package.json');
    if (!fs.existsSync(file)) continue;
    const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const section of SECTIONS) {
      const version = pkg[section] && pkg[section][name];
      if (version) declared.push({ where: `packages/${dir} (${section})`, version });
    }
  }

  for (const { where, version } of declared) {
    if (!EXACT.test(version)) {
      problems.push(`${name}: ${where} declares "${version}", not an exact version`);
    }
  }
  const versions = [...new Set(declared.map((d) => d.version))];
  if (versions.length > 1) {
    problems.push(
      `${name}: declared with ${versions.length} versions:\n` +
        declared.map(({ where, version }) => `    ${version}  ${where}`).join('\n'),
    );
  }
  if (versions.length === 1) {
    console.log(`${name} ${versions[0]}: ${declared.map((d) => d.where).join(', ')}`);
  }
}

if (problems.length) {
  console.error(problems.map((p) => `✗ ${p}`).join('\n'));
  process.exit(1);
}
