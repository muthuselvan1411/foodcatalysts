// Usage: node scripts/create_admin.js "Name" email@example.com 9876543210 "StrongPassword"
const bcrypt = require('bcryptjs');
const { db, now } = require('../lib/db');

const [name, email, phone, password] = process.argv.slice(2);
if (!name || !email || !phone || !password || password.length < 10) {
  console.log('Usage: node scripts/create_admin.js "Name" email phone "password (10+ chars)"');
  process.exit(1);
}
const hash = bcrypt.hashSync(password, 11);
const ex = db.prepare('SELECT id FROM users WHERE email=? OR phone=?').get(email.toLowerCase(), phone);
if (ex) {
  db.prepare("UPDATE users SET role='admin', pass_hash=?, blocked=0 WHERE id=?").run(hash, ex.id);
  console.log('Existing user promoted to admin, id', ex.id);
} else {
  const id = db.prepare("INSERT INTO users(name,email,phone,pass_hash,role,created_at) VALUES (?,?,?,?,'admin',?)").run(name, email.toLowerCase(), phone, hash, now()).lastInsertRowid;
  console.log('Admin created, id', id);
}
