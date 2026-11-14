#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (p.endsWith('.js')) out.push(p);
  }
  return out;
}

const roots = ['src', 'scripts', 'tests'].filter(d => fs.existsSync(d));
let failed = false;
for (const root of roots) {
  for (const file of walk(root)) {
    const r = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
    if (r.status !== 0) failed = true;
  }
}
if (failed) process.exit(1);
console.log('Syntax/build checks passed');
