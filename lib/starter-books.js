// On a new installation with no books yet, load the PDFs in /starter-books and link them to their shop products.
// The PDFs stay private on the server (this folder is never served to browsers).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { db, now } = require('./db');
const cfg = require('./config');

// which shop product unlocks a book, guessed from its title
function productForTitle(title) {
  const t = title.toLowerCase();
  const m = t.match(/explanation.*vol(?:ume)?\.?\s*(\d)/);
  if (m) return db.prepare('SELECT id FROM products WHERE slug=?').get('pyq-expl-' + m[1]);
  if (/pyq book/.test(t)) return db.prepare("SELECT id FROM products WHERE slug='pyq-book'").get();
  const c = t.match(/chapter\s*(\d+)(?:.*?vol(?:ume)?\.?\s*(\d))?/);
  if (c) return db.prepare('SELECT id FROM products WHERE slug=?').get(c[2] ? `ch${c[1]}-v${c[2]}` : `ch${c[1]}`) || db.prepare('SELECT id FROM products WHERE slug=?').get(`ch${c[1]}-v1`);
  return null;
}
function linkBook(bookId, productId, sectionId = null) {
  if (productId) require('./store').addItem(productId, 'book', bookId, sectionId);   // goes to the end of the course plan (or of that chapter)
}

// Some zip tools on Windows garble "–" in file names into "ΓÇô" (UTF-8 read as the old DOS code page).
// Undo the common cases so titles read properly.
const GARBLED = { 'ΓÇô': '–', 'ΓÇö': '—', 'ΓÇÖ': '’', 'ΓÇÿ': '‘', 'ΓÇ£': '“', 'ΓÇ¥': '”', 'ΓÇª': '…', '┬╖': '·' };
const cleanTitle = s => s.replace(/ΓÇ[ôöÖÿ£¥ª]|┬╖/g, m => GARBLED[m] || m);

async function loadStarterBooks() {
  // repair titles already saved with garbled characters (older installations)
  for (const b of db.prepare("SELECT id,title FROM books WHERE title LIKE '%ΓÇ%' OR title LIKE '%┬╖%'").all())
    db.prepare('UPDATE books SET title=? WHERE id=?').run(cleanTitle(b.title), b.id);
  if (db.prepare('SELECT 1 FROM books').get()) return;
  const dir = path.join(__dirname, '..', 'starter-books');
  if (!fs.existsSync(dir)) return;
  const { pageCount } = require('./pages');
  fs.mkdirSync(path.join(cfg.DATA_DIR, 'books'), { recursive: true });
  for (const f of fs.readdirSync(dir).filter(x => x.toLowerCase().endsWith('.pdf')).sort()) {
    try {
      const name = crypto.randomBytes(12).toString('hex') + '.pdf';
      const dest = path.join(cfg.DATA_DIR, 'books', name);
      fs.copyFileSync(path.join(dir, f), dest);
      const title = cleanTitle(f.replace(/\.pdf$/i, ''));
      const id = Number(db.prepare('INSERT INTO books(title,file,pages,created_at) VALUES (?,?,?,?)').run(title, name, await pageCount(dest), now()).lastInsertRowid);
      const p = productForTitle(title); linkBook(id, p && p.id);
      console.log(`Added book: ${title}`);
    } catch (e) { console.log(`Could not add ${f}: ${e.message}`); }
  }
}
module.exports = { loadStarterBooks, productForTitle, linkBook, cleanTitle };
