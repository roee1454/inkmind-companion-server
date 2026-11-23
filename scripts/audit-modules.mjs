#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const MODULES_DIR = 'src/modules';
const MAX_RECOMMENDED_FILE_LINES = 300;
const MIN_MODULE_LINES = 150;

function getAllTsFiles(dir) {
  let results = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results = results.concat(getAllTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      results.push(fullPath);
    }
  }
  return results;
}

const moduleNames = fs
  .readdirSync(MODULES_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);

console.log('='.repeat(70));
console.log(`MODULE AUDIT: ${moduleNames.length} modules detected in ${MODULES_DIR}`);
console.log('='.repeat(70));

const moduleStats = [];
const crossModuleImports = new Map(); // module -> Set<importedModule>
const bloatedFiles = [];
const namingMismatches = [];

for (const mod of moduleNames) {
  const modPath = path.join(MODULES_DIR, mod);
  const files = getAllTsFiles(modPath);
  let totalLines = 0;
  const importedMods = new Set();

  for (const file of files) {
    const relFile = path.relative(modPath, file);
    const content = fs.readFileSync(file, 'utf8');
    const lines = content.split('\n').length;
    totalLines += lines;

    if (lines > MAX_RECOMMENDED_FILE_LINES) {
      bloatedFiles.push({ file: path.relative(MODULES_DIR, file), lines });
    }

    // Check naming convention (file should start with module name or be standard .dto / .module / .controller)
    const baseName = path.basename(file, '.ts').replace(/\.spec$/, '');
    if (
      !baseName.startsWith(mod) &&
      !['dto', 'module', 'controller', 'service', 'rules'].includes(baseName)
    ) {
      namingMismatches.push({ mod, file: path.relative(MODULES_DIR, file) });
    }

    // Track imports from other modules in src/modules/
    const importRegex = /from\s+['"](?:\.\.\/)+([a-zA-Z0-9_-]+)(?:\/.*)?['"]/g;
    let match;
    while ((match = importRegex.exec(content)) !== null) {
      const targetMod = match[1];
      if (targetMod !== mod && moduleNames.includes(targetMod)) {
        importedMods.add(targetMod);
      }
    }
  }

  crossModuleImports.set(mod, importedMods);
  moduleStats.push({ name: mod, fileCount: files.length, totalLines });
}

// 1. Module Sizes & Micro-modules
console.log('\n--- 1. MODULE SUMMARY (Sorted by line count) ---');
moduleStats.sort((a, b) => b.totalLines - a.totalLines);

for (const stat of moduleStats) {
  let flag = '';
  if (stat.totalLines < MIN_MODULE_LINES) {
    flag = '⚠️ [MICRO-MODULE: Candidate for merge]';
  }
  console.log(
    `${stat.name.padEnd(24)} | ${stat.fileCount.toString().padStart(2)} files | ${stat.totalLines
      .toString()
      .padStart(5)} lines  ${flag}`,
  );
}

// 2. Bloated Files (> 300 lines)
console.log(`\n--- 2. OVER-SIZED FILES (> ${MAX_RECOMMENDED_FILE_LINES} lines) ---`);
if (bloatedFiles.length === 0) {
  console.log('None! All files within healthy size.');
} else {
  bloatedFiles.sort((a, b) => b.lines - a.lines);
  for (const b of bloatedFiles) {
    console.log(`  ${b.lines.toString().padStart(4)} lines: ${b.file}`);
  }
}

// 3. Circular Dependencies Detection
console.log('\n--- 3. CIRCULAR MODULE DEPENDENCIES ---');
let circularFound = 0;
for (const [modA, targetsA] of crossModuleImports.entries()) {
  for (const modB of targetsA) {
    const targetsB = crossModuleImports.get(modB);
    if (targetsB && targetsB.has(modA) && modA < modB) {
      console.log(`  🔴 CIRCLE: ${modA} <===> ${modB}`);
      circularFound++;
    }
  }
}
if (circularFound === 0) {
  console.log('No direct circular module dependencies detected.');
}

console.log('\n' + '='.repeat(70));
