#!/usr/bin/env node
/**
 * Helper script to run a single test file with proper setup
 * Usage: npx ts-node src/test-single.ts <test-file-path>
 * Example: npx ts-node src/test-single.ts src/graph/graph.service.spec.ts
 */

import { execSync } from 'child_process';
import * as path from 'path';

const testFile = process.argv[2];

if (!testFile) {
  console.error('Please provide a test file path');
  console.error('Usage: npx ts-node src/test-single.ts <test-file-path>');
  process.exit(1);
}

console.log(`Running single test file: ${testFile}`);
console.log('---');

try {
  // Run jest with specific configuration
  const command = `npx jest --testPathPattern="${testFile}" --runInBand --detectOpenHandles --forceExit --testTimeout=5000`;
  
  console.log(`Executing: ${command}`);
  console.log('---');
  
  execSync(command, {
    stdio: 'inherit',
    cwd: path.resolve(__dirname, '..')
  });
} catch (error) {
  console.error('Test failed or was interrupted');
  process.exit(1);
}