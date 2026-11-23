// Rewrites the module table of docs/code-map.md from the tree.
// Run: node scripts/code-map.mjs
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const modules = join('src', 'modules');
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : []; });
const firstParagraph = (dir) => {
  const file = join(dir, 'README.md');
  if (!existsSync(file)) return '';
  const lines = readFileSync(file, 'utf8').split('\n').slice(1);
  const text = lines.join('\n').trim().split('\n\n')[0] ?? '';
  return text.replace(/\s+/g, ' ').replace(/`/g, '').slice(0, 150);
};
const rows = readdirSync(modules).filter((n) => statSync(join(modules, n)).isDirectory()).sort().map((name) => {
  const files = walk(join(modules, name));
  const code = files.filter((f) => !f.endsWith('.spec.ts'));
  const lines = code.reduce((n, f) => n + readFileSync(f, 'utf8').split('\n').length - 1, 0);
  return `| \`${name}\` | ${code.length} | ${lines} | ${files.length - code.length} |${firstParagraph(join(modules, name))} |`;
});
const doc = readFileSync('docs/code-map.md', 'utf8');
const head = doc.slice(0, doc.indexOf('| Module |'));
const tail = doc.slice(doc.indexOf('\n## Other folders'));
writeFileSync('docs/code-map.md', `${head}| Module | Files | Lines | Specs | What it is |\n|---|---|---|---|---|\n${rows.join('\n')}\n${tail}`);
