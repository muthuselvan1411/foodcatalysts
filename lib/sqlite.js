// Small wrapper around Node's built-in SQLite (node:sqlite), so the site needs no compiled add-ons
// and installs on any Windows/Mac/Linux computer with Node.js 22.13 or newer.
// It offers the few better-sqlite3-style methods the site uses: prepare().get/all/run, exec, pragma, transaction.
process.removeAllListeners('warning');            // hide the "SQLite is experimental" notice on older Node versions
process.on('warning', w => { if (w.name !== 'ExperimentalWarning') console.warn(w); });
const { DatabaseSync } = require('node:sqlite');

const clean = args => args.map(v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));

class Database {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.cache = new Map();
    this.depth = 0;
  }
  prepare(sql) {
    let st = this.cache.get(sql);
    if (!st) { st = this.db.prepare(sql); this.cache.set(sql, st); }
    return {
      get: (...a) => st.get(...clean(a)),
      all: (...a) => st.all(...clean(a)),
      run: (...a) => { const r = st.run(...clean(a)); return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) }; },
    };
  }
  exec(sql) { this.db.exec(sql); return this; }
  pragma(p) { this.db.exec(`PRAGMA ${p}`); }
  transaction(fn) {
    return (...args) => {
      const sp = `sp${++this.depth}`;
      this.db.exec(this.depth === 1 ? 'BEGIN' : `SAVEPOINT ${sp}`);
      try {
        const out = fn(...args);
        this.db.exec(this.depth === 1 ? 'COMMIT' : `RELEASE ${sp}`);
        return out;
      } catch (e) {
        this.db.exec(this.depth === 1 ? 'ROLLBACK' : `ROLLBACK TO ${sp}`);
        throw e;
      } finally { this.depth--; }
    };
  }
}
module.exports = Database;
