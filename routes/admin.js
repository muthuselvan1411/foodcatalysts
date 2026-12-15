const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const { db, now, logEvent } = require('../lib/db');
const { requireAdmin } = require('../lib/auth');
const { pageCount, forgetBook } = require('../lib/pages');
const { importWorkbook, importCsv, importText, writeTemplate, templateCsv } = require('../lib/importer');
const { grant } = require('./pay');
const cfg = require('../lib/config');
const { enqueue, inputOf } = require('../lib/video');
const { slugify } = require('../lib/seo');
const quiz = require('../lib/quiz');
const bigUpload = multer({ dest: os.tmpdir(), limits: { fileSize: 4 * 1024 * 1024 * 1024 } });
const UPLOAD_PART_SIZE = 8 * 1024 * 1024;
const MAX_VIDEO_SIZE = 4 * 1024 * 1024 * 1024;
let uploadStorage;
const r2Uploads = () => uploadStorage || (uploadStorage = new (require('../lib/storage').R2StorageProvider)());

const r = express.Router();
r.use(requireAdmin);
const upload = multer({ dest: os.tmpdir(), limits: { fileSize: 300 * 1024 * 1024 } });
function fileHeader(file, bytes) {
  const fd = fs.openSync(file, 'r');
  try { const buf = Buffer.alloc(bytes); fs.readSync(fd, buf, 0, bytes, 0); return buf.toString(); }
  finally { fs.closeSync(fd); }
}

// launch check (same list as `node scripts/launch_check.js`) and database backups
r.get('/launch-check', (req, res) => {
  const bk = require('../lib/backup');
  res.json({ findings: require('../lib/launch-check').launchCheck(), backups: bk.list().slice(-5).reverse(), live: cfg.LIVE_SITE });
});
r.post('/backup', (req, res) => {
  try { const name = require('../lib/backup').backupNow(); logEvent(req.user.id, 'admin_backup', name); res.json({ ok: true, file: name, message: `Backup saved: data/backups/${name}` }); }
  catch (e) { res.status(500).json({ error: 'Backup failed: ' + e.message }); }
});

let videoSizeCache = { at: 0, bytes: 0 };
async function folderBytes(dir) {
  let total = 0;
  for (const item of await fs.promises.readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, item.name);
    if (item.isDirectory()) total += await folderBytes(file);
    else if (item.isFile()) total += (await fs.promises.stat(file)).size;
  }
  return total;
}
r.get('/system', async (req, res) => {
  try {
    if (Date.now() - videoSizeCache.at > 300000) videoSizeCache = { at: Date.now(), bytes: await folderBytes(path.join(cfg.DATA_DIR, 'videos')) };
    const disk = fs.statfsSync(cfg.DATA_DIR);
    res.json({ uptimeSeconds: Math.round(process.uptime()), memoryBytes: process.memoryUsage().rss,
      systemFreeBytes: os.freemem(), systemTotalBytes: os.totalmem(), loadAverage1m: os.loadavg()[0],
      diskFreeBytes: disk.bavail * disk.bsize, diskTotalBytes: disk.blocks * disk.bsize,
      videoStorageBytes: videoSizeCache.bytes, videoTrafficThisMonthBytes: require('../lib/usage').current(),
      pendingVideoJobs: require('../lib/video').pendingCount(), videoTrafficIsEstimate: true });
  } catch (e) { res.status(503).json({ error: 'System metrics unavailable.' }); }
});

r.get('/overview', (req, res) => {
  const c = q => db.prepare(q).get().c;
  res.json({
    users: c('SELECT COUNT(*) c FROM users'), paid: c("SELECT COUNT(DISTINCT user_id) c FROM entitlements WHERE revoked=0"),
    revenue: (db.prepare("SELECT COALESCE(SUM(amount_paise),0) s FROM orders WHERE status='paid' AND mode<>'demo' AND COALESCE(refund_status,'')<>'refunded'").get().s) / 100,
    attempts: c('SELECT COUNT(*) c FROM attempts'), books: c('SELECT COUNT(*) c FROM books'), tests: c('SELECT COUNT(*) c FROM tests'),
    chapters: c('SELECT COUNT(*) c FROM chapters'),
    chaptersReady: (() => { const s = require('../lib/store'); return db.prepare('SELECT unit FROM chapters').all().filter(x => s.unitBooks(s.unitNo(x.unit)).some(v => v.books.length)).length; })(),
    videos: c("SELECT COUNT(*) c FROM videos WHERE status='ready'"), products: c('SELECT COUNT(*) c FROM products WHERE active=1'),
    quizDays: c('SELECT COUNT(*) c FROM quiz_days'), quizDaysReady: c('SELECT COUNT(*) c FROM quiz_days WHERE test_id IS NOT NULL OR video_id IS NOT NULL'),
    pages: c('SELECT COUNT(*) c FROM pages WHERE published=1'), payments: !!cfg.RAZORPAY_KEY_ID, demo: require('../lib/chrome').demoFlags().any, seo: !!cfg.GOOGLE_SITE_VERIFICATION,
    alerts24h: c(`SELECT COUNT(*) c FROM events WHERE ts > ${now() - 86400000} AND kind IN ('rate_limited','device_limit','login_blocked_active_device','print_attempt','devtools','screenshot_key','exam_violation','payment_bad_signature','save_attempt')`),
  });
});

// ---- books
r.get('/books', (req, res) => {
  const books = db.prepare('SELECT * FROM books ORDER BY id').all();
  for (const b of books) b.products = db.prepare("SELECT p.id,p.title FROM product_items pi JOIN products p ON p.id=pi.product_id WHERE pi.item_type='book' AND pi.item_id=?").all(b.id);
  const products = db.prepare("SELECT id,title FROM products WHERE slug IS NOT NULL AND kind IN ('book','pyq') ORDER BY ord").all();
  res.json({ books, products });
});
r.post('/books/:id/group', (req, res) => {
  const group = (req.body || {}).group === 'test_batch' ? 'test_batch' : null;
  const changed = db.prepare('UPDATE books SET library_group=? WHERE id=?').run(group, Number(req.params.id));
  if (!changed.changes) return res.status(404).json({ error: 'Book not found.' });
  res.json({ ok: true });
});
r.post('/books/:id/link', (req, res) => {
  const bid = Number(req.params.id), pid = Number((req.body || {}).product_id);
  // this list chooses only the single-book product (kinds book / pyq) that sells it: the same PDF stays in
  // every other course that uses it (Courses → Manage → Add existing)
  db.prepare("DELETE FROM product_items WHERE item_type='book' AND item_id=? AND product_id IN (SELECT id FROM products WHERE kind IN ('book','pyq'))").run(bid);
  if (pid) require('../lib/store').addItem(pid, 'book', bid);
  res.json({ ok: true });
});
r.post('/books', upload.single('pdf'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose a PDF file.' });
    const head = fileHeader(req.file.path, 5);
    if (head !== '%PDF-') { fs.unlinkSync(req.file.path); return res.status(400).json({ error: 'That is not a PDF.' }); }
    const name = crypto.randomBytes(12).toString('hex') + '.pdf';
    const dest = path.join(cfg.DATA_DIR, 'books', name);
    fs.copyFileSync(req.file.path, dest); fs.unlinkSync(req.file.path);
    const pages = await pageCount(dest);
    const title = (req.body.title || req.file.originalname.replace(/\.pdf$/i, '')).slice(0, 150);
    const group = req.body.library_group === 'test_batch' ? 'test_batch' : null;
    const id = Number(db.prepare('INSERT INTO books(title,file,pages,created_at,library_group) VALUES (?,?,?,?,?)').run(title, name, pages, now(), group).lastInsertRowid);
    // which product unlocks it: the one chosen, or a guess from the title
    const { productForTitle, linkBook } = require('../lib/starter-books');
    const pid = Number(req.body.product_id) || (productForTitle(title) || {}).id;
    linkBook(id, pid, req.body.product_id ? Number(req.body.section_id) || null : null);
    const prod = pid ? db.prepare('SELECT title FROM products WHERE id=?').get(pid) : null;
    res.json({ id, title, pages, product: prod && prod.title });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
r.delete('/books/:id', (req, res) => {
  const b = db.prepare('SELECT * FROM books WHERE id=?').get(Number(req.params.id));
  if (!b) return res.status(404).json({ error: 'Not found' });
  db.prepare("DELETE FROM product_items WHERE item_type='book' AND item_id=?").run(b.id);
  db.prepare('DELETE FROM books WHERE id=?').run(b.id);
  forgetBook(b.id);
  fs.rmSync(path.join(cfg.DATA_DIR, 'books', b.file), { force: true });
  fs.rmSync(path.join(cfg.DATA_DIR, 'cache', `book${b.id}`), { recursive: true, force: true });
  res.json({ ok: true });
});

// ---- tests
r.get('/tests', (req, res) => res.json({ tests: db.prepare(`SELECT t.*, (SELECT COUNT(*) FROM questions q WHERE q.test_id=t.id) questions,
  (SELECT COUNT(*) FROM attempts a WHERE a.test_id=t.id) attempts FROM tests t ORDER BY t.id DESC`).all() }));
// question templates (Excel: How to fill, Test, Questions; CSV: the Questions columns)
r.get(['/template.xlsx', '/question-template.xlsx'], async (req, res) => {
  const f = path.join(os.tmpdir(), `fc_template_${crypto.randomBytes(6).toString('hex')}.xlsx`);
  await writeTemplate(f);
  res.download(f, 'Food_Catalysts_Question_Template.xlsx', () => fs.rmSync(f, { force: true }));
});
r.get('/question-template.csv', (req, res) => {
  res.set('Content-Disposition', 'attachment; filename="Food_Catalysts_Question_Template.csv"').type('text/csv; charset=utf-8').send(templateCsv());
});
// link an item to a course (product) when the upload form came from Admin → Courses
// (section_id: put it into that chapter / sub-chapter of the course)
const linkToCourse = (courseId, type, itemId, sectionId) => {
  const pid = Number(courseId);
  if (pid && itemId && db.prepare('SELECT 1 FROM products WHERE id=?').get(pid)) require('../lib/store').addItem(pid, type, Number(itemId), Number(sectionId) || null);
};
r.post('/tests/import', upload.single('file'), async (req, res) => {
  // three ways: Excel file (settings inside the file), CSV file or pasted text (settings from the form)
  const b = req.body || {};
  const meta = { title: b.title, exam: b.exam, year: b.year, kind: b.kind, 'duration (min)': b.duration, 'marks per question': b.marks,
    'negative mark': b.neg, free: b.free, published: b.published, instructions: b.instructions, description: b.description };
  const replaceId = b.replaceId ? Number(b.replaceId) : null;
  try {
    let out;
    if (req.file && /\.xlsx$/i.test(req.file.originalname)) out = await importWorkbook(req.file.path, replaceId, meta);
    else if (req.file && /\.csv$/i.test(req.file.originalname)) out = importCsv(fs.readFileSync(req.file.path, 'utf8'), meta, replaceId);
    else if (b.text && b.text.trim()) out = importText(b.text, meta, replaceId);
    else return res.status(400).json({ error: 'Choose an Excel/CSV file or paste the questions.' });
    if (out.testId && b.quizDay) {   // link straight to a day of the free quiz challenge
      db.prepare('UPDATE quiz_days SET test_id=? WHERE day=?').run(out.testId, Number(b.quizDay));
      db.prepare('UPDATE tests SET free=1, published=1 WHERE id=?').run(out.testId);   // the free quiz materials are open to everyone
    }
    if (out.testId && b.course_id) linkToCourse(b.course_id, 'test', out.testId, b.section_id);
    // mock type + chapter: chosen in the form, or guessed from the title ("Unit 1 Mock 3 – Sec 4 to 16" → topic, chapter 1)
    if (out.testId && !b.quizDay) {
      const t = db.prepare('SELECT title, kind FROM tests WHERE id=?').get(out.testId);
      const g = require('../lib/store').guessMockMeta(t.title, t.kind);
      const series = ['topic', 'chapter', 'full', 'pyq'].includes(b.series) ? b.series : b.series === 'none' ? null : g.series;
      const unit = ['topic', 'chapter'].includes(series) ? (Number(b.unit_no) || g.unit_no || null) : null;
      db.prepare('UPDATE tests SET series=?, unit_no=? WHERE id=?').run(series, unit, out.testId);
      out.series = series; out.unit_no = unit;
    }
    res.json(out);
  } catch (e) { res.status(400).json({ error: e.message }); }
  finally { if (req.file) fs.rmSync(req.file.path, { force: true }); }
});
r.post('/tests/:id', (req, res) => {
  const t = db.prepare('SELECT * FROM tests WHERE id=?').get(Number(req.params.id));
  if (!t) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  db.prepare('UPDATE tests SET title=?, duration_min=?, neg_mark=?, marks_per_q=?, free=?, published=? WHERE id=?').run(
    b.title ?? t.title, Number(b.duration_min ?? t.duration_min), Number(b.neg_mark ?? t.neg_mark), Number(b.marks_per_q ?? t.marks_per_q),
    b.free === undefined ? t.free : (b.free ? 1 : 0), b.published === undefined ? t.published : (b.published ? 1 : 0), t.id);
  res.json({ ok: true });
});
// Delete a test. It is also taken out of every course plan. If students have already taken it, nothing is deleted
// unless force is sent (the admin confirmed that their scores will be lost too); unticking "Published" hides it instead.
function deleteTest(req, res) {
  const t = db.prepare('SELECT id,title FROM tests WHERE id=?').get(Number(req.params.id));
  if (!t) return res.status(404).json({ error: 'This test was not found (already deleted?).' });
  const taken = db.prepare("SELECT COUNT(DISTINCT a.user_id) n FROM attempts a JOIN users u ON u.id=a.user_id WHERE a.test_id=? AND u.role<>'admin'").get(t.id).n;
  const force = req.body && req.body.force === true;
  if (taken && !force) return res.status(409).json({ needForce: true, students: taken,
    error: `${taken} student${taken === 1 ? ' has' : 's have'} taken "${t.title}". Deleting it also deletes their scores.` });
  const courses = db.prepare("SELECT COUNT(DISTINCT product_id) n FROM product_items WHERE item_type='test' AND item_id=?").get(t.id).n;
  db.transaction(() => {
    db.prepare("DELETE FROM product_items WHERE item_type='test' AND item_id=?").run(t.id);
    db.prepare('DELETE FROM tests WHERE id=?').run(t.id);   // sections, questions, attempts, answers go with it
  })();
  logEvent(req.user.id, 'admin_test_delete', `${t.id} ${t.title}${taken ? ` (${taken} students' scores)` : ''}`);
  res.json({ ok: true, courses, message: `Deleted "${t.title}"${courses ? ` and removed it from ${courses} course${courses === 1 ? '' : 's'}` : ''}.` });
}
r.delete('/tests/:id', deleteTest);
r.post('/tests/:id/delete', deleteTest);

// ---- products
r.get('/products', (req, res) => {
  const products = db.prepare('SELECT * FROM products ORDER BY id').all();
  for (const p of products) p.items = db.prepare('SELECT item_type,item_id FROM product_items WHERE product_id=?').all(p.id);
  res.json({ products });
});
r.post('/products', upload.fields([{ name: 'image', maxCount: 1 }, { name: 'partner_logo', maxCount: 1 }]), (req, res) => {
  const b = req.body || {};
  const items = typeof b.items === 'string' ? JSON.parse(b.items || '[]') : b.items;
  const { id, title, description, price_rupees, validity_days } = b;
  const active = !(b.active === false || b.active === '0' || b.active === 'false');
  if (!title || price_rupees === undefined || price_rupees === '') return res.status(400).json({ error: 'Course name and price are required.' });
  // on sale at ₹0 = free for anyone who clicks Buy; allowed only if it already was (accepted in Courses → Manage)
  if (active && !(Number(price_rupees) > 0) && !(id && db.prepare('SELECT 1 FROM products WHERE id=? AND active=1 AND price_paise=0').get(Number(id))))
    return res.status(400).json({ error: 'On sale at ₹0 means anyone could get it free. Set the price, or untick On sale. (To make a course free on purpose, use Courses → Manage → Save.)' });
  const saveImg = f => {
    if (!f) return null;
    const head = fileHeader(f.path, 4);
    const ext = head[0] === 0x89 ? '.png' : head[0] === 0xff ? '.jpg' : null;
    if (!ext) { fs.rmSync(f.path); throw new Error('Images must be PNG or JPG.'); }
    const n = crypto.randomBytes(8).toString('hex') + ext;
    fs.copyFileSync(f.path, path.join(cfg.DATA_DIR, 'public', n)); fs.rmSync(f.path);
    return n;
  };
  let image, plogo;
  try { image = saveImg(req.files && req.files.image && req.files.image[0]); plogo = saveImg(req.files && req.files.partner_logo && req.files.partner_logo[0]); }
  catch (e) { return res.status(400).json({ error: e.message }); }
  const vals = [title, description || '', Math.round(Number(price_rupees) * 100), validity_days ? Number(validity_days) : null, active ? 1 : 0, b.partner || null, b.highlights_md || null, b.faculty_md || null];
  const pid = db.transaction(() => {
    let pid = id ? Number(id) : null;
    if (pid) db.prepare('UPDATE products SET title=?,description=?,price_paise=?,validity_days=?,active=?,partner=?,highlights_md=?,faculty_md=? WHERE id=?').run(...vals, pid);
    else pid = db.prepare('INSERT INTO products(title,description,price_paise,validity_days,active,partner,highlights_md,faculty_md,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(...vals, now()).lastInsertRowid;
    if (image) db.prepare('UPDATE products SET image=? WHERE id=?').run(image, pid);
    if (plogo) db.prepare('UPDATE products SET partner_logo=? WHERE id=?').run(plogo, pid);
    if (Array.isArray(items)) {
      // keep the course plan order of items that stay; new ones go to the end
      // (and the chapter each one sits in)
      const old = new Map(db.prepare('SELECT item_type,item_id,ord,section_id,demo FROM product_items WHERE product_id=?').all(pid).map(x => [x.item_type + ':' + x.item_id, x]));
      db.prepare('DELETE FROM product_items WHERE product_id=?').run(pid);
      let next = Math.max(0, ...[...old.values()].map(x => Number(x.ord)).filter(Number.isFinite)) + 1;
      for (const it of items) if (['book', 'test', 'all_tests', 'all_books', 'video', 'all_videos'].includes(it.item_type)) {
        const iid = Number(it.item_id || 0), o = old.get(it.item_type + ':' + iid);
        db.prepare('INSERT OR IGNORE INTO product_items(product_id,item_type,item_id,ord,section_id,demo) VALUES (?,?,?,?,?,?)').run(pid, it.item_type, iid, o ? o.ord : next++, o ? o.section_id : null, o ? o.demo : 0);
      }
    }
    return pid;
  })();
  res.json({ id: Number(pid) });
});

// ---- users
r.get('/users', (req, res) => {
  const q = `%${(req.query.q || '').trim()}%`;
  const users = db.prepare(`SELECT u.id,u.name,u.email,u.phone,u.role,u.blocked,u.created_at,
      (SELECT COUNT(*) FROM devices d WHERE d.user_id=u.id) devices,
      (SELECT GROUP_CONCAT(p.title, ', ') FROM entitlements e JOIN products p ON p.id=e.product_id WHERE e.user_id=u.id AND e.revoked=0) products,
      (SELECT COUNT(*) FROM events ev WHERE ev.user_id=u.id AND ev.kind IN ('rate_limited','print_attempt','devtools','screenshot_key','exam_violation','device_limit','save_attempt')) alerts
    FROM users u WHERE u.name LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR CAST(u.id AS TEXT) = ? ORDER BY u.id DESC LIMIT 200`).all(q, q, q, (req.query.q || '').trim());
  res.json({ users });
});
r.get('/users/:id', (req, res) => {
  const id = Number(req.params.id);
  const u = db.prepare('SELECT id,name,email,phone,role,blocked,created_at FROM users WHERE id=?').get(id);
  if (!u) return res.status(404).json({ error: 'Not found' });
  res.json({ user: u,
    devices: db.prepare('SELECT label, first_seen FROM devices WHERE user_id=?').all(id),
    entitlements: db.prepare('SELECT e.id, p.title, e.source, e.created_at, e.expires_at, e.revoked FROM entitlements e JOIN products p ON p.id=e.product_id WHERE e.user_id=?').all(id),
    events: db.prepare('SELECT kind, detail, ip, ts FROM events WHERE user_id=? ORDER BY id DESC LIMIT 100').all(id),
    pagesToday: db.prepare('SELECT COUNT(*) c FROM page_views WHERE user_id=? AND ts>?').get(id, now() - 86400000).c });
});
r.post('/users/:id/password', async (req, res) => {
  const id = Number(req.params.id);
  const u = db.prepare('SELECT id,role FROM users WHERE id=?').get(id);
  if (!u || u.role !== 'student') return res.status(404).json({ error: 'Student not found.' });
  const password = String((req.body || {}).password || '');
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  db.prepare('UPDATE users SET pass_hash=? WHERE id=?').run(await require('bcryptjs').hash(password, 11), id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
  logEvent(id, 'password_reset_by_admin', `by ${req.user.email}`);
  res.json({ ok: true });
});
// admins (and your own account) can never be blocked or deleted here: that would lock the owner out of Admin
function protectedUser(req, res, id) {
  const u = db.prepare('SELECT id, role FROM users WHERE id=?').get(id);
  if (!u) { res.status(404).json({ error: 'User not found.' }); return null; }
  if (u.id === req.user.id) { res.status(400).json({ error: 'You cannot block or delete your own account.' }); return null; }
  if (u.role === 'admin') { res.status(400).json({ error: 'Admin accounts cannot be blocked or deleted here.' }); return null; }
  return u;
}
r.post('/users/:id/block', (req, res) => {
  const id = Number(req.params.id), b = (req.body || {}).blocked ? 1 : 0;
  if (b && !protectedUser(req, res, id)) return;
  db.prepare('UPDATE users SET blocked=? WHERE id=?').run(b, id);
  if (b) db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
  logEvent(id, b ? 'blocked_by_admin' : 'unblocked_by_admin', req.user.email);
  res.json({ ok: true });
});
// Delete a student. With PAID orders the money records must stay (accounts, GST, refunds), so the account is
// emptied instead: personal details replaced, access and progress removed, login impossible, orders kept as
// "Deleted user #ID". Without paid orders everything about the student is removed for good.
r.post('/users/:id/delete', (req, res) => {
  const id = Number(req.params.id);
  const u = protectedUser(req, res, id); if (!u) return;
  const paid = db.prepare("SELECT COUNT(*) c FROM orders WHERE user_id=? AND status NOT IN ('created','failed')").get(id).c;
  db.transaction(() => {
    for (const t of ['page_views', 'progress']) db.prepare(`DELETE FROM ${t} WHERE user_id=?`).run(id);
    db.prepare('UPDATE feedback SET user_id=NULL WHERE user_id=?').run(id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    db.prepare('DELETE FROM devices WHERE user_id=?').run(id);
    db.prepare('DELETE FROM entitlements WHERE user_id=?').run(id);
    db.prepare('DELETE FROM attempts WHERE user_id=?').run(id);
    const ph = db.prepare('SELECT phone FROM users WHERE id=?').get(id).phone;
    db.prepare('DELETE FROM otp_codes WHERE phone=?').run(ph);
    if (paid) {
      db.prepare("DELETE FROM orders WHERE user_id=? AND status IN ('created','failed')").run(id);
      db.prepare(`UPDATE users SET name=?, email=?, phone=?, pass_hash='!deleted', blocked=1, state=NULL, exam_target=NULL WHERE id=?`)
        .run(`Deleted user #${id}`, `deleted-${id}@deleted.local`, `deleted-${id}`, id);
      db.prepare('DELETE FROM events WHERE user_id=?').run(id);
    } else {
      db.prepare('DELETE FROM orders WHERE user_id=?').run(id);
      db.prepare('DELETE FROM events WHERE user_id=?').run(id);
      db.prepare('DELETE FROM users WHERE id=?').run(id);
    }
  })();
  logEvent(null, 'user_deleted_by_admin', `user ${id} (${paid ? 'emptied, ' + paid + ' paid order(s) kept' : 'removed'}) by ${req.user.email}`);
  res.json({ ok: true, kept_orders: paid });
});
r.post('/users/:id/reset-devices', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM devices WHERE user_id=?').run(id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
  logEvent(id, 'devices_reset', req.user.email);
  res.json({ ok: true });
});
r.post('/users/:id/grant', (req, res) => {
  grant(Number(req.params.id), Number((req.body || {}).productId), 'admin', null);
  res.json({ ok: true });
});
r.post('/entitlements/:id/revoke', (req, res) => {
  db.prepare('UPDATE entitlements SET revoked=1 WHERE id=?').run(Number(req.params.id)); res.json({ ok: true });
});
r.post('/users/:id/password', async (req, res) => {
  const p = String((req.body || {}).password || '');
  if (p.length < 8) return res.status(400).json({ error: 'At least 8 characters.' });
  db.prepare('UPDATE users SET pass_hash=? WHERE id=?').run(await bcrypt.hash(p, 11), Number(req.params.id));
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ---- security alerts
r.get('/events', (req, res) => {
  res.json({ events: db.prepare(`SELECT ev.*, u.name, u.phone FROM events ev LEFT JOIN users u ON u.id=ev.user_id
    WHERE ev.kind NOT IN ('login','exam_start') ORDER BY ev.id DESC LIMIT 300`).all() });
});

// ---- leak tracing: who viewed a given page of a book, and when
r.get('/trace', (req, res) => {
  const { book, page } = req.query;
  res.json({ views: db.prepare(`SELECT pv.user_id, u.name, u.phone, u.email, COUNT(*) times, MAX(pv.ts) last FROM page_views pv JOIN users u ON u.id=pv.user_id
    WHERE pv.book_id=? AND pv.page=? GROUP BY pv.user_id ORDER BY last DESC`).all(Number(book), Number(page)) });
});

// ---- chapters (course contents: available / uploading soon)
// each chapter with its notes as students see them: the volume products of that unit and the PDFs mapped to them
r.get('/chapters', (req, res) => {
  const store = require('../lib/store');
  res.json({ chapters: db.prepare('SELECT * FROM chapters ORDER BY course, ord, id').all().map(c => ({ ...c,
    vols: store.unitBooks(store.unitNo(c.unit)).map(v => ({ id: v.product.id, title: v.product.title, active: v.product.active, books: v.books })) })) });
});
r.post('/chapters', (req, res) => {
  const b = req.body || {};
  if (!b.unit || !b.title) return res.status(400).json({ error: 'Unit and title are required.' });
  const vals = [b.course || 'FSO Complete Course', b.unit, b.title, b.topics || '', b.book_id ? Number(b.book_id) : null, b.expected || null, Number(b.ord || 0)];
  if (b.id) db.prepare('UPDATE chapters SET course=?,unit=?,title=?,topics=?,book_id=?,expected=?,ord=? WHERE id=?').run(...vals, Number(b.id));
  else db.prepare('INSERT INTO chapters(course,unit,title,topics,book_id,expected,ord) VALUES (?,?,?,?,?,?,?)').run(...vals);
  res.json({ ok: true });
});
r.delete('/chapters/:id', (req, res) => { db.prepare('DELETE FROM chapters WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }); });

// ---- public pages: syllabus and articles (SEO)
r.get('/pages', (req, res) => res.json({ pages: db.prepare('SELECT id,kind,slug,title,seo_title,description,keywords,published,file_name,updated_at FROM pages ORDER BY updated_at DESC').all() }));
r.get('/pages/:id', (req, res) => res.json({ page: db.prepare('SELECT * FROM pages WHERE id=?').get(Number(req.params.id)) }));
r.post('/pages', upload.fields([{ name: 'file', maxCount: 1 }, { name: 'file2', maxCount: 1 }]), (req, res) => {
  const b = req.body || {};
  if (!b.title) return res.status(400).json({ error: 'Title is required.' });
  const slug = slugify(b.slug || b.title);
  const saveAtt = f => {
    if (!f) return [null, null];
    if (fileHeader(f.path, 5) !== '%PDF-') { fs.rmSync(f.path); throw new Error('Attachments must be PDFs.'); }
    const n = crypto.randomBytes(8).toString('hex') + '.pdf';
    fs.copyFileSync(f.path, path.join(cfg.DATA_DIR, 'public', n)); fs.rmSync(f.path);
    return [n, f.originalname];
  };
  let file, fileName, file2, file2Name;
  try {
    [file, fileName] = saveAtt(req.files && req.files.file && req.files.file[0]);
    [file2, file2Name] = saveAtt(req.files && req.files.file2 && req.files.file2[0]);
  } catch (e) { return res.status(400).json({ error: e.message }); }
  const kind = b.kind === 'syllabus' ? 'syllabus' : 'article';
  const pub = b.published === '1' || b.published === 'true' ? 1 : 0;
  try {
    if (b.id) {
      const old = db.prepare('SELECT file FROM pages WHERE id=?').get(Number(b.id));
      db.prepare('UPDATE pages SET kind=?,slug=?,title=?,seo_title=?,description=?,keywords=?,body_md=?,published=?,updated_at=? WHERE id=?')
        .run(kind, slug, b.title, b.seo_title || null, b.description || null, b.keywords || null, b.body_md || '', pub, now(), Number(b.id));
      if (file) {
        db.prepare('UPDATE pages SET file=?, file_name=? WHERE id=?').run(file, fileName, Number(b.id));
        if (old && old.file) fs.rmSync(path.join(cfg.DATA_DIR, 'public', old.file), { force: true });
      }
      if (file2) db.prepare('UPDATE pages SET file2=?, file2_name=? WHERE id=?').run(file2, file2Name, Number(b.id));
    } else {
      db.prepare('INSERT INTO pages(kind,slug,title,seo_title,description,keywords,body_md,file,file_name,file2,file2_name,published,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(kind, slug, b.title, b.seo_title || null, b.description || null, b.keywords || null, b.body_md || '', file, fileName, file2 || null, file2Name || null, pub, now(), now());
    }
    res.json({ ok: true, url: `/${kind === 'syllabus' ? 'syllabus' : 'articles'}/${slug}` });
  } catch (e) { res.status(400).json({ error: /UNIQUE/.test(e.message) ? 'Another page already uses this web address (slug).' : e.message }); }
});
r.delete('/pages/:id', (req, res) => {
  const p = db.prepare('SELECT file FROM pages WHERE id=?').get(Number(req.params.id));
  if (p && p.file) fs.rmSync(path.join(cfg.DATA_DIR, 'public', p.file), { force: true });
  db.prepare('DELETE FROM pages WHERE id=?').run(Number(req.params.id)); res.json({ ok: true });
});

// ---- recorded classes
r.get('/video-uploads/config', (req, res) => res.json({ directR2: !!(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_MEDIA_BUCKET), partSize: UPLOAD_PART_SIZE }));
r.post('/video-uploads', async (req, res) => {
  const b = req.body || {}, size = Number(b.size), title = String(b.title || '').trim().slice(0, 150);
  if (!title || !Number.isSafeInteger(size) || size < 1024 || size > MAX_VIDEO_SIZE || !/\.mp4$/i.test(String(b.filename || '')) ||
      !['video/mp4', 'application/octet-stream', ''].includes(String(b.type || ''))) return res.status(400).json({ error: 'Choose an MP4 video up to 4 GB and enter its title.' });
  const id = crypto.randomUUID(), key = `uploads/${id}.mp4`;
  const uploadId = await r2Uploads().beginMultipart(key);
  db.prepare(`INSERT INTO video_upload_sessions(id,admin_id,object_key,upload_id,filename,title,size_bytes,chapter_id,free,ord,course_id,section_id,quiz_day,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, req.user.id, key, uploadId, String(b.filename).slice(0, 200), title, size,
    b.chapter_id ? Number(b.chapter_id) : null, (b.free === true || b.free === '1') ? 1 : 0, Number(b.ord || 0), b.course_id ? Number(b.course_id) : null,
    b.section_id ? Number(b.section_id) : null, b.quiz_day ? Number(b.quiz_day) : null, now(), now());
  res.json({ id, partSize: UPLOAD_PART_SIZE, partCount: Math.ceil(size / UPLOAD_PART_SIZE) });
});
function uploadSession(req, res) {
  const s = db.prepare('SELECT * FROM video_upload_sessions WHERE id=? AND admin_id=?').get(req.params.id, req.user.id);
  if (!s) res.status(404).json({ error: 'Upload session not found.' });
  return s;
}
r.get('/video-uploads/:id', async (req, res) => {
  const s = uploadSession(req, res); if (!s) return;
  if (s.state !== 'uploading') return res.json({ state: s.state, videoId: s.video_id });
  res.json({ state: s.state, size: s.size_bytes, partSize: UPLOAD_PART_SIZE, parts: await r2Uploads().listParts(s.object_key, s.upload_id) });
});
r.post('/video-uploads/:id/part', async (req, res) => {
  const s = uploadSession(req, res); if (!s) return;
  const number = Number(req.body?.number);
  if (s.state !== 'uploading' || !Number.isSafeInteger(number) || number < 1 || number > Math.ceil(s.size_bytes / UPLOAD_PART_SIZE)) return res.status(400).json({ error: 'Invalid upload part.' });
  res.set('Cache-Control', 'no-store').json({ url: await r2Uploads().signPart(s.object_key, s.upload_id, number), number });
});
r.post('/video-uploads/:id/complete', async (req, res) => {
  const s = uploadSession(req, res); if (!s) return;
  if (s.state === 'completed') return res.json({ id: s.video_id, status: 'processing' });
  if (s.state !== 'uploading') return res.status(409).json({ error: 'Upload is not active.' });
  const alreadyComplete = await r2Uploads().getMetadata(s.object_key).then(m => m.size === s.size_bytes).catch(() => false);
  if (!alreadyComplete) {
    const parts = await r2Uploads().listParts(s.object_key, s.upload_id);
    const count = Math.ceil(s.size_bytes / UPLOAD_PART_SIZE);
    if (parts.length !== count || parts.some((p, i) => p.number !== i + 1 || p.size !== (i === count - 1 ? s.size_bytes - i * UPLOAD_PART_SIZE : UPLOAD_PART_SIZE)))
      return res.status(409).json({ error: 'Some upload parts are missing or have the wrong size.' });
    await r2Uploads().finishMultipart(s.object_key, s.upload_id, parts);
  }
  const meta = await r2Uploads().getMetadata(s.object_key);
  if (meta.size !== s.size_bytes) return res.status(502).json({ error: 'Uploaded file size did not match.' });
  const id = db.transaction(() => {
    const videoId = db.prepare("INSERT INTO videos(title,chapter_id,source,status,free,ord,created_at) VALUES (?,?,'hls','processing',?,?,?)")
      .run(s.title, s.chapter_id, s.free, s.ord, now()).lastInsertRowid;
    linkToCourse(s.course_id, 'video', videoId, s.section_id);
    if (s.quiz_day) db.prepare('UPDATE quiz_days SET video_id=? WHERE day=?').run(videoId, s.quiz_day);
    db.prepare("UPDATE video_upload_sessions SET state='completed',video_id=?,updated_at=? WHERE id=?").run(videoId, now(), s.id);
    return videoId;
  })();
  enqueue(Number(id), s.object_key);
  res.json({ id, status: 'processing' });
});
r.delete('/video-uploads/:id', async (req, res) => {
  const s = uploadSession(req, res); if (!s) return;
  if (s.state === 'uploading') await r2Uploads().abortMultipart(s.object_key, s.upload_id);
  db.prepare("UPDATE video_upload_sessions SET state='cancelled',updated_at=? WHERE id=? AND state='uploading'").run(now(), s.id);
  res.json({ ok: true });
});
async function cleanupAbandonedVideoUploads() {
  const stale = db.prepare("SELECT id,object_key,upload_id FROM video_upload_sessions WHERE state='uploading' AND updated_at<? LIMIT 50").all(now() - 24 * 3600000);
  for (const s of stale) {
    try { await r2Uploads().abortMultipart(s.object_key, s.upload_id);
      db.prepare("UPDATE video_upload_sessions SET state='cancelled',updated_at=? WHERE id=?").run(now(), s.id);
    } catch (e) { console.error('Abandoned video upload cleanup:', e.message); }
  }
}
setTimeout(() => cleanupAbandonedVideoUploads().catch(() => {}), 60000).unref();
setInterval(() => cleanupAbandonedVideoUploads().catch(() => {}), 24 * 3600000).unref();
r.get('/videos', (req, res) => res.json({ videos: db.prepare(`SELECT v.*, c.unit, c.title chapter,
  j.state job_state,j.progress_pct,j.attempts,j.error job_error
  FROM videos v LEFT JOIN chapters c ON c.id=v.chapter_id LEFT JOIN video_jobs j ON j.video_id=v.id ORDER BY v.id DESC`).all() }));
r.post('/videos/:id/cancel', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || !require('../lib/video').cancel(id)) return res.status(409).json({ error: 'No active processing job for this video.' });
  res.json({ ok: true });
});
r.post('/videos', bigUpload.single('video'), async (req, res) => {
  const b = req.body || {};
  if (!b.title) { if (req.file) fs.rmSync(req.file.path, { force: true }); return res.status(400).json({ error: 'Title is required.' }); }
  const chapter = b.chapter_id ? Number(b.chapter_id) : null, free = b.free === '1' ? 1 : 0, ord = Number(b.ord || 0);
  if (b.vdo_id) {
    const id = db.prepare("INSERT INTO videos(title,chapter_id,source,vdo_id,status,free,ord,created_at) VALUES (?,?,'vdocipher',?,'ready',?,?,?)").run(b.title, chapter, b.vdo_id.trim(), free, ord, now()).lastInsertRowid;
    linkToCourse(b.course_id, 'video', id, b.section_id);
    if (b.quiz_day) db.prepare('UPDATE quiz_days SET video_id=? WHERE day=?').run(id, Number(b.quiz_day));
    return res.json({ id, status: 'ready' });
  }
  if (!req.file) return res.status(400).json({ error: 'Choose a video file (MP4) or enter a VdoCipher video ID.' });
  const disk = fs.statfsSync(cfg.DATA_DIR);
  const available = disk.bavail * disk.bsize;
  if (available < req.file.size * 2 + 512 * 1024 * 1024) {
    fs.rmSync(req.file.path, { force: true });
    return res.status(507).json({ error: 'Not enough free disk space to store and process this video.' });
  }
  const id = db.prepare("INSERT INTO videos(title,chapter_id,source,status,free,ord,created_at) VALUES (?,?,'hls','processing',?,?,?)").run(b.title, chapter, free, ord, now()).lastInsertRowid;
  linkToCourse(b.course_id, 'video', id, b.section_id);
  if (b.quiz_day) db.prepare('UPDATE quiz_days SET video_id=? WHERE day=?').run(id, Number(b.quiz_day));   // explanation video of a free quiz day
  try {
    await fs.promises.rename(req.file.path, inputOf(id));
  } catch (e) {
    if (e.code === 'EXDEV') {
      try { await fs.promises.copyFile(req.file.path, inputOf(id)); await fs.promises.rm(req.file.path); }
      catch (copyError) { db.prepare("UPDATE videos SET status='failed', error=? WHERE id=?").run(String(copyError.message).slice(0, 400), id); throw copyError; }
    } else { db.prepare("UPDATE videos SET status='failed', error=? WHERE id=?").run(String(e.message).slice(0, 400), id); throw e; }
  }
  enqueue(Number(id));
  res.json({ id, status: 'processing' });
});
r.post('/videos/:id', (req, res) => {
  const b = req.body || {};
  const v = db.prepare('SELECT * FROM videos WHERE id=?').get(Number(req.params.id));
  if (!v) return res.status(404).json({ error: 'Not found' });
  db.prepare('UPDATE videos SET title=?, chapter_id=?, free=?, ord=? WHERE id=?').run(b.title ?? v.title, b.chapter_id === undefined ? v.chapter_id : (b.chapter_id ? Number(b.chapter_id) : null),
    b.free === undefined ? v.free : (b.free ? 1 : 0), b.ord === undefined ? v.ord : Number(b.ord), v.id);
  res.json({ ok: true });
});
r.delete('/videos/:id', (req, res) => {
  const id = Number(req.params.id);
  const video = db.prepare('SELECT status FROM videos WHERE id=?').get(id);
  if (video?.status === 'processing') return res.status(409).json({ error: 'Cancel the processing job before deleting this video.' });
  db.prepare('DELETE FROM videos WHERE id=?').run(id);
  db.prepare("DELETE FROM product_items WHERE item_type='video' AND item_id=?").run(id);
  fs.rmSync(path.join(cfg.DATA_DIR, 'videos', String(id)), { recursive: true, force: true });
  res.json({ ok: true });
});

// ---- live doubt sessions
r.get('/live', (req, res) => res.json({ sessions: db.prepare('SELECT * FROM live_sessions ORDER BY starts_at DESC LIMIT 200').all() }));
r.post('/live', (req, res) => {
  const b = req.body || {};
  if (!b.title || !b.starts_at || !/^https:\/\//.test(b.link || '')) return res.status(400).json({ error: 'Title, start time and an https:// meeting link are required.' });
  const vals = [b.title, Number(b.starts_at), Number(b.duration_min || 60), b.platform || 'Google Meet', b.link, b.product_id ? Number(b.product_id) : null, b.recording_video_id ? Number(b.recording_video_id) : null];
  if (b.id) db.prepare('UPDATE live_sessions SET title=?,starts_at=?,duration_min=?,platform=?,link=?,product_id=?,recording_video_id=? WHERE id=?').run(...vals, Number(b.id));
  else db.prepare('INSERT INTO live_sessions(title,starts_at,duration_min,platform,link,product_id,recording_video_id,created_at) VALUES (?,?,?,?,?,?,?,?)').run(...vals, now());
  res.json({ ok: true });
});
r.delete('/live/:id', (req, res) => { db.prepare('DELETE FROM live_sessions WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }); });

// ---- free quiz challenge (day-wise) and YouTube/demo links
// each day with its live-quiz state (upcoming | live | ended) and the materials added so far
r.get('/quiz-days', (req, res) => {
  const days = db.prepare(`SELECT q.*, t.title test_title, t.published test_published, t.free test_free, (SELECT COUNT(*) FROM questions x WHERE x.test_id=q.test_id) test_questions,
      v.title video_title, v.status video_status FROM quiz_days q LEFT JOIN tests t ON t.id=q.test_id LEFT JOIN videos v ON v.id=q.video_id ORDER BY q.day`).all();
  for (const d of days) { d.state = quiz.dayState(d.quiz_date); d.live_start = quiz.liveStart(d.quiz_date); d.live_end = quiz.liveEnd(d.quiz_date); }
  res.json({ days, quizTime: cfg.QUIZ_TIME, liveMinutes: quiz.LIVE_MIN() });
});
// add or edit a day. Fields that are not sent keep their value (the date/topic form does not wipe the materials).
r.post('/quiz-days', (req, res) => {
  const b = req.body || {};
  const day = Number(b.day);
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(b.quiz_date || '') || !String(b.topic || '').trim()) return res.status(400).json({ error: 'Day, date and topic are required.' });
  const old = db.prepare('SELECT * FROM quiz_days WHERE day=?').get(day) || {};
  const pick = (k, conv) => (b[k] === undefined ? (old[k] ?? null) : conv(b[k]));
  const num = v => (v ? Number(v) : null);
  const yt = v => { v = String(v || '').trim(); return v || null; };
  if (b.youtube_url && !/^https:\/\//.test(String(b.youtube_url).trim())) return res.status(400).json({ error: 'The YouTube link must start with https://' });
  db.prepare(`INSERT INTO quiz_days(day,quiz_date,topic,video_id,youtube_url,test_id) VALUES (?,?,?,?,?,?)
    ON CONFLICT(day) DO UPDATE SET quiz_date=excluded.quiz_date, topic=excluded.topic, video_id=excluded.video_id, youtube_url=excluded.youtube_url, test_id=excluded.test_id`)
    .run(day, b.quiz_date, String(b.topic).trim(), pick('video_id', num), pick('youtube_url', yt), pick('test_id', num));
  res.json({ ok: true });
});
// link an existing test / video, or set the YouTube link, for one day: { test_id } or { video_id } or { youtube_url }
r.post('/quiz-days/:day/link', (req, res) => {
  const day = Number(req.params.day), b = req.body || {};
  if (!db.prepare('SELECT 1 FROM quiz_days WHERE day=?').get(day)) return res.status(404).json({ error: 'Day not found.' });
  if (b.test_id !== undefined) {
    const t = b.test_id ? db.prepare('SELECT id FROM tests WHERE id=?').get(Number(b.test_id)) : null;
    if (b.test_id && !t) return res.status(400).json({ error: 'Test not found.' });
    if (t) db.prepare("UPDATE tests SET free=1, published=1 WHERE id=?").run(t.id);   // the quiz materials are free for everyone
    db.prepare('UPDATE quiz_days SET test_id=? WHERE day=?').run(t ? t.id : null, day);
  }
  if (b.video_id !== undefined) {
    const v = b.video_id ? db.prepare('SELECT id FROM videos WHERE id=?').get(Number(b.video_id)) : null;
    if (b.video_id && !v) return res.status(400).json({ error: 'Video not found.' });
    if (v) db.prepare('UPDATE videos SET free=1 WHERE id=?').run(v.id);
    db.prepare('UPDATE quiz_days SET video_id=? WHERE day=?').run(v ? v.id : null, day);
  }
  if (b.youtube_url !== undefined) {
    const u = String(b.youtube_url || '').trim();
    if (u && !/^https:\/\//.test(u)) return res.status(400).json({ error: 'The YouTube link must start with https://' });
    db.prepare('UPDATE quiz_days SET youtube_url=? WHERE day=?').run(u || null, day);
  }
  res.json({ ok: true });
});
// the day's PDF (free, downloadable from the quiz page after the live quiz ends)
r.post('/quiz-days/:day/pdf', upload.single('pdf'), (req, res) => {
  const day = Number(req.params.day);
  const old = db.prepare('SELECT pdf_file FROM quiz_days WHERE day=?').get(day);
  const f = req.file;
  if (!old) { if (f) fs.rmSync(f.path, { force: true }); return res.status(404).json({ error: 'Day not found.' }); }
  if (!f) return res.status(400).json({ error: 'Choose a PDF file.' });
  if (fileHeader(f.path, 5) !== '%PDF-') { fs.rmSync(f.path, { force: true }); return res.status(400).json({ error: 'This file is not a PDF.' }); }
  const n = 'quiz-day' + day + '-' + crypto.randomBytes(6).toString('hex') + '.pdf';
  fs.copyFileSync(f.path, path.join(cfg.DATA_DIR, 'public', n)); fs.rmSync(f.path, { force: true });
  if (old.pdf_file) fs.rmSync(path.join(cfg.DATA_DIR, 'public', old.pdf_file), { force: true });
  const name = String(f.originalname || `Day ${day}.pdf`).replace(/[^\w .()–-]+/g, '_').slice(0, 120);
  db.prepare('UPDATE quiz_days SET pdf_file=?, pdf_name=? WHERE day=?').run(n, name, day);
  res.json({ ok: true, name });
});
// take a material off the day (the test / video itself is not deleted; the PDF file is)
r.post('/quiz-days/:day/clear', (req, res) => {
  const day = Number(req.params.day), what = (req.body || {}).what;
  const d = db.prepare('SELECT * FROM quiz_days WHERE day=?').get(day);
  if (!d) return res.status(404).json({ error: 'Day not found.' });
  if (what === 'pdf') { if (d.pdf_file) fs.rmSync(path.join(cfg.DATA_DIR, 'public', d.pdf_file), { force: true }); db.prepare('UPDATE quiz_days SET pdf_file=NULL, pdf_name=NULL WHERE day=?').run(day); }
  else if (what === 'test') db.prepare('UPDATE quiz_days SET test_id=NULL WHERE day=?').run(day);
  else if (what === 'video') db.prepare('UPDATE quiz_days SET video_id=NULL WHERE day=?').run(day);
  else if (what === 'youtube') db.prepare('UPDATE quiz_days SET youtube_url=NULL WHERE day=?').run(day);
  else return res.status(400).json({ error: 'Nothing to remove.' });
  res.json({ ok: true });
});
r.delete('/quiz-days/:day', (req, res) => {
  const d = db.prepare('SELECT pdf_file FROM quiz_days WHERE day=?').get(Number(req.params.day));
  if (d && d.pdf_file) fs.rmSync(path.join(cfg.DATA_DIR, 'public', d.pdf_file), { force: true });
  db.prepare('DELETE FROM quiz_days WHERE day=?').run(Number(req.params.day)); res.json({ ok: true });
});
r.get('/links', (req, res) => res.json({ links: db.prepare('SELECT * FROM links ORDER BY category, ord, id').all() }));
r.post('/links', (req, res) => {
  const b = req.body || {};
  if (!['demo', 'series'].includes(b.category) || !b.title || !/^https:\/\//.test(b.url || '')) return res.status(400).json({ error: 'Type, title and an https:// link are required.' });
  if (b.id) db.prepare('UPDATE links SET category=?,title=?,url=?,note=?,ord=? WHERE id=?').run(b.category, b.title, b.url, b.note || null, Number(b.ord || 0), Number(b.id));
  else db.prepare('INSERT INTO links(category,title,url,note,ord) VALUES (?,?,?,?,?)').run(b.category, b.title, b.url, b.note || null, Number(b.ord || 0));
  res.json({ ok: true });
});
r.delete('/links/:id', (req, res) => { db.prepare('DELETE FROM links WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }); });

module.exports = r;
