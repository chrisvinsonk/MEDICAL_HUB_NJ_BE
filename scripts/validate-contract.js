#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const specPath = path.join(__dirname, '..', 'contracts', 'openapi.json');
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
const errors = [];
if (!spec.openapi || !spec.openapi.startsWith('3.')) errors.push('openapi version must be 3.x');
if (!spec.info?.title || !spec.info?.version) errors.push('info.title and info.version required');
if (!spec.paths || typeof spec.paths !== 'object') errors.push('paths object required');
for (const [p, methods] of Object.entries(spec.paths || {})) {
  if (!p.startsWith('/')) errors.push(`path must start with /: ${p}`);
  for (const [m, op] of Object.entries(methods || {})) {
    if (!op.responses) errors.push(`missing responses: ${m.toUpperCase()} ${p}`);
  }
}
if (errors.length) {
  console.error('Contract validation failed:\n- ' + errors.join('\n- '));
  process.exit(1);
}
console.log(`Contract validation passed (${Object.keys(spec.paths).length} paths)`);
