#!/usr/bin/env node
import { execSync } from 'node:child_process';

console.log('Running verification checks...');

function run(cmd, desc) {
  try {
    process.stdout.write(`  [..] ${desc}... `);
    execSync(cmd, { stdio: 'pipe' });
    console.log('✓ PASS');
    return true;
  } catch (err) {
    console.log('✗ FAILED');
    const stdout = err.stdout?.toString() || '';
    const stderr = err.stderr?.toString() || '';
    console.error('\n' + (stderr || stdout || err.message).trim() + '\n');
    return false;
  }
}

const typecheckOk = run('pnpm typecheck', '1/3 TypeScript Typecheck');
if (!typecheckOk) process.exit(1);

const testsOk = run('pnpm test', '2/3 Unit Tests (Vitest)');
if (!testsOk) process.exit(1);

const openapiOk = run('pnpm openapi:check', '3/3 OpenAPI Sync');
if (!openapiOk) process.exit(1);

console.log('\n🎉 ALL CHECKS PASSED: Codebase is healthy, types are valid, tests green, and contracts in sync.');
