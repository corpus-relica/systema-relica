#!/usr/bin/env node

'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const PACKAGE_JSON = path.resolve(__dirname, '..', 'package.json');

function exec(cmd) {
  return execSync(cmd, { encoding: 'utf8' }).trim();
}

function checkCleanWorkingTree() {
  const status = exec('git status --porcelain');
  if (status) {
    console.error('Error: Working tree is not clean. Commit or stash changes before bumping version.');
    console.error('\nDirty files:');
    console.error(status);
    process.exit(1);
  }
}

function bump(segment) {
  checkCleanWorkingTree();

  const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON, 'utf8'));
  const oldVersion = pkg.version;
  const [major, minor, patch] = oldVersion.split('.').map(Number);

  let newVersion;
  if (segment === 'major') newVersion = `${major + 1}.0.0`;
  else if (segment === 'minor') newVersion = `${major}.${minor + 1}.0`;
  else newVersion = `${major}.${minor}.${patch + 1}`;

  pkg.version = newVersion;
  fs.writeFileSync(PACKAGE_JSON, JSON.stringify(pkg, null, 2) + '\n');

  execSync(`git add "${PACKAGE_JSON}"`);
  execSync(`git commit -m "🔧 chore(release): bump version to ${newVersion}"`);

  console.log(`${oldVersion} → ${newVersion}`);
}

const segment = process.argv[2] || 'patch';
if (!['patch', 'minor', 'major'].includes(segment)) {
  console.error(`Unknown segment "${segment}". Use: patch, minor, or major`);
  process.exit(1);
}

bump(segment);
