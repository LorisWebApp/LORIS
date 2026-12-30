// Dependency-free static check: resolves every relative import under src/, reports missing targets,
// and lists source files that nothing reachable from src/main.tsx imports. Run: node scripts/check-imports.mjs
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || 'src');
const exts = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.css'];
const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(tsx?|jsx?|mjs)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) files.push(full);
  }
})(root);

const importRe = /(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
function resolve(from, spec) {
  const clean = spec.split('?')[0];
  const base = path.resolve(path.dirname(from), clean);
  const candidates = [base, ...exts.map((e) => base + e), ...exts.map((e) => path.join(base, 'index' + e))];
  return candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
}

const graph = new Map();
const missing = [];
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  const deps = [];
  for (const m of src.matchAll(importRe)) {
    const spec = m[1] || m[2];
    if (!spec || !spec.startsWith('.')) continue;
    const target = resolve(file, spec);
    if (!target) missing.push(`${path.relative(root, file)} -> ${spec}`);
    else deps.push(target);
  }
  graph.set(file, deps);
}

const entry = path.join(root, 'main.tsx');
const seen = new Set();
const stack = [entry];
while (stack.length) {
  const f = stack.pop();
  if (seen.has(f)) continue;
  seen.add(f);
  for (const d of graph.get(f) || []) stack.push(d);
}
const unreachable = files.filter((f) => !seen.has(f)).map((f) => path.relative(root, f));

console.log(`files scanned: ${files.length}`);
console.log(`unresolved relative imports: ${missing.length}`);
missing.forEach((m) => console.log('  MISSING ' + m));
console.log(`files not reachable from src/main.tsx: ${unreachable.length}`);
unreachable.forEach((f) => console.log('  UNREACHABLE ' + f));
process.exit(missing.length ? 1 : 0);
