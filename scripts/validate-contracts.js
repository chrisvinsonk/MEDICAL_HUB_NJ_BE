const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'contracts');
let ok = true;
for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.json'))) {
  try {
    const spec = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (!spec.openapi || !spec.paths || !spec.info) throw new Error('missing openapi/info/paths');
    console.log(`OK ${f}: ${Object.keys(spec.paths).length} paths, version=${spec.info.version}`);
  } catch (e) { console.error(`FAIL ${f}: ${e.message}`); ok = false; }
}
if (!ok) process.exit(1);
console.log('All contracts valid');
