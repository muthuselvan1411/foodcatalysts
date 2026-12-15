// Admin → Store: products and prices (one list), bundle contents, upsell rules, coupons, orders and refunds,
// settings and website text, announcements, and sales reports.
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { db, now, getSetting, SETTING_DEFAULTS, logEvent } = require('../lib/db');
const { requireAdmin } = require('../lib/auth');
const store = require('../lib/store');
const cfg = require('../lib/config');

const r = express.Router();
r.use(requireAdmin);
const upload = multer({ dest: os.tmpdir(), limits: { fileSize: 8 * 1024 * 1024 } });
const coverUpload = multer({ dest: os.tmpdir(), limits: { fileSize: 5 * 1024 * 1024 } });
const paise = v => Math.round(Number(String(v ?? '').replace(/[^\d.]/g, '')) * 100);
// already on sale at ₹0 (so the admin has accepted that it is free): re-saving it is fine
const alreadyFree = id => !!(id && db.prepare('SELECT 1 FROM products WHERE id=? AND active=1 AND price_paise=0').get(id));
const KINDS = ['batch', 'unit', 'materials', 'chapter_set', 'book', 'pyq', 'pyq_combo', 'mock', 'test_series'];
const ITEM_TYPES = ['book', 'test', 'video', 'all_books', 'all_tests', 'all_videos', 'test_series', 'unit_tests', 'unit_videos'];

r.post('/courses/:id/cover', coverUpload.single('cover'), async (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM products WHERE id=?').get(id)) return res.status(404).json({ error: 'Course not found.' });
  if (!req.file) return res.status(400).json({ error: 'Choose a JPG, PNG or WebP image.' });
  try {
    const sharp = require('sharp');
    const info = await sharp(req.file.path).metadata();
    if (!['jpeg', 'png', 'webp'].includes(info.format)) return res.status(400).json({ error: 'Use a JPG, PNG or WebP image.' });
    const name = crypto.randomBytes(12).toString('hex') + '.webp';
    await sharp(req.file.path).rotate().resize(1200, 1600, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toFile(path.join(cfg.DATA_DIR, 'public', name));
    const old = db.prepare('SELECT cover_image FROM products WHERE id=?').get(id).cover_image;
    db.prepare('UPDATE products SET cover_image=? WHERE id=?').run(name, id);
    if (old && /^[a-f0-9]{24}\.webp$/.test(old)) fs.rmSync(path.join(cfg.DATA_DIR, 'public', old), { force: true });
    res.json({ ok: true, url: `/media/c/${name}` });
  } catch (e) { res.status(400).json({ error: 'Image could not be processed: ' + e.message }); }
  finally { fs.rmSync(req.file.path, { force: true }); }
});

// ---------------------------------------------------------------- products
r.get('/products', (req, res) => {
  const products = db.prepare("SELECT * FROM products WHERE slug IS NOT NULL ORDER BY ord, id").all();
  const sold = new Map(db.prepare("SELECT oi.product_id, COUNT(*) n, SUM(oi.paid_paise) s FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.status='paid' AND o.mode<>'demo' GROUP BY oi.product_id").all().map(x => [x.product_id, x]));
  for (const p of products) {
    p.includes = store.children(p.id);
    p.items = db.prepare('SELECT item_type,item_id FROM product_items WHERE product_id=?').all(p.id);
    p.sold = (sold.get(p.id) || {}).n || 0;
  }
  res.json({ products, books: db.prepare('SELECT id,title FROM books ORDER BY id').all(), tests: db.prepare('SELECT id,title,series,unit_no FROM tests ORDER BY id').all(), kinds: KINDS, itemTypes: ITEM_TYPES });
});

// quick price list save: [{id, mrp, price, active, ord}]
r.post('/prices', (req, res) => {
  const rows = Array.isArray((req.body || {}).rows) ? req.body.rows : [];
  const bad = rows.find(x => x.active && paise(x.price) === 0 && !alreadyFree(Number(x.id)));
  if (bad) return res.status(400).json({ error: `"${(store.byId(Number(bad.id)) || {}).title || 'A product'}" is on sale at ₹0: anyone could get it free. Set its price, or untick On sale. (To make a course free on purpose, use Courses → Manage → Save.)` });
  const up = db.prepare('UPDATE products SET mrp_paise=?, price_paise=?, active=?, ord=? WHERE id=?');
  db.transaction(() => { for (const x of rows) up.run(paise(x.mrp), paise(x.price), x.active ? 1 : 0, Number(x.ord) || 0, Number(x.id)); })();
  logEvent(req.user.id, 'admin_prices', `${rows.length} products`);
  res.json({ ok: true });
});

r.post('/product', upload.array('samples', 6), (req, res) => {
  const b = req.body || {};
  const id = Number(b.id) || null;
  const slug = String(b.slug || '').toLowerCase().trim().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
  if (!b.title || !slug) return res.status(400).json({ error: 'Title and web address (slug) are required.' });
  if (!KINDS.includes(b.kind)) return res.status(400).json({ error: 'Choose a product type.' });
  const clash = db.prepare('SELECT id FROM products WHERE slug=?').get(slug);
  if (clash && clash.id !== id) return res.status(409).json({ error: 'Another product already uses this web address.' });
  const num = v => (v === '' || v === undefined || v === null ? null : Number(v));
  const vals = { title: String(b.title).slice(0, 160), slug, kind: b.kind, tagline: b.tagline || '', description: b.tagline || '', badge: b.badge || null, price_paise: paise(b.price), mrp_paise: paise(b.mrp) || null,
    validity_days: num(b.validity_days), valid_until: b.valid_until || null, unit_no: num(b.unit_no), chapter: b.chapter || null, stats: b.stats || null, features_md: b.features_md || null,
    body_md: b.body_md || null, color: /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : null, upgrade_to: num(b.upgrade_to), bump_id: num(b.bump_id), bump_pct: num(b.bump_pct),
    fbt: b.fbt || null, active: b.active === '1' || b.active === 'on' ? 1 : 0, buyable: b.buyable === '0' ? 0 : 1, ord: num(b.ord) || 0,
    partner: b.partner || null, faculty_md: b.faculty_md || null, highlights_md: b.highlights_md || null };
  // sample pages (PNG/JPG), shown in "Look inside" with the watermark already on the image
  const saved = [];
  for (const f of req.files || []) {
    const head = fs.readFileSync(f.path).subarray(0, 4);
    const ext = head[0] === 0x89 ? '.png' : head[0] === 0xff ? '.jpg' : null;
    if (ext) { const n = crypto.randomBytes(8).toString('hex') + ext; fs.copyFileSync(f.path, path.join(cfg.DATA_DIR, 'public', n)); saved.push(n); }
    fs.rmSync(f.path, { force: true });
  }
  if (vals.active && vals.price_paise === 0 && !alreadyFree(id)) return res.status(400).json({ error: 'This product is on sale at ₹0: anyone could get it free. Set the price, or untick On sale. (To make a course free on purpose, use Courses → Manage → Save.)' });
  let includes = [], items = [];
  try { includes = JSON.parse(b.includes || '[]').map(Number); items = JSON.parse(b.items || '[]'); } catch (_) {}
  const pid = db.transaction(() => {
    let pid = id;
    const keys = Object.keys(vals);
    if (id) db.prepare(`UPDATE products SET ${keys.map(k => k + '=?').join(',')} WHERE id=?`).run(...keys.map(k => vals[k]), id);
    else pid = Number(db.prepare(`INSERT INTO products(${keys.join(',')},created_at) VALUES (${keys.map(() => '?').join(',')},?)`).run(...keys.map(k => vals[k]), now()).lastInsertRowid);
    if (b.clear_samples === '1') db.prepare('UPDATE products SET samples=NULL WHERE id=?').run(pid);
    if (saved.length) { const cur = (db.prepare('SELECT samples FROM products WHERE id=?').get(pid).samples || '').split(',').filter(Boolean); db.prepare('UPDATE products SET samples=? WHERE id=?').run(cur.concat(saved).join(','), pid); }
    db.prepare('DELETE FROM product_includes WHERE parent_id=?').run(pid);
    for (const c of includes) if (c && c !== pid && !store.descendants(c).has(pid)) db.prepare('INSERT OR IGNORE INTO product_includes(parent_id,child_id) VALUES (?,?)').run(pid, c);
    // keep the course plan order of items that stay; new ones go to the end
    // (and the chapter each one sits in)
    const old = new Map(db.prepare('SELECT item_type,item_id,ord,section_id,demo FROM product_items WHERE product_id=?').all(pid).map(x => [x.item_type + ':' + x.item_id, x]));
    db.prepare('DELETE FROM product_items WHERE product_id=?').run(pid);
    let next = Math.max(0, ...[...old.values()].map(x => x.ord)) + 1;
    for (const it of items) if (ITEM_TYPES.includes(it.item_type)) {
      const iid = Number(it.item_id) || 0, o = old.get(it.item_type + ':' + iid);
      db.prepare('INSERT OR IGNORE INTO product_items(product_id,item_type,item_id,ord,section_id,demo) VALUES (?,?,?,?,?,?)').run(pid, it.item_type, iid, o ? o.ord : next++, o ? o.section_id : null, o ? o.demo : 0);
    }
    return pid;
  })();
  res.json({ ok: true, id: pid, url: store.productUrl(store.byId(pid)) });
});

// ---------------------------------------------------------------- courses (course-centred control panel)
// A "course" is any product. Its contents are product_items (books, videos, tests …) and product_includes (other courses).
const slugFrom = t => String(t || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'course';
const uniqueSlug = base => { let s = base, n = 2; while (db.prepare('SELECT 1 FROM products WHERE slug=?').get(s)) s = `${base}-${n++}`; return s; };
const courseOr404 = (req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE id=? AND slug IS NOT NULL').get(Number(req.params.id));
  if (!p) res.status(404).json({ error: 'Course not found.' });
  return p;
};

r.get('/courses', (req, res) => {
  const products = db.prepare('SELECT id,title,slug,kind,price_paise,mrp_paise,active,badge,color,ord,validity_days FROM products WHERE slug IS NOT NULL ORDER BY ord, id').all();
  const counts = new Map();
  for (const x of db.prepare('SELECT product_id, item_type, COUNT(*) n FROM product_items GROUP BY product_id, item_type').all()) {
    if (!counts.has(x.product_id)) counts.set(x.product_id, {});
    counts.get(x.product_id)[x.item_type] = x.n;
  }
  const inc = new Map(db.prepare('SELECT parent_id, COUNT(*) n FROM product_includes GROUP BY parent_id').all().map(x => [x.parent_id, x.n]));
  const students = new Map(db.prepare('SELECT product_id, COUNT(DISTINCT user_id) n FROM entitlements WHERE revoked=0 GROUP BY product_id').all().map(x => [x.product_id, x.n]));
  for (const p of products) {
    const c = counts.get(p.id) || {};
    p.books = c.book || 0; p.videos = c.video || 0; p.tests = c.test || 0; p.courses = inc.get(p.id) || 0; p.students = students.get(p.id) || 0;
    p.wide = ['all_books', 'all_tests', 'all_videos', 'test_series', 'unit_tests', 'unit_videos'].filter(t => c[t]);   // "all books" style rules
    p.url = store.productUrl(p);
  }
  res.json({ courses: products });
});

r.post('/courses', (req, res) => {
  const title = String((req.body || {}).title || '').trim().slice(0, 160);
  if (!title) return res.status(400).json({ error: 'Enter a course title.' });
  const slug = uniqueSlug(slugFrom(title));
  const ord = (db.prepare('SELECT MAX(ord) m FROM products').get().m || 0) + 1;
  // starts hidden (not on sale) with a sample price, so nothing half-made shows on the website
  const id = Number(db.prepare("INSERT INTO products(title,slug,kind,description,tagline,price_paise,active,buyable,ord,created_at) VALUES (?,?,'materials','','',0,0,1,?,?)")
    .run(title, slug, ord, now()).lastInsertRowid);
  logEvent(req.user.id, 'admin_course_create', `${id} ${title}`);
  res.json({ ok: true, id, slug });
});

r.get('/courses/:id', (req, res) => {
  const p = courseOr404(req, res); if (!p) return;
  const items = db.prepare('SELECT item_type,item_id FROM product_items WHERE product_id=?').all(p.id);
  const ids = t => new Set(items.filter(i => i.item_type === t).map(i => Number(i.item_id)));
  const bookIds = ids('book'), videoIds = ids('video'), testIds = ids('test');
  const books = db.prepare('SELECT id,title,pages,created_at FROM books ORDER BY id DESC').all();
  const videos = db.prepare('SELECT id,title,status,source,free,duration_s FROM videos ORDER BY id DESC').all();
  const tests = db.prepare('SELECT t.id,t.title,t.kind,t.exam,t.free,t.published,t.duration_min,t.marks_per_q,t.neg_mark,(SELECT COUNT(*) FROM questions q WHERE q.test_id=t.id) questions FROM tests t ORDER BY t.id DESC').all();
  // which other courses already hold each book / video / test (one upload can sit in many courses)
  const usedIn = new Map();
  for (const x of db.prepare(`SELECT pi.item_type, pi.item_id, p.title FROM product_items pi JOIN products p ON p.id=pi.product_id
      WHERE pi.item_type IN ('book','video','test') AND pi.product_id<>? ORDER BY p.ord, p.id`).all(p.id)) {
    const k = x.item_type + ':' + x.item_id; if (!usedIn.has(k)) usedIn.set(k, []); usedIn.get(k).push(x.title);
  }
  for (const b of books) { b.in = bookIds.has(b.id); b.used = usedIn.get('book:' + b.id) || []; }
  for (const v of videos) { v.in = videoIds.has(v.id); v.used = usedIn.get('video:' + v.id) || []; }
  for (const t of tests) { t.in = testIds.has(t.id); t.used = usedIn.get('test:' + t.id) || []; }
  const includes = new Set(store.children(p.id));
  const all = db.prepare('SELECT id,title,kind,price_paise,active FROM products WHERE slug IS NOT NULL AND id<>? ORDER BY ord, id').all(p.id);
  const ancestors = new Set(all.filter(x => store.descendants(x.id).has(p.id)).map(x => x.id));   // cannot include a course that contains this one
  for (const x of all) { x.in = includes.has(x.id); x.blocked = ancestors.has(x.id); }
  const students = db.prepare(`SELECT e.id eid, u.id, u.name, u.phone, e.source, e.created_at, e.expires_at FROM entitlements e JOIN users u ON u.id=e.user_id
    WHERE e.product_id=? AND e.revoked=0 ORDER BY e.id DESC LIMIT 50`).all(p.id);
  p.url = store.productUrl(p);
  res.json({ course: p, kinds: KINDS, books, videos, tests, courses: all, students, plan: store.courseContents(p.id),
    tree: store.courseTree(p.id), sections: store.courseSections(p.id), totals: store.courseTotals(p.id),
    wide: items.filter(i => !['book', 'video', 'test'].includes(i.item_type)),
    // sample material: this course's own choice + what visitors see now (own pages, or those of clubbed courses)
    sample: { book_id: p.sample_book_id, pages: p.sample_pages || '', shown: store.courseSamples(p.id).map((s, i) => ({ ...s, img: `/sample/${p.id}/${i}.jpg`, inherited: s.product_id !== p.id })) } });
});
// sample material for "Look inside": one PDF + page numbers ("3-5, 12"). book_id empty = no own sample.
r.post('/courses/:id/sample', (req, res) => {
  const p = courseOr404(req, res); if (!p) return;
  const b = req.body || {};
  if (!b.book_id) { db.prepare('UPDATE products SET sample_book_id=NULL, sample_pages=NULL WHERE id=?').run(p.id); return res.json({ ok: true, pages: [] }); }
  const book = db.prepare('SELECT id,pages FROM books WHERE id=?').get(Number(b.book_id));
  if (!book) return res.status(400).json({ error: 'Choose a book.' });
  let pages;
  try { pages = store.parsePages(b.pages || `1-${Math.min(6, book.pages)}`, book.pages); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (!pages.length) return res.status(400).json({ error: `This book has ${book.pages} pages: choose pages between 1 and ${book.pages}.` });
  db.prepare('UPDATE products SET sample_book_id=?, sample_pages=? WHERE id=?').run(book.id, String(b.pages || `1-${Math.min(6, book.pages)}`).trim(), p.id);
  res.json({ ok: true, pages });
});

// Delete a course. If anyone bought it or was given it, it is only HIDDEN (taken off the website, off sale), so
// those students keep access and their orders and invoices stay correct. The books, tests and classes inside are
// never deleted (other courses may use them); only the course and its links to them go.
r.post('/courses/:id/delete', (req, res) => {
  const p = courseOr404(req, res); if (!p) return;
  const buyers = db.prepare('SELECT COUNT(DISTINCT user_id) n FROM entitlements WHERE product_id=?').get(p.id).n;
  const orders = db.prepare('SELECT COUNT(*) n FROM orders WHERE product_id=?').get(p.id).n + db.prepare('SELECT COUNT(*) n FROM order_items WHERE product_id=?').get(p.id).n;
  // inside another course (bundle)? Deleting would take it away from that bundle's buyers, so hide it too
  const parents = db.prepare('SELECT p.title FROM product_includes i JOIN products p ON p.id=i.parent_id WHERE i.child_id=? ORDER BY p.title').all(p.id).map(x => x.title);
  if (buyers || orders || parents.length) {
    db.prepare('UPDATE products SET active=0 WHERE id=?').run(p.id);
    logEvent(req.user.id, 'admin_course_hide', `${p.id} ${p.title}`);
    const why = [buyers || orders ? `${buyers} student${buyers === 1 ? '' : 's'} with access${orders ? ' and purchase records' : ''}` : '',
      parents.length ? `it is included in ${parents.slice(0, 3).map(t => `"${t}"`).join(', ')}${parents.length > 3 ? ` and ${parents.length - 3} more` : ''}` : ''].filter(Boolean).join(', and ');
    return res.json({ ok: true, hidden: true, buyers, parents: parents.length, message: `"${p.title}" was hidden instead of deleted, because it has ${why}. It is off the website and cannot be bought on its own; everyone who has it keeps access.${parents.length ? ' To delete it for good, first untick it under "Club courses" in those courses.' : ''}` });
  }
  if (getSetting('oto_slug') === p.slug) return res.status(400).json({ error: 'This course is the one-time offer on the payment success page (Settings → oto_slug). Choose another product there first.' });
  db.transaction(() => {
    db.prepare('UPDATE products SET upgrade_to=NULL WHERE upgrade_to=?').run(p.id);
    db.prepare('UPDATE products SET bump_id=NULL WHERE bump_id=?').run(p.id);
    // a live session meant only for this course must not turn into "every paid student"
    db.prepare('DELETE FROM live_sessions WHERE product_id=?').run(p.id);
    db.prepare('DELETE FROM products WHERE id=?').run(p.id);   // its items and club links go with it (ON DELETE CASCADE)
  })();
  logEvent(req.user.id, 'admin_course_delete', `${p.id} ${p.title}`);
  res.json({ ok: true, deleted: true, message: `"${p.title}" was deleted. Its books, tests and classes are still in the library.` });
});

r.post('/courses/:id', (req, res) => {
  const p = courseOr404(req, res); if (!p) return;
  const b = req.body || {};
  const title = String(b.title || '').trim().slice(0, 160);
  if (!title) return res.status(400).json({ error: 'Title is required.' });
  if (b.kind && !KINDS.includes(b.kind)) return res.status(400).json({ error: 'Choose a course type.' });
  let slug = p.slug;
  if (b.slug !== undefined && String(b.slug).trim()) {
    slug = slugFrom(b.slug);
    const clash = db.prepare('SELECT id FROM products WHERE slug=?').get(slug);
    if (clash && clash.id !== p.id) return res.status(409).json({ error: 'Another course already uses this web address.' });
  }
  const price = paise(b.price), mrp = paise(b.mrp);
  if (!(price >= 0) || Number.isNaN(price)) return res.status(400).json({ error: 'Enter the offer price in rupees.' });
  // on sale at ₹0 = anyone who clicks Buy gets it free (checkout fulfils ₹0 orders at once): only when meant
  if (b.active && price === 0 && b.free_ok !== true && !alreadyFree(p.id)) return res.status(409).json({ needFreeOk: true, error: `The offer price is ₹0, so anyone could get "${title}" free by clicking Buy. Set the price first, or confirm that it is meant to be free.` });
  if (mrp && price > mrp) return res.status(400).json({ error: 'The offer price is higher than the MRP. Correct one of them.' });
  const n = v => (v === '' || v === undefined || v === null ? null : Number(v));
  db.prepare(`UPDATE products SET title=?, slug=?, kind=?, tagline=?, description=?, body_md=?, features_md=?, mrp_paise=?, price_paise=?, validity_days=?, valid_until=?, badge=?, color=?, active=? WHERE id=?`)
    .run(title, slug, b.kind || p.kind, String(b.tagline || '').slice(0, 300), String(b.tagline || '').slice(0, 300), b.body_md || null, b.features_md || null,
      mrp || null, price, n(b.validity_days), b.valid_until || null, String(b.badge || '').trim() || null,
      /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : null, b.active ? 1 : 0, p.id);
  logEvent(req.user.id, 'admin_course_save', `${p.id} ${title}`);
  res.json({ ok: true, url: store.productUrl(store.byId(p.id)) });
});

// add or remove one book / video / test: { item_type, item_id, on, section_id (optional: into that chapter) }
r.post('/courses/:id/item', (req, res) => {
  const p = courseOr404(req, res); if (!p) return;
  const b = req.body || {}, type = b.item_type, iid = Number(b.item_id);
  const table = { book: 'books', video: 'videos', test: 'tests' }[type];
  if (!table || !iid || !db.prepare(`SELECT 1 FROM ${table} WHERE id=?`).get(iid)) return res.status(400).json({ error: 'Item not found.' });
  if (b.on) store.addItem(p.id, type, iid, Number(b.section_id) || null);
  else db.prepare('DELETE FROM product_items WHERE product_id=? AND item_type=? AND item_id=?').run(p.id, type, iid);
  res.json({ ok: true });
});

// mark a book / video / test of this course as a FREE DEMO (anyone logged in can open it): { item_type, item_id, on }
r.post('/courses/:id/demo', (req, res) => {
  const p = courseOr404(req, res); if (!p) return;
  const b = req.body || {};
  const ch = db.prepare('UPDATE product_items SET demo=? WHERE product_id=? AND item_type=? AND item_id=?').run(b.on ? 1 : 0, p.id, String(b.item_type), Number(b.item_id)).changes;
  if (!ch) return res.status(404).json({ error: 'That item is not in this course.' });
  logEvent(req.user.id, 'admin_demo', `${p.id} ${b.item_type} ${b.item_id} ${b.on ? 'on' : 'off'}`);
  res.json({ ok: true });
});

// chapters and sub-chapters of a course
const planCall = (res, fn) => { try { res.json({ ok: true, ...(fn() || {}) }); } catch (e) { res.status(e.status || 500).json({ error: e.message }); } };
// new chapter { title } or sub-chapter { title, parent_id }
r.post('/courses/:id/sections', (req, res) => {
  const p = courseOr404(req, res); if (!p) return;
  planCall(res, () => ({ id: store.addSection(p.id, (req.body || {}).title, Number((req.body || {}).parent_id) || null) }));
});
// rename / note { title, note }
r.post('/courses/:id/sections/:sid', (req, res) => {
  const p = courseOr404(req, res); if (!p) return;
  planCall(res, () => store.editSection(p.id, Number(req.params.sid), req.body || {}));
});
// delete a chapter (and its sub-chapters). { keep_items: true } moves its contents out instead of removing them
r.post('/courses/:id/sections/:sid/delete', (req, res) => {
  const p = courseOr404(req, res); if (!p) return;
  planCall(res, () => {
    const keep = !!(req.body || {}).keep_items;
    const d = store.deleteSection(p.id, Number(req.params.sid), keep);
    logEvent(req.user.id, 'admin_chapter_delete', `${p.id} ${d.title} (${d.items} items ${keep ? 'kept' : 'removed'})`);
    return { message: `Chapter "${d.title}" deleted.${d.items ? keep ? ` Its ${d.items} item${d.items === 1 ? ' was' : 's were'} kept in the course.` : ` Its ${d.items} item${d.items === 1 ? ' was' : 's were'} taken out of this course (still in the library).` : ''}` };
  });
});
// the whole plan as arranged (chapters, sub-chapters, items): { tree: [{kind:'section', id, children:[…]} | {type, id}] }
r.post('/courses/:id/plan', (req, res) => {
  const p = courseOr404(req, res); if (!p) return;
  planCall(res, () => store.setCourseTree(p.id, (req.body || {}).tree));
});

// course plan: the order students follow. { items: [{type, id}, …] } top to bottom
r.post('/courses/:id/order', (req, res) => {
  const p = courseOr404(req, res); if (!p) return;
  const list = Array.isArray((req.body || {}).items) ? req.body.items : null;
  if (!list) return res.status(400).json({ error: 'Send the items in order.' });
  store.setCourseOrder(p.id, list.filter(x => ['book', 'video', 'test'].includes(x.type)));
  res.json({ ok: true });
});

// club courses: tick other courses to include. { child_id, on }
r.post('/courses/:id/include', (req, res) => {
  const p = courseOr404(req, res); if (!p) return;
  const c = Number((req.body || {}).child_id);
  if (!c || c === p.id || !store.byId(c)) return res.status(400).json({ error: 'Course not found.' });
  if (req.body.on) {
    if (store.descendants(c).has(p.id)) return res.status(400).json({ error: 'That course already contains this one, so it cannot go inside it.' });
    db.prepare('INSERT OR IGNORE INTO product_includes(parent_id,child_id) VALUES (?,?)').run(p.id, c);
  } else db.prepare('DELETE FROM product_includes WHERE parent_id=? AND child_id=?').run(p.id, c);
  res.json({ ok: true });
});

// Give this course to an existing student account by email.
r.post('/courses/:id/grant', (req, res) => {
  const p = courseOr404(req, res); if (!p) return;
  const b = req.body || {};
  const email = String(b.email || '').trim().toLowerCase();
  if (email) {
    if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    const u = db.prepare('SELECT id,name,role FROM users WHERE email=?').get(email);
    if (!u) return res.status(404).json({ error: 'Ask the student to sign up with this email first.' });
    if (u.role === 'admin') return res.status(400).json({ error: 'Choose a student account.' });
    const has = db.prepare('SELECT 1 FROM entitlements WHERE user_id=? AND product_id=? AND revoked=0 AND (expires_at IS NULL OR expires_at>?)').get(u.id, p.id, now());
    if (!has) store.grantProduct(u.id, p.id, 'admin', null);
    logEvent(u.id, 'granted_by_admin', `${p.title} (by ${req.user.email})`);
    return res.json({ ok: true, user: { id: u.id, name: u.name, email }, created: false });
  }
  return res.status(400).json({ error: 'Enter the student email address.' });

});
r.post('/courses/:id/revoke', (req, res) => {
  const p = courseOr404(req, res); if (!p) return;
  db.prepare('UPDATE entitlements SET revoked=1 WHERE id=? AND product_id=?').run(Number((req.body || {}).eid), p.id);
  res.json({ ok: true });
});

// watermark check: page 1 of a book exactly as a given student will see it (image)
r.get('/books/:id/preview', async (req, res) => {
  const book = db.prepare('SELECT * FROM books WHERE id=?').get(Number(req.params.id));
  const u = db.prepare('SELECT id,name,email,phone FROM users WHERE id=?').get(Number(req.query.user));
  if (!book || !u) return res.status(404).json({ error: 'Not found.' });
  const n = Math.min(Math.max(1, Number(req.query.page) || 1), book.pages);
  try {
    const img = await require('../lib/pages').watermarkedPage(book, n, u);
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' }).send(img);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// which mock series and unit a test belongs to (decides who can take it)
r.post('/test-meta', (req, res) => {
  const b = req.body || {};
  const series = ['full', 'chapter', 'topic', 'pyq'].includes(b.series) ? b.series : null;
  db.prepare('UPDATE tests SET series=?, unit_no=? WHERE id=?').run(series, b.unit_no === '' || b.unit_no == null ? null : Number(b.unit_no), Number(b.id));
  res.json({ ok: true });
});

// ---------------------------------------------------------------- coupons
r.get('/coupons', (req, res) => res.json({ coupons: db.prepare('SELECT * FROM coupons ORDER BY active DESC, id DESC').all() }));
r.post('/coupons', (req, res) => {
  const b = req.body || {};
  const code = String(b.code || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!code) return res.status(400).json({ error: 'Enter a coupon code (letters and numbers).' });
  const value = Number(b.value);
  if (!(value > 0) || (b.kind === 'pct' && value > 90)) return res.status(400).json({ error: 'Enter a discount: 1–90 % or a rupee amount.' });
  const vals = [code, b.kind === 'flat' ? 'flat' : 'pct', value, paise(b.min) || 0, b.max_off ? paise(b.max_off) : null, b.products || null, b.starts || null, b.expires || null,
    b.max_uses ? Number(b.max_uses) : null, Number(b.per_user) || 1, b.note || null, b.active === false || b.active === '0' ? 0 : 1];
  const ex = db.prepare('SELECT id FROM coupons WHERE id=? OR code=?').get(Number(b.id) || 0, code);
  if (ex) db.prepare('UPDATE coupons SET code=?,kind=?,value=?,min_paise=?,max_off_paise=?,products=?,starts=?,expires=?,max_uses=?,per_user=?,note=?,active=? WHERE id=?').run(...vals, ex.id);
  else db.prepare('INSERT INTO coupons(code,kind,value,min_paise,max_off_paise,products,starts,expires,max_uses,per_user,note,active,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(...vals, now());
  res.json({ ok: true });
});

// ---------------------------------------------------------------- orders and refunds
r.get('/orders', (req, res) => {
  const { status = '', q = '', mode = '' } = req.query;
  const like = `%${String(q).trim()}%`;
  const rows = db.prepare(`SELECT o.*, u.name, u.email, u.phone FROM orders o JOIN users u ON u.id=o.user_id WHERE o.order_no IS NOT NULL
      AND (?='' OR o.status=?) AND (?='' OR o.mode=?) AND (?='%%' OR o.order_no LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR u.name LIKE ? OR o.rp_payment_id LIKE ?) ORDER BY o.id DESC LIMIT 300`)
    .all(status, status, mode, mode, like, like, like, like, like, like);
  for (const o of rows) o.items = db.prepare('SELECT title,kind,paid_paise FROM order_items WHERE order_id=?').all(o.id);
  res.json({ orders: rows });
});
r.post('/orders/:id/refund', async (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(Number(req.params.id));
  if (!o || o.status !== 'paid') return res.status(400).json({ error: 'Only paid orders can be refunded.' });
  const remaining = o.amount_paise - (o.refund_paise || 0);
  if (remaining <= 0) return res.status(400).json({ error: 'Already refunded.' });
  const amount = req.body && req.body.amount ? paise(req.body.amount) : remaining;
  if (!Number.isInteger(amount) || amount <= 0 || amount > remaining) return res.status(400).json({ error: 'Enter a refund amount up to the remaining balance.' });
  let refundId;
  if (o.mode === 'live' && o.rp_payment_id && cfg.RAZORPAY_KEY_ID && !String(o.rp_payment_id).startsWith('free-')) {
    try {
      const auth = Buffer.from(`${cfg.RAZORPAY_KEY_ID}:${cfg.RAZORPAY_KEY_SECRET}`).toString('base64');
      const resp = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(o.rp_payment_id)}/refund`, { method: 'POST', headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ amount, notes: { order_no: o.order_no } }) });
      const data = await resp.json();
      if (!resp.ok) return res.status(502).json({ error: 'Razorpay: ' + ((data.error && data.error.description) || 'refund failed') });
      refundId = data.id;
    } catch (e) { return res.status(502).json({ error: 'Razorpay could not be reached: ' + e.message }); }
  }
  const updated = store.refundOrder(o.id, amount, `by admin ${req.user.id}`, refundId);
  res.json({ ok: true, refund_status: updated.refund_status, refund_paise: updated.refund_paise });
});

// ---------------------------------------------------------------- buyers: one row per course bought, with Excel download
// filters: q (name / phone / e-mail / order / payment ID), product (id), from / to (YYYY-MM-DD, India time),
// mode (live | demo | ''), status (paid | unpaid), admin=1 also lists courses given free by an admin.
const IST = 19800000;
const istTime = ms => (ms ? new Date(Number(ms) + IST).toISOString().slice(0, 16).replace('T', ' ') : '');
const istDay = s => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? new Date(s + 'T00:00:00Z').getTime() - IST : null);
function buyerRows(qy) {
  const status = qy.status === 'unpaid' ? 'unpaid' : 'paid';
  const from = istDay(qy.from), to = istDay(qy.to), pid = Number(qy.product) || 0, mode = ['live', 'demo'].includes(qy.mode) ? qy.mode : '';
  const q = String(qy.q || '').trim(), like = `%${q}%`;
  const when = status === 'paid' ? 'o.paid_at' : 'o.created_at';
  const rows = db.prepare(`SELECT o.id oid, o.order_no, o.invoice_no, o.status, o.mode, o.paid_at, o.created_at, o.rp_payment_id, o.coupon, o.amount_paise total,
      o.gst_paise, o.refund_status, o.refund_paise, o.fail_reason, o.bill_name, o.bill_email, o.bill_phone, o.bill_state, o.user_id, u.name, u.phone, u.email,
      COALESCE(oi.product_id, o.product_id) pid, COALESCE(oi.title, p.title) title, COALESCE(oi.kind, 'item') kind, COALESCE(oi.price_paise, o.amount_paise) price,
      COALESCE(oi.credit_paise, 0) credit, COALESCE(oi.special_paise, 0) special, COALESCE(oi.discount_paise, 0) discount, COALESCE(oi.paid_paise, o.amount_paise) paid
    FROM orders o JOIN users u ON u.id=o.user_id LEFT JOIN order_items oi ON oi.order_id=o.id LEFT JOIN products p ON p.id=o.product_id
    WHERE ${status === 'paid' ? "o.status='paid'" : "o.status<>'paid'"} AND (?='' OR o.mode=?)
      AND (? IS NULL OR ${when}>=?) AND (? IS NULL OR ${when}<?)
      AND (?=0 OR COALESCE(oi.product_id, o.product_id)=?)
      AND (?='' OR u.name LIKE ? OR u.phone LIKE ? OR u.email LIKE ? OR o.bill_email LIKE ? OR o.bill_phone LIKE ? OR o.order_no LIKE ? OR o.rp_payment_id LIKE ?)
    ORDER BY ${when} DESC, o.id DESC LIMIT 20000`)
    .all(mode, mode, from, from, to, to === null ? null : to + 86400000, pid, pid, q, like, like, like, like, like, like, like);
  const ent = db.prepare('SELECT revoked, expires_at FROM entitlements WHERE user_id=? AND product_id=? ORDER BY revoked, id DESC LIMIT 1');
  const access = (uid, p) => {
    const e = ent.get(uid, p);
    if (!e) return status === 'paid' ? 'No access' : '';
    if (e.revoked) return 'Removed';
    if (e.expires_at && e.expires_at < now()) return 'Expired ' + istTime(e.expires_at).slice(0, 10);
    return e.expires_at ? 'Active till ' + istTime(e.expires_at).slice(0, 10) : 'Active (no expiry)';
  };
  const out = rows.map(r => ({
    date: istTime(status === 'paid' ? r.paid_at : r.created_at), order_no: r.order_no || '', invoice_no: r.invoice_no || '',
    student_id: r.user_id, name: r.name || '', phone: r.phone || '', email: r.email || '',
    bill_name: r.bill_name || '', bill_email: r.bill_email || '', bill_phone: r.bill_phone || '', state: r.bill_state || '',
    course: r.title || '', course_id: r.pid, how: r.kind === 'bump' ? 'Add-on at checkout' : r.kind === 'oto' ? 'One-time offer' : 'Bought',
    price: r.price / 100, credit: r.credit / 100, special: r.special / 100, coupon: r.coupon || '', discount: r.discount / 100, paid: r.paid / 100,
    order_total: r.total / 100, gst: r.gst_paise / 100, payment_id: r.rp_payment_id || '', mode: r.mode === 'demo' ? 'Demo' : 'Real',
    status: r.status === 'paid' ? 'Paid' : r.status === 'failed' ? 'Failed' + (r.fail_reason ? ': ' + r.fail_reason : '') : 'Not completed',
    refund: r.refund_status === 'refunded' ? 'Refunded' : r.refund_status === 'partial' ? 'Part refund' : r.refund_status || '', refunded: (r.refund_paise || 0) / 100,
    access: access(r.user_id, r.pid),
  }));
  // courses given free by an admin (Test as a student, Students tab): no order, shown only when asked for
  if (qy.admin === '1' && status === 'paid' && mode !== 'demo') {
    const g = db.prepare(`SELECT e.created_at, e.user_id, e.product_id, e.source, u.name, u.phone, u.email, p.title FROM entitlements e JOIN users u ON u.id=e.user_id JOIN products p ON p.id=e.product_id
      WHERE e.source='admin' AND (? IS NULL OR e.created_at>=?) AND (? IS NULL OR e.created_at<?) AND (?=0 OR e.product_id=?)
        AND (?='' OR u.name LIKE ? OR u.phone LIKE ? OR u.email LIKE ?) ORDER BY e.created_at DESC LIMIT 5000`)
      .all(from, from, to, to === null ? null : to + 86400000, pid, pid, q, like, like, like);
    for (const r of g) out.push({ date: istTime(r.created_at), order_no: '', invoice_no: '', student_id: r.user_id, name: r.name || '', phone: r.phone || '', email: r.email || '',
      bill_name: '', bill_email: '', bill_phone: '', state: '', course: r.title, course_id: r.product_id, how: 'Given by admin (free)', price: 0, credit: 0, special: 0, coupon: '',
      discount: 0, paid: 0, order_total: 0, gst: 0, payment_id: '', mode: 'Real', status: 'Given free', refund: '', refunded: 0, access: access(r.user_id, r.product_id) });
    out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }
  // summary: each order counted once for money
  const orders = new Map(); for (const r of rows) orders.set(r.oid, r);
  const kept = [...orders.values()].filter(o => o.status === 'paid');
  const summary = {
    rows: out.length, students: new Set(out.map(r => r.student_id)).size, orders: orders.size,
    collected: kept.reduce((s, o) => s + o.total, 0) / 100, refunded: kept.reduce((s, o) => s + (o.refund_paise || 0), 0) / 100,
    gst: kept.reduce((s, o) => s + (o.gst_paise || 0), 0) / 100,
  };
  summary.net = Math.round((summary.collected - summary.refunded) * 100) / 100;
  const byCourse = new Map();
  for (const r of out) { const c = byCourse.get(r.course) || { course: r.course, n: 0, paid: 0 }; c.n++; c.paid += r.paid; byCourse.set(r.course, c); }
  return { status, rows: out, summary, byCourse: [...byCourse.values()].sort((a, b) => b.n - a.n) };
}
const BUYER_COLS = [['date', 'Date (India time)', 17], ['order_no', 'Order no', 16], ['invoice_no', 'Invoice no', 18], ['student_id', 'Student ID', 10], ['name', 'Student name', 22],
  ['phone', 'Mobile', 13], ['email', 'E-mail', 26], ['bill_name', 'Billing name', 20], ['bill_email', 'Billing e-mail', 24], ['bill_phone', 'Billing mobile', 13], ['state', 'State', 14],
  ['course', 'Course', 34], ['course_id', 'Course ID', 9], ['how', 'How', 18], ['price', 'Price ₹', 10], ['credit', 'Upgrade credit ₹', 12], ['special', 'Offer discount ₹', 12],
  ['coupon', 'Coupon', 12], ['discount', 'Coupon discount ₹', 12], ['paid', 'Paid for this course ₹', 14], ['order_total', 'Order total ₹', 12], ['gst', 'GST in order ₹', 11],
  ['payment_id', 'Payment ID', 24], ['mode', 'Real / Demo', 10], ['status', 'Payment', 14], ['refund', 'Refund', 11], ['refunded', 'Refunded ₹ (order)', 12], ['access', 'Access now', 22]];
const MONEY = new Set(['price', 'credit', 'special', 'discount', 'paid', 'order_total', 'gst', 'refunded']);

r.get('/buyers', (req, res) => {
  const d = buyerRows(req.query);
  const courses = db.prepare('SELECT id, title FROM products WHERE slug IS NOT NULL ORDER BY title').all();
  res.json({ ...d, rows: d.rows.slice(0, 1000), more: Math.max(0, d.rows.length - 1000), courses, cols: BUYER_COLS.map(([k, l]) => [k, l]) });
});
r.get('/buyers.xlsx', async (req, res) => {
  const ExcelJS = require('exceljs');
  const d = buyerRows(req.query);
  const wb = new ExcelJS.Workbook(); wb.creator = 'Food Catalysts';
  const ws = wb.addWorksheet(d.status === 'paid' ? 'Buyers' : 'Unfinished payments', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = BUYER_COLS.map(([key, header, width]) => ({ key, header, width, style: MONEY.has(key) ? { numFmt: '#,##0.00' } : {} }));
  for (const r of d.rows) ws.addRow(r);
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2B1745' } };
  ws.getRow(1).alignment = { vertical: 'middle', wrapText: true }; ws.getRow(1).height = 32;
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: BUYER_COLS.length } };
  const s = wb.addWorksheet('Summary');
  s.columns = [{ width: 38 }, { width: 16 }, { width: 18 }];
  const f = req.query;
  s.addRows([['Food Catalysts: ' + (d.status === 'paid' ? 'buyers' : 'unfinished payments')], ['Downloaded (India time)', istTime(now())],
    ['Filters', [f.from && 'from ' + f.from, f.to && 'to ' + f.to, f.mode === 'live' ? 'real payments only' : f.mode === 'demo' ? 'demo only' : '', f.product && 'course ID ' + f.product, f.q && 'search "' + f.q + '"', f.admin === '1' && 'with free admin access'].filter(Boolean).join(', ') || 'none'],
    [], ['Rows (courses)', d.summary.rows], ['Students', d.summary.students], ['Orders', d.summary.orders]]);
  if (d.status === 'paid') s.addRows([['Collected ₹ (incl. GST)', d.summary.collected], ['Refunded ₹', d.summary.refunded], ['Net ₹', d.summary.net], ['GST in these orders ₹', d.summary.gst]]);
  s.addRows([[], ['Course', 'Count', 'Paid ₹']]);
  for (const c of d.byCourse) s.addRow([c.course, c.n, Math.round(c.paid * 100) / 100]);
  s.getRow(1).font = { bold: true, size: 14 };
  const name = `Food_Catalysts_${d.status === 'paid' ? 'Buyers' : 'Unfinished_payments'}_${istTime(now()).slice(0, 10)}.xlsx`;
  res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.set('Content-Disposition', `attachment; filename="${name}"`);
  res.set('Cache-Control', 'no-store');
  logEvent(req.user.id, 'admin_buyers_excel', `${d.rows.length} rows`);
  res.send(Buffer.from(await wb.xlsx.writeBuffer()));
});

// ---------------------------------------------------------------- settings and website text
const SETTING_GROUPS = [
  ['Home page', ['home_title', 'home_sub', 'numbers', 'classes_count']],
  ['Faculty (one person per line: name | role | details)', ['faculty', 'faculty_more', 'faculty_disclaimer']],
  ['Batch and offers', ['batch_start', 'schedule_text', 'early_bird_ends', 'early_bird_text', 'oto_slug', 'oto_pct', 'oto_minutes', 'validity_text', 'live_or_recorded', 'material_format', 'video_classes_value']],
  ['Class plan (one class per line: unit | title | flags)', ['class_plan']],
  ['Payments and demo mode', ['demo_payments', 'demo_otp', 'order_prefix']],
  ['Business, GST and legal pages', ['business_name', 'business_address', 'support_email', 'support_phone', 'support_hours', 'whatsapp', 'private_group_url', 'gst_registered', 'gstin', 'gst_rate', 'home_state', 'refund_days', 'refund_usage', 'refund_process_days']],
  ['Free quiz banner', ['promo_title', 'promo_text']],
  ['Student area', ['courses_menu_label']],
];
r.get('/settings', (req, res) => {
  res.json({ groups: SETTING_GROUPS.map(([g, keys]) => ({ group: g, items: keys.map(k => ({ key: k, value: getSetting(k), def: SETTING_DEFAULTS[k] })) })),
    live: { razorpay: !!cfg.RAZORPAY_KEY_ID, sms: !!cfg.SMS_PROVIDER } });
});
r.post('/settings', (req, res) => {
  const vals = (req.body || {}).values || {};
  const allowed = new Set(SETTING_GROUPS.flatMap(g => g[1]));
  const up = db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  db.transaction(() => { for (const [k, v] of Object.entries(vals)) if (allowed.has(k)) up.run(k, String(v).slice(0, 20000)); })();
  logEvent(req.user.id, 'admin_settings', Object.keys(vals).join(',').slice(0, 300));
  res.json({ ok: true });
});

// ---------------------------------------------------------------- announcements
r.get('/announcements', (req, res) => res.json({ items: db.prepare('SELECT * FROM announcements ORDER BY id DESC').all() }));
r.post('/announcements', (req, res) => {
  const b = req.body || {};
  if (!b.title) return res.status(400).json({ error: 'Enter a title.' });
  if (b.id) db.prepare('UPDATE announcements SET title=?, body=?, link=?, pinned=? WHERE id=?').run(b.title, b.body || null, b.link || null, b.pinned ? 1 : 0, Number(b.id));
  else db.prepare('INSERT INTO announcements(title,body,link,pinned,created_at) VALUES (?,?,?,?,?)').run(b.title, b.body || null, b.link || null, b.pinned ? 1 : 0, now());
  res.json({ ok: true });
});
r.delete('/announcements/:id', (req, res) => { db.prepare('DELETE FROM announcements WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }); });

// ---------------------------------------------------------------- reports
r.get('/reports', (req, res) => {
  const mode = req.query.demo === '1' ? 'demo' : 'live';
  const since = now() - 30 * 86400000;
  const daily = db.prepare(`SELECT date((paid_at/1000)+19800,'unixepoch') d, COUNT(*) n, SUM(amount_paise) s FROM orders WHERE status='paid' AND mode=? AND paid_at>? GROUP BY d ORDER BY d`).all(mode, since);
  const byProduct = db.prepare(`SELECT oi.title, COUNT(*) n, SUM(oi.paid_paise) s FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.status='paid' AND o.mode=? AND COALESCE(o.refund_status,'')<>'refunded' GROUP BY oi.product_id ORDER BY s DESC`).all(mode);
  const coupons = db.prepare(`SELECT coupon, COUNT(*) n, SUM(discount_paise) off, SUM(amount_paise) s FROM orders WHERE status='paid' AND mode=? AND coupon IS NOT NULL GROUP BY coupon ORDER BY n DESC`).all(mode);
  const paidOrders = db.prepare("SELECT COUNT(*) c FROM orders WHERE status='paid' AND mode=? AND COALESCE(parent_order,0)=0").get(mode).c;
  const bumps = db.prepare("SELECT COUNT(*) c, COALESCE(SUM(oi.paid_paise),0) s FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.status='paid' AND o.mode=? AND oi.kind='bump'").get(mode);
  const otos = db.prepare("SELECT COUNT(*) c, COALESCE(SUM(oi.paid_paise),0) s FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.status='paid' AND o.mode=? AND oi.kind='oto'").get(mode);
  const upgrades = db.prepare("SELECT COUNT(*) c FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.status='paid' AND o.mode=? AND oi.credit_paise>0").get(mode).c;
  const started = db.prepare("SELECT COUNT(*) c FROM orders WHERE mode=? AND created_at>?").get(mode, since).c;
  const paid30 = db.prepare("SELECT COUNT(*) c FROM orders WHERE mode=? AND status='paid' AND created_at>?").get(mode, since).c;
  const mocks = db.prepare(`SELECT t.title, COUNT(a.id) n, COUNT(DISTINCT a.user_id) u, ROUND(AVG(a.score),1) avg FROM tests t LEFT JOIN attempts a ON a.test_id=t.id AND a.submitted_at IS NOT NULL WHERE t.published=1 GROUP BY t.id ORDER BY n DESC LIMIT 20`).all();
  res.json({ mode, daily, byProduct, coupons, upsell: { paidOrders, bumps, otos, upgrades }, funnel: { started, paid: paid30 }, mocks });
});

module.exports = r;
