// Daily copy of the database (students, orders, payments, scores, courses) into data/backups.
// SQLite's VACUUM INTO makes a consistent copy while the site keeps running. The last 14 copies are kept.
// Book PDFs and videos are big and do not change once uploaded: copy data/books and data/videos yourself
// now and then (DEPLOY.md, step 7).
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const { db } = require('./db');

const dir = () => path.join(cfg.DATA_DIR, 'backups');
const KEEP = Number(process.env.BACKUP_KEEP || 14);

function list() {
  if (!fs.existsSync(dir())) return [];
  return fs.readdirSync(dir()).filter(f => /^platform-\d{4}-\d{2}-\d{2}-\d{4}\.db$/.test(f)).sort()
    .map(f => ({ file: f, at: fs.statSync(path.join(dir(), f)).mtimeMs, size: fs.statSync(path.join(dir(), f)).size }));
}
function backupNow() {
  fs.mkdirSync(dir(), { recursive: true });
  const ist = new Date(Date.now() + 5.5 * 3600000).toISOString();
  const name = `platform-${ist.slice(0, 10)}-${ist.slice(11, 13)}${ist.slice(14, 16)}.db`, dest = path.join(dir(), name);
  if (fs.existsSync(dest)) fs.rmSync(dest);
  db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  const all = list();
  for (const old of all.slice(0, Math.max(0, all.length - KEEP))) fs.rmSync(path.join(dir(), old.file), { force: true });
  return name;
}
const last = () => { const l = list(); return l.length ? l[l.length - 1] : null; };
// at start-up (if the last copy is older than 20 hours) and then every 24 hours
function schedule() {
  const run = () => { try { console.log('Database backup saved: data/backups/' + backupNow()); } catch (e) { console.log('Database backup FAILED: ' + e.message); } };
  const l = last();
  if (!l || Date.now() - l.at > 20 * 3600000) setTimeout(run, 5000).unref();
  setInterval(run, 24 * 3600000).unref();
}
module.exports = { backupNow, schedule, list, last };
