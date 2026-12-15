// Pre-launch checks on a FRESH install (temporary data folders; your data/ is never touched).
//   node tests/launch.test.js
// 1. Access isolation: for EVERY product, a student who owns only that product can open exactly what is inside it
//    (its own books/tests/classes, its included courses, its series/unit rules) and nothing from other products.
// 2. Live site (LIVE_SITE=true): demo OTP, demo payments and the practice admin cannot be used.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  → ' + extra : '')); } };

function freshData(extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-launch-'));
  const env = { ...process.env, DATA_DIR: dir, NODE_ENV: 'test', RAZORPAY_KEY_ID: '', SMS_PROVIDER: '', ...extraEnv };
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'first_run.js')], { env, stdio: 'ignore' });
  return { dir, env };
}

// ------------------------------------------------------------------ 1. access isolation (in this process)
async function accessIsolation() {
  console.log('\n1. Access isolation: each product opens only its own contents');
  const { dir } = freshData();
  process.env.DATA_DIR = dir;
  const { db, now } = require('../lib/db');
  const store = require('../lib/store');
  store.seedStore();                                            // the full starting catalogue, as on the real site
  await require('../lib/starter-books').loadStarterBooks();     // the 3 PYQ Explanation books, linked to their products
  const { canReadBook, canTakeTest, canWatch } = require('../lib/auth');

  // two separate courses, each with its own book, mock test and class; plus a Unit 3 class and a Unit 3 chapter mock
  const mk = title => Number(db.prepare("INSERT INTO products(title,slug,kind,description,tagline,price_paise,active,buyable,ord,created_at) VALUES (?,?,'materials','','',100,1,1,99,?)").run(title, title.toLowerCase().replace(/\W+/g, '-'), now()).lastInsertRowid);
  const book = t => Number(db.prepare('INSERT INTO books(title,file,pages,created_at) VALUES (?,?,?,?)').run(t, 'none.pdf', 10, now()).lastInsertRowid);
  const test = (t, extra = {}) => { const id = Number(db.prepare('INSERT INTO tests(title,kind,duration_min,free,published,created_at) VALUES (?,?,?,0,1,?)').run(t, 'mock', 60, now()).lastInsertRowid);
    if (extra.series) db.prepare('UPDATE tests SET series=?, unit_no=? WHERE id=?').run(extra.series, extra.unit ?? null, id); return id; };
  const video = (t, chapter = null) => Number(db.prepare("INSERT INTO videos(title,chapter_id,source,status,free,ord,created_at) VALUES (?,?,'hls','ready',0,0,?)").run(t, chapter, now()).lastInsertRowid);
  const X = mk('Course X'), Y = mk('Course Y');
  for (const [P, n] of [[X, 'X'], [Y, 'Y']]) { store.addItem(P, 'book', book('Book ' + n)); store.addItem(P, 'test', test('Mock ' + n)); store.addItem(P, 'video', video('Class ' + n)); }
  const ch3 = db.prepare("SELECT id FROM chapters WHERE unit LIKE '%3%' ORDER BY id LIMIT 1").get();
  if (ch3) video('Unit 3 class', ch3.id);
  test('Unit 3 chapter mock', { series: 'chapter', unit: 3 });
  test('Full mock 1', { series: 'full' });
  // a course that includes Course X (club courses)
  const Z = mk('Course Z (includes X)'); db.prepare('INSERT INTO product_items(product_id,item_type,item_id,ord) VALUES (?,?,?,1)').run(Z, 'book', book('Book Z'));
  db.prepare('INSERT INTO product_includes(parent_id,child_id) VALUES (?,?)').run(Z, X);

  const books = db.prepare('SELECT id,title FROM books').all();
  const tests = db.prepare('SELECT * FROM tests WHERE free=0').all();
  const vids = db.prepare('SELECT * FROM videos WHERE free=0').all();
  const unitOf = v => { if (!v.chapter_id) return -1; const c = db.prepare('SELECT unit FROM chapters WHERE id=?').get(v.chapter_id); const m = c && String(c.unit).match(/(\d+)/); return m ? Number(m[1]) : -1; };

  // what a product should open, worked out from its contents (not from the access code)
  const expected = pid => {
    const S = [pid, ...store.descendants(pid)];
    const it = db.prepare(`SELECT item_type,item_id FROM product_items WHERE product_id IN (${S.map(() => '?').join(',')})`).all(...S);
    const has = (t, id) => it.some(x => x.item_type === t && (id === undefined || x.item_id === id));
    const SER = { full: 1, chapter: 2, topic: 3, pyq: 4 };
    return {
      book: b => has('all_books') || has('book', b.id),
      test: t => has('all_tests') || has('test', t.id) || (SER[t.series] && has('test_series', SER[t.series])) || (['chapter', 'topic'].includes(t.series) && t.unit_no != null && has('unit_tests', t.unit_no)),
      video: v => has('all_videos') || has('video', v.id) || has('unit_videos', unitOf(v)),
    };
  };

  const products = db.prepare('SELECT id, slug, title FROM products').all();
  let uid = 0, wrong = [];
  for (const p of products) {
    uid++;
    const u = { id: Number(db.prepare("INSERT INTO users(name,email,phone,pass_hash,created_at) VALUES (?,?,?,'x',?)").run('S' + uid, `s${uid}@t.local`, String(7000000000 + uid), now()).lastInsertRowid), role: 'student' };
    store.grantProduct(u.id, p.id, 'test');
    const e = expected(p.id);
    for (const b of books) if (canReadBook(u, b.id) !== !!e.book(b)) wrong.push(`${p.slug}: book "${b.title}" ${canReadBook(u, b.id) ? 'OPENS but is not inside' : 'is inside but does NOT open'}`);
    for (const t of tests) if (canTakeTest(u, t) !== !!e.test(t)) wrong.push(`${p.slug}: test "${t.title}" ${canTakeTest(u, t) ? 'OPENS but is not inside' : 'is inside but does NOT open'}`);
    for (const v of vids) if (canWatch(u, v) !== !!e.video(v)) wrong.push(`${p.slug}: class "${v.title}" ${canWatch(u, v) ? 'OPENS but is not inside' : 'is inside but does NOT open'}`);
  }
  check(`all ${products.length} products open exactly their own contents (${books.length} books, ${tests.length} paid tests, ${vids.length} paid classes checked each)`, !wrong.length, wrong.slice(0, 8).join('\n        '));

  // the two plain courses, spelled out
  const one = pid => { uid++; const u = { id: Number(db.prepare("INSERT INTO users(name,email,phone,pass_hash,created_at) VALUES (?,?,?,'x',?)").run('S' + uid, `s${uid}@t.local`, String(7000000000 + uid), now()).lastInsertRowid), role: 'student' }; store.grantProduct(u.id, pid, 'test'); return u; };
  const bx = books.find(b => b.title === 'Book X').id, by = books.find(b => b.title === 'Book Y').id, bz = books.find(b => b.title === 'Book Z').id;
  const ux = one(X), uz = one(Z);
  check('Course X buyer reads Book X but not Book Y', canReadBook(ux, bx) && !canReadBook(ux, by));
  check('Course X buyer cannot take Mock Y or watch Class Y', !canTakeTest(ux, tests.find(t => t.title === 'Mock Y')) && !canWatch(ux, vids.find(v => v.title === 'Class Y')));
  check('Course X buyer gets no Unit 3 class, no full mock, no Unit 3 chapter mock', !vids.filter(v => v.title === 'Unit 3 class').some(v => canWatch(ux, v)) && !canTakeTest(ux, tests.find(t => t.title === 'Full mock 1')) && !canTakeTest(ux, tests.find(t => t.title === 'Unit 3 chapter mock')));
  check('Course Z (includes X) opens Book Z and Book X, not Book Y', canReadBook(uz, bz) && canReadBook(uz, bx) && !canReadBook(uz, by));
  db.prepare('UPDATE entitlements SET revoked=1 WHERE user_id=?').run(ux.id);
  check('after a refund / Remove access, Course X is closed again', !canReadBook(ux, bx));
  db.prepare('UPDATE entitlements SET revoked=0, expires_at=? WHERE user_id=?').run(now() - 1000, ux.id);
  check('after validity ends, Course X is closed', !canReadBook(ux, bx));
}

// ------------------------------------------------------------------ 2. live site lock (real server)
async function liveSite() {
  console.log('\n2. Live website (LIVE_SITE=true): no demo shortcuts');
  const PORT = 3918, BASE = `http://localhost:${PORT}`;
  const { env } = freshData();
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...env, PORT: String(PORT), LIVE_SITE: 'true' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 100 && !log.includes('is running'); i++) await new Promise(r => setTimeout(r, 200));
  await new Promise(r => setTimeout(r, 300));
  const jar = {};
  const call = async (method, url, body) => {
    const res = await fetch(BASE + url, { method, headers: { 'content-type': 'application/json', cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') }, body: body ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    let d = {}; try { d = await res.json(); } catch (_) {} return { status: res.status, ...d };
  };
  try {
    check('start-up prints live-site warnings (Razorpay and practice admin)', /LIVE SITE CHECKS/.test(log) && /Razorpay/i.test(log) && /practice admin/i.test(log), log.slice(-600));
    const home = await (await fetch(BASE + '/')).text();
    check('no "Demo mode" strip on the live site', !/demostrip/.test(home));
    check('practice admin cannot log in', (await call('POST', '/api/account/login', { ident: 'admin@foodcatalysts.local', password: 'Admin@12345' })).status === 403);
    check('OTP demo is off', (await call('GET', '/api/account/otp/info')).demo === false);
    const sent = await call('POST', '/api/account/otp/send', { phone: '9876500033' });
    check('mobile OTP is retired', sent.status === 410 && (await call('POST', '/api/account/otp/verify', { phone: '9876500033', code: '123456' })).status === 410);
    check('direct registration requires email verification', (await call('POST', '/api/account/register', { name: 'X', email: 'x@example.com', password: 'a-long-password' })).status === 410);
    const emailSent = await call('POST', '/api/account/email-otp/send', { email: 'live@example.com' });
    const reg = await call('POST', '/api/account/email-otp/verify', { email: 'live@example.com', code: '123456', mode: 'signup', name: 'Live Student', password: 'a-long-password' });
    check('a student can sign up with a verified email', emailSent.status === 200 && reg.user, JSON.stringify(reg));
    const co = await call('POST', '/api/shop/checkout', { agree: true, items: ['ch1-v1'], bill: { name: 'Live Student', email: 'live@example.com', state: 'Tamil Nadu' } });
    check('checkout without Razorpay keys is refused (no free demo payment)', co.status === 503, JSON.stringify(co));
    check('the demo payment endpoint is refused', (await call('POST', '/api/shop/demo/FC-1', {})).status === 403);
    await call('POST', '/api/account/logout', {});
  } catch (e) { fail++; console.log('ERROR', e); console.log(log.slice(-1500)); }
  finally { srv.kill(); }

  // Razorpay TEST keys on the live site: students are refused before any payment starts
  const PORT2 = 3919;
  const srv2 = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...env, PORT: String(PORT2), LIVE_SITE: 'true', RAZORPAY_KEY_ID: 'rzp_test_dummy', RAZORPAY_KEY_SECRET: 'x' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log2 = ''; srv2.stdout.on('data', d => { log2 += d; });
  for (let i = 0; i < 100 && !log2.includes('is running'); i++) await new Promise(r => setTimeout(r, 200));
  try {
    const j2 = {};
    const c2 = async (url, body) => { const res = await fetch(`http://localhost:${PORT2}` + url, { method: 'POST', headers: { 'content-type': 'application/json', cookie: Object.entries(j2).map(([k, v]) => `${k}=${v}`).join('; ') }, body: JSON.stringify(body) });
      for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); j2[kv.slice(0, i)] = kv.slice(i + 1); } let d = {}; try { d = await res.json(); } catch (_) {} return { status: res.status, ...d }; };
    await c2('/api/account/login', { ident: 'live@example.com', password: 'a-long-password' });
    const co2 = await c2('/api/shop/checkout', { agree: true, items: ['ch1-v1'], bill: { name: 'Live Student', email: 'live@example.com', state: 'Tamil Nadu' } });
    check('Razorpay TEST keys on the live site: students cannot pay with test cards', co2.status === 503, JSON.stringify(co2));
  } catch (e) { fail++; console.log('ERROR', e); }
  finally { srv2.kill(); }
}

(async () => {
  try { await accessIsolation(); } catch (e) { fail++; console.log('ERROR', e); }
  await liveSite();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 200);
})();
