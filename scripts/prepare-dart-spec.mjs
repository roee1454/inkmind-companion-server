// Writes build/openapi-dart.json: openapi.json minus the constructs the dart-dio generator turns into code that does
// not compile (checked with generator v7.12.0). Nothing the app needs is lost: the server validates every value.
// - `default`: becomes a non-const enum default in a constructor; the server applies defaults itself.
// - `propertyNames`: not in OpenAPI 3.0 (the Zod records add it).
// - the `OAuth` and `oauth` tags: the generator names both files alike on one side and differently on the other, and the
//   imports no longer match. They are the browser flow of the AI connectors, which the app never calls.
// - unions of primitives (`string | number | boolean | string[]`, `"" | uri`): become one `string`, or free-form JSON.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const spec = JSON.parse(readFileSync('openapi.json', 'utf8'));

const isPrimitiveBranch = (b) =>
  b &&
  typeof b === 'object' &&
  !b.$ref &&
  b.type !== 'object' &&
  (b.type !== 'array' || !b.items?.$ref);

function walk(node) {
  if (Array.isArray(node)) return node.forEach(walk);
  if (!node || typeof node !== 'object') return;
  delete node.default;
  delete node.propertyNames;
  for (const key of ['anyOf', 'oneOf']) {
    const branches = node[key];
    if (Array.isArray(branches) && branches.every(isPrimitiveBranch)) {
      delete node[key];
      if (branches.every((b) => b.type === 'string')) {
        node.type = 'string';
        if (branches.some((b) => b.format === 'uri')) node.format = 'uri';
      } // otherwise free-form: no type at all
    }
  }
  Object.values(node).forEach(walk);
}
walk(spec);
for (const [path, item] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(item)) {
    if (op?.tags?.some((t) => t.toLowerCase() === 'oauth')) delete item[method];
  }
  if (Object.keys(item).length === 0) delete spec.paths[path];
}

mkdirSync('build', { recursive: true });
writeFileSync('build/openapi-dart.json', JSON.stringify(spec));
console.log('build/openapi-dart.json written');
