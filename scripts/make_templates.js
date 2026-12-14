// Writes the question templates into /templates (the same files Admin offers for download).
//   node scripts/make_templates.js
const fs = require('fs');
const path = require('path');
const { writeTemplate, templateCsv } = require('../lib/importer');

(async () => {
  const dir = path.join(__dirname, '..', 'templates');
  fs.mkdirSync(dir, { recursive: true });
  await writeTemplate(path.join(dir, 'Food_Catalysts_Question_Template.xlsx'));
  fs.writeFileSync(path.join(dir, 'Food_Catalysts_Question_Template.csv'), templateCsv());
  console.log('Templates written to ' + dir);
})();
