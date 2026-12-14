// First start on a computer: creates a practice admin login and loads the starting content.
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { db, now } = require('../lib/db');
const { importWorkbook } = require('../lib/importer');

(async () => {
  if (!db.prepare("SELECT 1 FROM users WHERE role='admin'").get()) {
    db.prepare("INSERT INTO users(name,email,phone,pass_hash,role,created_at) VALUES (?,?,?,?,'admin',?)")
      .run('Venkadesh B', 'admin@foodcatalysts.local', '9000000001', bcrypt.hashSync('Admin@12345', 11), now());
  }
  require('./seed_content.js');
  if (!db.prepare('SELECT 1 FROM tests').get()) {
    try { await importWorkbook(path.join(__dirname, '..', 'samples', 'Meghalaya_FSO_2025.xlsx')); } catch (e) { console.log('Sample test not loaded:', e.message); }
  }
  console.log('\n  Practice admin login:  admin@foodcatalysts.local   /   Admin@12345\n');
})();
