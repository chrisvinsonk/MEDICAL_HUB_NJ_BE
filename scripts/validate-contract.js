#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'contracts');
let ok = true;
let total = 0;
for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.json')).sort()) {
  try {
    const spec = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const errors = [];
    if (!spec.openapi || !String(spec.openapi).startsWith('3.')) errors.push('openapi version must be 3.x');
    if (!spec.info?.title || !spec.info?.version) errors.push('info.title and info.version required');
    if (!spec.paths || typeof spec.paths !== 'object') errors.push('paths object required');
    for (const [p, methods] of Object.entries(spec.paths || {})) {
      if (!p.startsWith('/')) errors.push(`path must start with /: ${p}`);
      for (const [m, op] of Object.entries(methods || {})) {
        if (!op || !op.responses) errors.push(`missing responses: ${m.toUpperCase()} ${p}`);
      }
    }
    if (errors.length) throw new Error(errors.join('; '));
    const n = Object.keys(spec.paths || {}).length;
    total += n;
    console.log(`OK ${f}: ${n} paths, version=${spec.info.version}`);
  } catch (e) {
    console.error(`FAIL ${f}: ${e.message}`);
    ok = false;
  }
}
if (!ok) process.exit(1);
console.log(`Contract validation passed (${total} paths across ${fs.readdirSync(dir).filter(x=>x.endsWith('.json')).length} files)`);
