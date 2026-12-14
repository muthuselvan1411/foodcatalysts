const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const cfg = require('./config');
const { db, now, logEvent } = require('./db');

const COOKIE = 'fcsid';
const DEVICE_COOKIE = 'fcdev';
const ELSEWHERE = 'You were logged out because your account was opened on another device. Only one device can be logged in at a time.';

function cookieOpts(maxAgeMs) {
  return { httpOnly: true, sameSite: 'strict', secure: cfg.COOKIE_SECURE, maxAge: maxAgeMs, path: '/' };
}

// Every browser/app gets a long-lived random device id.
function deviceId(req, res) {
  let id = req.cookies[DEVICE_COOKIE];
  if (!id || !/^[a-f0-9]{32}$/.test(id)) {
    id = crypto.randomBytes(16).toString('hex');
    res.cookie(DEVICE_COOKIE, id, cookieOpts(1000 * 60 * 60 * 24 * 3650));
  }
  return id;
}

function clientIp(req) {
  return (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
}

function deviceLabel(ua = '') {
  if (ua.includes(cfg.APP_UA_TOKEN)) return 'Android app';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${os} · ${br}`;
}

// Login: checks password, enforces the device limit, ends other sessions.
async function login(req, res, ident, password) {
  const u = db.prepare('SELECT * FROM users WHERE email = ? OR phone = ?').get(ident.toLowerCase(), ident);
  if (!u || !(await bcrypt.compare(password, u.pass_hash))) return { error: 'Wrong email or password.' };
  return startSession(req, res, u);
}

// Starts a session after a password or OTP check: enforces the device limit, ends other sessions.
function startSession(req, res, u) {
  if (u.blocked) return { error: 'This account is blocked. Please contact support.' };

  const dev = deviceId(req, res);
  const ua = (req.headers['user-agent'] || '').slice(0, 300);
  const ip = clientIp(req);
  const known = db.prepare('SELECT 1 FROM devices WHERE user_id=? AND device_id=?').get(u.id, dev);
  if (!known && u.role !== 'admin') {
    const count = db.prepare('SELECT COUNT(*) c FROM devices WHERE user_id=?').get(u.id).c;
    if (count >= cfg.MAX_DEVICES) {
      logEvent(u.id, 'device_limit', deviceLabel(req.headers['user-agent']), clientIp(req));
      return { error: `This account is already used on ${cfg.MAX_DEVICES} devices. Ask support to reset your devices.` };
    }
    db.prepare('INSERT INTO devices(user_id,device_id,label,first_seen,last_seen,last_ip,user_agent) VALUES (?,?,?,?,?,?,?)')
      .run(u.id, dev, deviceLabel(ua), now(), now(), ip, ua);
  }
  if (known) db.prepare('UPDATE devices SET label=?,last_seen=?,last_ip=?,user_agent=? WHERE user_id=? AND device_id=?')
    .run(deviceLabel(ua), now(), ip, ua, u.id, dev);
  if (cfg.SINGLE_SESSION && u.role !== 'admin') {
    // older sessions stop working at once; they are marked (not deleted) so that device can say why it was logged out
    const others = db.prepare("UPDATE sessions SET ended='elsewhere' WHERE user_id=? AND ended IS NULL").run(u.id).changes;
    db.prepare('DELETE FROM sessions WHERE user_id=? AND ended IS NOT NULL AND last_seen < ?').run(u.id, now() - 7 * 86400000);
    if (others) logEvent(u.id, 'session_replaced', `${others} older session(s) logged out`, clientIp(req));
  }
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token,user_id,device_id,ua,ip,created_at,last_seen) VALUES (?,?,?,?,?,?,?)')
    .run(token, u.id, dev, ua, ip, now(), now());
  res.cookie(COOKIE, token, cookieOpts(cfg.SESSION_DAYS * 86400000));
  logEvent(u.id, 'login', deviceLabel(req.headers['user-agent']), clientIp(req));
  return { user: publicUser(u) };
}

function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role };
}

// Middleware: attaches req.user if the session is valid.
function loadUser(req, res, next) {
  const tok = req.cookies[COOKIE];
  if (tok) {
    const s = db.prepare('SELECT s.*, u.name, u.email, u.phone, u.role, u.blocked FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?').get(tok);
    if (s && s.ended) req.loggedOutReason = s.ended;
    else if (s && !s.blocked && s.last_seen > now() - cfg.SESSION_DAYS * 86400000 && s.device_id === req.cookies[DEVICE_COOKIE]) {
      req.user = { id: s.user_id, name: s.name, email: s.email, phone: s.phone, role: s.role };
      req.sessionToken = tok;
      if (now() - s.last_seen > 60000) {
        db.prepare('UPDATE sessions SET last_seen=? WHERE token=?').run(now(), tok);
        db.prepare('UPDATE devices SET last_seen=?,last_ip=? WHERE user_id=? AND device_id=?').run(now(), clientIp(req), s.user_id, s.device_id);
      }
    }
  }
  next();
}

function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json(req.loggedOutReason === 'elsewhere'
    ? { error: ELSEWHERE, loggedOut: true, reason: 'elsewhere' } : { error: 'Please log in.', loggedOut: true });
  next();
}
function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only.' });
  next();
}

// ---- access rights -------------------------------------------------------
// products the user can use now, including everything inside bundles they bought
function activeProducts(userId) {
  return [...require('./store').ownedIds(userId)];
}
const inList = ids => ids.map(() => '?').join(',');
// a free demo: the item is marked "Free demo" in a course that is on sale. Opens for anyone logged in, but only
// where it is opened (reader, player, test start: pass { demo: true }); lists of the student's own things leave it out.
const isDemo = (type, id) => !!db.prepare("SELECT 1 FROM product_items pi JOIN products p ON p.id=pi.product_id WHERE pi.item_type=? AND pi.item_id=? AND pi.demo=1 AND p.active=1").get(type, id);
function canReadBook(user, bookId, opts = {}) {
  if (user.role === 'admin') return true;
  if (db.prepare("SELECT 1 FROM books WHERE id=? AND library_group='test_batch'").get(bookId)) return true;
  if (opts.demo && isDemo('book', bookId)) return true;
  const ids = activeProducts(user.id);
  if (!ids.length) return false;
  return !!db.prepare(`SELECT 1 FROM product_items WHERE ((item_type='book' AND item_id=?) OR item_type='all_books') AND product_id IN (${inList(ids)})`).get(bookId, ...ids);
}
function canTakeTest(user, test, opts = {}) {
  if (user.role === 'admin' || test.free) return true;
  if (opts.demo && isDemo('test', test.id)) return true;
  const ids = activeProducts(user.id);
  if (!ids.length) return false;
  const series = { full: 1, chapter: 2, topic: 3, pyq: 4 }[test.series] || -1;
  return !!db.prepare(`SELECT 1 FROM product_items WHERE ((item_type='test' AND item_id=?) OR item_type='all_tests' OR (item_type='test_series' AND item_id=?)
      OR (item_type='unit_tests' AND item_id=? AND ? IN ('chapter','topic'))) AND product_id IN (${inList(ids)})`).get(test.id, series, test.unit_no ?? -1, test.series || '', ...ids);
}
function unitOfVideo(video) {
  if (!video.chapter_id) return -1;
  const c = db.prepare('SELECT unit FROM chapters WHERE id=?').get(video.chapter_id);
  const m = c && String(c.unit).match(/(\d+)/);
  return m ? Number(m[1]) : -1;
}
function canWatch(user, video, opts = {}) {
  if (user.role === 'admin' || video.free) return true;
  if (opts.demo && isDemo('video', video.id)) return true;
  const ids = activeProducts(user.id);
  if (!ids.length) return false;
  return !!db.prepare(`SELECT 1 FROM product_items WHERE ((item_type='video' AND item_id=?) OR item_type='all_videos' OR (item_type='unit_videos' AND item_id=?)) AND product_id IN (${inList(ids)})`)
    .get(video.id, unitOfVideo(video), ...ids);
}
function hasAnyPaid(user) { return user.role === 'admin' || activeProducts(user.id).length > 0; }
function hasProduct(user, pid) { return user.role === 'admin' || activeProducts(user.id).includes(pid); }

module.exports = { isDemo, startSession, canWatch, hasAnyPaid, hasProduct, activeProducts, login, loadUser, requireUser, requireAdmin, canReadBook, canTakeTest, deviceId, clientIp, publicUser, COOKIE };
