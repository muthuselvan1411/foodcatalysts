// Usage: node scripts/import_test.js path/to/test.xlsx   (adds a new test)
const { importWorkbook } = require('../lib/importer');
importWorkbook(process.argv[2]).then(r => console.log('Imported', r)).catch(e => { console.error(e.message); process.exit(1); });
