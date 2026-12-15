const express = require('express');
const bcrypt = require('bcryptjs');
const { db, now, logEvent } = require('../lib/db');
const crypto = require('crypto');
const { login, startSession, requireUser, clientIp, deviceId, COOKIE } = require('../lib/auth');
const { getSetting } = require('../lib/db');
const cfg = require('../lib/config');

const r = express.Router();

// Only failed sign-in and sign-up attempts count toward this per-IP limit.
const WINDOW = 15 * 60000, MAX_FAILS = 30;
const fails = new Map();
const emailSends = new Map(), ipSends = new Map();
const nowFailures = ip => { const arr = (fails.get(ip) || []).filter(x => now() - x < WINDOW); fails.set(ip, arr); return arr; };
setInterval(() => { for (const [ip, arr] of fails) if (!arr.some(x => now() - x < WINDOW)) fails.delete(ip); }, 600000).unref();
function slowDown(req, res, next) {
  const ip = clientIp(req);
  if (nowFailures(ip).length >= MAX_FAILS) return res.status(429).json({ error: 'Too many wrong attempts from this network. Try again in 15 minutes.' });
  res.on('finish', () => { if (res.statusCode >= 400 && res.statusCode !== 429) nowFailures(ip).push(now()); });
  next();
}

r.post('/register', (req, res) => res.status(410).json({ error: 'Sign up with the code sent to your email.' }));

r.post('/login', slowDown, async (req, res) => {
  const { ident, password } = req.body || {};
  if (!ident || !password) return res.status(400).json({ error: 'Enter your email and password.' });
  const id = String(ident).trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(id)) return res.status(400).json({ error: 'Enter your email address.' });
  // the practice admin from first_run (its password is in the README) never works on the public website
  if (cfg.LIVE_SITE && id.toLowerCase() === 'admin@foodcatalysts.local')
    return res.status(403).json({ error: 'The practice admin account is switched off on the live website. Use your own admin account (scripts/create_admin.js).' });
  const out = await login(req, res, id, String(password));
  if (out.error) return res.status(401).json(out);
  res.json(out);
});

// Retired mobile OTP endpoints return a clear response for old app versions.
r.get('/otp/info', (req, res) => res.json({ demo: false, enabled: false }));
r.post('/otp/send', (req, res) => res.status(410).json({ error: 'Mobile OTP login is no longer available. Use email and password.' }));
r.post('/otp/verify', (req, res) => res.status(410).json({ error: 'Mobile OTP login is no longer available. Use email and password.' }));

// Passwordless student login and verified email sign-up.
const otpSecret = crypto.randomBytes(32);
const emailOf = value => String(value || '').trim().toLowerCase().slice(0, 160);
const otpHash = (email, code) => crypto.createHmac('sha256', otpSecret).update(email + ':' + code).digest('hex');
const sentRecently = (map, key, ms) => { const a = (map.get(key) || []).filter(t => now() - t < ms); map.set(key, a); return a; };
r.post('/email-otp/send', slowDown, async (req, res) => {
  const email = emailOf((req.body || {}).email);
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  const ip = clientIp(req);
  if (sentRecently(ipSends, ip, WINDOW).length >= 30 || sentRecently(emailSends, email, 3600000).length >= 6)
    return res.status(429).json({ error: 'Too many codes requested. Try again later.' });
  const prev = db.prepare('SELECT sent_at FROM email_otp_codes WHERE email=?').get(email);
  if (prev && now() - prev.sent_at < 60000) return res.status(429).json({ error: 'Wait one minute before requesting another code.' });
  if (!((cfg.GMAIL_ADDRESS && cfg.GMAIL_APP_PASSWORD) || (cfg.RESEND_API_KEY && cfg.EMAIL_FROM)) && process.env.NODE_ENV !== 'test')
    return res.status(503).json({ error: 'Email delivery is not configured yet. Please contact Food Catalysts.' });
  const code = process.env.NODE_ENV === 'test' ? '123456' : String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  if (process.env.NODE_ENV !== 'test') {
    try {
      const subject = 'Food Catalysts | Your email verification code';
      const logoUrl = /^https:\/\//.test(cfg.BASE_URL) ? cfg.BASE_URL.replace(/\/$/, '') + '/fc_logo.png' : '';
      const emailContent = require('../lib/otp-email').otpEmail(code, cfg.GMAIL_ADDRESS ? undefined : logoUrl);
      if (cfg.GMAIL_ADDRESS && cfg.GMAIL_APP_PASSWORD) {
        await require('../lib/gmail').sendGmail({ from: cfg.GMAIL_ADDRESS, password: cfg.GMAIL_APP_PASSWORD, to: email, subject, ...emailContent });
      } else {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST', headers: { Authorization: `Bearer ${cfg.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: cfg.EMAIL_FROM, to: [email], subject, text: emailContent.text, html: emailContent.html }),
          signal: AbortSignal.timeout(10000)
        });
        if (!response.ok) throw new Error('Email provider rejected the request.');
      }
    } catch (e) { return res.status(502).json({ error: 'Could not send email. Please try again shortly.' }); }
  }
  db.prepare(`INSERT INTO email_otp_codes(email,code_hash,expires_at,tries,sent_at) VALUES (?,?,?,0,?)
    ON CONFLICT(email) DO UPDATE SET code_hash=excluded.code_hash,expires_at=excluded.expires_at,tries=0,sent_at=excluded.sent_at`)
    .run(email, otpHash(email, code), now() + 600000, now());
  sentRecently(ipSends, ip, WINDOW).push(now()); sentRecently(emailSends, email, 3600000).push(now());
  res.json({ sent: true });
});
r.post('/email-otp/verify', slowDown, async (req, res) => {
  const email = emailOf((req.body || {}).email), code = String((req.body || {}).code || '').trim();
  const mode = String((req.body || {}).mode || 'login');
  if (!['login', 'signup'].includes(mode)) return res.status(400).json({ error: 'Choose log in or sign up.' });
  if (!/^\S+@\S+\.\S+$/.test(email) || !/^\d{6}$/.test(code)) return res.status(400).json({ error: 'Enter the 6-digit code.' });
  const row = db.prepare('SELECT * FROM email_otp_codes WHERE email=?').get(email);
  if (!row || row.expires_at < now()) return res.status(400).json({ error: 'The code expired. Request a new one.' });
  if (row.tries >= 5) return res.status(429).json({ error: 'Too many wrong codes. Request a new one.' });
  const match = crypto.timingSafeEqual(Buffer.from(row.code_hash, 'hex'), Buffer.from(otpHash(email, code), 'hex'));
  if (!match) { db.prepare('UPDATE email_otp_codes SET tries=tries+1 WHERE email=?').run(email); return res.status(400).json({ error: 'Wrong code. Please try again.' }); }
  let user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (user && user.role === 'admin') return res.status(403).json({ error: 'Admin accounts use email and password.' });
  if (mode === 'login' && !user) return res.status(404).json({ error: 'No account uses this email. Create an account first.' });
  if (mode === 'signup' && user) return res.status(409).json({ error: 'This email already has an account. Please log in.' });
  if (mode === 'signup') {
    const name = String((req.body || {}).name || '').trim().slice(0, 80);
    const password = String((req.body || {}).password || '');
    if (!name || !password) return res.json({ needProfile: true });
    if (password.length < 8 || password.length > 128) return res.status(400).json({ error: 'Use a password between 8 and 128 characters.' });
    const phone = 'email-' + crypto.randomBytes(12).toString('hex');
    const hash = await bcrypt.hash(password, 11);
    const id = Number(db.prepare('INSERT INTO users(name,email,phone,pass_hash,created_at) VALUES (?,?,?,?,?)').run(name, email, phone, hash, now()).lastInsertRowid);
    user = db.prepare('SELECT * FROM users WHERE id=?').get(id);
    logEvent(id, 'signup_email', email, clientIp(req));
  }
  const out = startSession(req, res, user);
  if (out.error) return res.status(403).json(out);
  db.prepare('DELETE FROM email_otp_codes WHERE email=?').run(email);
  res.json(out);
});

// profile: name, e-mail, exam target, state, and an optional password
r.post('/profile', requireUser, async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim().slice(0, 80), email = String(b.email || '').trim().toLowerCase().slice(0, 120);
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter your name and a valid e-mail.' });
  if (db.prepare('SELECT 1 FROM users WHERE email=? AND id<>?').get(email, req.user.id)) return res.status(409).json({ error: 'This e-mail is used by another account.' });
  db.prepare('UPDATE users SET name=?, email=?, exam_target=?, state=? WHERE id=?').run(name, email, String(b.target || '').slice(0, 40) || null, String(b.state || '').slice(0, 60) || null, req.user.id);
  if (b.password) {
    if (String(b.password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    db.prepare('UPDATE users SET pass_hash=? WHERE id=?').run(await bcrypt.hash(String(b.password), 11), req.user.id);
  }
  res.json({ ok: true });
});

r.post('/logout', (req, res) => {
  if (req.sessionToken) db.prepare('DELETE FROM sessions WHERE token=?').run(req.sessionToken);
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});

r.get('/me', (req, res) => {
  deviceId(req, res);
  const social = { youtube: cfg.YOUTUBE_URL, telegram: cfg.TELEGRAM_URL, discussion: cfg.TELEGRAM_DISCUSSION_URL, quizTime: cfg.QUIZ_TIME };
  if (!req.user) return res.json({ user: null, site: cfg.SITE_NAME, social, ...(req.loggedOutReason ? { loggedOutReason: req.loggedOutReason } : {}) });
  const products = db.prepare(`SELECT p.id, p.title, e.expires_at FROM entitlements e JOIN products p ON p.id=e.product_id
    WHERE e.user_id=? AND e.revoked=0 AND (e.expires_at IS NULL OR e.expires_at > ?)`).all(req.user.id, now());
  const devices = db.prepare(`SELECT d.device_id,d.label,d.first_seen,d.last_seen,d.last_ip,
    EXISTS(SELECT 1 FROM sessions s WHERE s.user_id=d.user_id AND s.device_id=d.device_id AND s.ended IS NULL AND s.last_seen>?) active
    FROM devices d WHERE d.user_id=? ORDER BY COALESCE(d.last_seen,d.first_seen) DESC`).all(now() - cfg.SESSION_DAYS * 86400000, req.user.id)
    .map(d => ({ label: d.label, first_seen: d.first_seen, last_seen: d.last_seen, last_ip: d.last_ip, current: d.device_id === req.cookies.fcdev, active: !!d.active }));
  const extra = db.prepare('SELECT exam_target, state, created_at FROM users WHERE id=?').get(req.user.id);
  res.json({ user: { ...req.user, ...extra }, products, devices, site: cfg.SITE_NAME, social });
});

// Catalogue: products for sale, with what each contains
r.get('/catalog', (req, res) => {
  const products = db.prepare('SELECT id,title,description,price_paise,validity_days,partner FROM products WHERE active=1 ORDER BY id').all();
  const slug = s => String(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
  for (const p of products) {
    p.url = `/courses/${p.id}-${slug(p.title)}`;
    p.items = db.prepare(`SELECT pi.item_type, pi.item_id,
      CASE pi.item_type WHEN 'book' THEN (SELECT title FROM books WHERE id=pi.item_id)
                        WHEN 'test' THEN (SELECT title FROM tests WHERE id=pi.item_id)
                        WHEN 'video' THEN (SELECT title FROM videos WHERE id=pi.item_id)
                        WHEN 'all_videos' THEN 'All recorded video classes (including future uploads)'
                        WHEN 'all_books' THEN 'All books and chapter notes (including future uploads)'
                        ELSE 'All mock tests and PYQ tests' END AS title
      FROM product_items pi WHERE pi.product_id=?`).all(p.id);
  }
  res.json({ products, payments: !!cfg.RAZORPAY_KEY_ID });
});

// The student's library: books they can open
r.get('/library', requireUser, (req, res) => {
  const { canReadBook } = require('../lib/auth');
  const store = require('../lib/store');
  const isAdmin = req.user.role === 'admin';
  const books = db.prepare('SELECT id,title,pages,library_group FROM books ORDER BY id').all().filter(b => canReadBook(req.user, b.id));
  const readable = new Set(books.map(b => b.id));
  const ownedIds = isAdmin ? new Set() : store.ownedIds(req.user.id);
  const owned = [...ownedIds].map(store.byId).filter(p => p && ['book', 'pyq'].includes(p.kind));
  // chapter-wise notes: every syllabus chapter with its volumes and their PDFs (one dropdown per chapter)
  const chapters = db.prepare('SELECT id,unit,title,expected FROM chapters ORDER BY ord, id').all().map(c => {
    const vols = store.unitBooks(store.unitNo(c.unit))
      // a volume shows when it is on sale, or the student owns / can read it (admins see all)
      .filter(v => isAdmin || v.product.active || ownedIds.has(v.product.id) || v.books.some(b => readable.has(b.id)))
      .map(v => ({ title: v.product.title, url: store.productUrl(v.product), owned: isAdmin || ownedIds.has(v.product.id),
        books: v.books.map(b => ({ ...b, canRead: readable.has(b.id) })) }));
    return { id: c.id, unit: c.unit, title: c.title, expected: c.expected, vols };
  });
  // PYQ notes: PYQ Book (+ Corrigendum PDF in the same product), Explanation Vol 1, 2, 3 (one dropdown)
  const pyqAll = store.pyqBooks();
  const pyq = pyqAll
    .filter(v => isAdmin || v.books.length || v.product.active || ownedIds.has(v.product.id))
    .map(v => ({ title: v.product.title, url: store.sellUrl(v.product), owned: isAdmin || ownedIds.has(v.product.id),
      books: v.books.map(b => ({ ...b, canRead: readable.has(b.id) })) }));
  const inChapters = new Set([...chapters.flatMap(c => c.vols.flatMap(v => v.books.map(b => b.id))), ...pyq.flatMap(v => v.books.map(b => b.id))]);
  const testBatch = books.filter(b => b.library_group === 'test_batch');
  for (const b of testBatch) inChapters.add(b.id);
  // books the student has paid for whose PDF is not uploaded yet (chapter and PYQ volumes are shown in their dropdown)
  const chapterVols = new Set([...chapters.flatMap(c => store.unitBooks(store.unitNo(c.unit)).map(v => v.product.id)), ...pyqAll.map(v => v.product.id)]);
  for (const p of owned) if (p.kind === 'pyq') chapterVols.add(p.id);
  const pending = owned.filter(p => !chapterVols.has(p.id) && !db.prepare("SELECT 1 FROM product_items WHERE product_id=? AND item_type='book'").get(p.id))
    .sort((a, b) => a.ord - b.ord).map(p => ({ title: p.title, url: store.productUrl(p) }));
  res.json({ books: books.map(b => ({ ...b, inChapter: inChapters.has(b.id) })), pending, chapters, pyq, testBatch, isAdmin, owns: owned.length, appOnly: cfg.BOOK_APP_ONLY });
});

// client-side security signals (print attempt, devtools, screenshot key, etc.)
r.post('/signal', requireUser, (req, res) => {
  const kind = String((req.body || {}).kind || '').slice(0, 40);
  const allowed = ['print_attempt', 'devtools', 'screenshot_key', 'copy_attempt', 'save_attempt', 'window_blur'];
  if (allowed.includes(kind)) logEvent(req.user.id, kind, (req.body.detail || '').toString().slice(0, 200), clientIp(req));
  res.json({ ok: true });
});

module.exports = r;
