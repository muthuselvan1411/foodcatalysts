// Unblock admin accounts (if an admin was blocked by mistake and nobody can open Admin any more).
// Usage:  node scripts/unblock_admin.js            (all admin accounts)
//         node scripts/unblock_admin.js 1          (only user ID 1)
// Changes only the "blocked" flag; works while the site is running. Log in again afterwards.
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const DATA = path.resolve(require('../lib/config').DATA_DIR);   // reads .env like the site does
const db = new DatabaseSync(path.join(DATA, 'platform.db'));
db.exec('PRAGMA busy_timeout = 5000');
const id = Number(process.argv[2]) || null;
const rows = db.prepare(`SELECT id, name, email FROM users WHERE role='admin' AND blocked=1${id ? ' AND id=?' : ''}`).all(...(id ? [id] : []));
if (!rows.length) { console.log(id ? `User ${id} is not a blocked admin.` : 'No blocked admin accounts. Nothing to do.'); process.exit(0); }
for (const u of rows) {
  db.prepare('UPDATE users SET blocked=0 WHERE id=?').run(u.id);
  console.log(`Unblocked admin: ID ${u.id} · ${u.name} · ${u.email}`);
}
console.log('Done. Log in to Admin again.');
