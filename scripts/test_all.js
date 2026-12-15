// Run each integration test in its own process; every test uses a temporary data directory.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const files = fs.readdirSync(path.join(root, 'tests')).filter(name => name.endsWith('.test.js')).sort();
let failed = 0;
for (const file of files) {
  console.log(`\n=== ${file} ===`);
  const result = spawnSync(process.execPath, [path.join(root, 'tests', file)], {
    cwd: root, env: process.env, stdio: 'inherit', timeout: 120000
  });
  if (result.error) console.error(result.error);
  if (result.status !== 0) { failed++; console.error(`${file}: FAILED (${result.status ?? result.signal})`); }
}
console.log(`\n${files.length - failed}/${files.length} test files passed.`);
process.exitCode = failed ? 1 : 0;
