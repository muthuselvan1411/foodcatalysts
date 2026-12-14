// Launch check, ₹0 guard and database backups, on a FRESH install.
//   node tests/launch-check.test.js        (temporary data folder, port 3923)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-lc-'));
const PORT = process.env.TEST_PORT || 3923;
const BASE = `http://localhost:${PORT}`;
const env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), NODE_ENV: 'test', RAZORPAY_KEY_ID: '', SMS_PROVIDER: '', LIVE_SITE: '' };

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  → ' + extra : '')); } };
const jar = {};
async function call(method, url, body) {
  const h = { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
  if (body) h['content-type'] = 'application/json';
  const r = await fetch(BASE + url, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
  let d = {}; try { d = await r.json(); } catch (_) {}
  return { status: r.status, ...d };
}

(async () => {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'first_run.js')], { env, stdio: 'ignore' });
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 100 && !log.includes('is running'); i++) await new Promise(r => setTimeout(r, 200));
  try {
    await call('POST', '/api/account/login', { ident: 'admin@foodcatalysts.local', password: 'Admin@12345' });

    // ₹0 guard: a new course starts at ₹0; putting it on sale needs a clear "yes, free"
    const C = (await call('POST', '/api/admin/store/courses', { title: 'Guard Course' })).id;
    const base = { title: 'Guard Course', kind: 'materials', price: '', active: true };
    const s1 = await call('POST', `/api/admin/store/courses/${C}`, base);
    check('on sale at ₹0 is refused without confirmation', s1.status === 409 && s1.needFreeOk, JSON.stringify(s1));
    check('price higher than MRP refused', (await call('POST', `/api/admin/store/courses/${C}`, { ...base, price: '999', mrp: '499' })).status === 400);
    check('on sale with a price is fine', (await call('POST', `/api/admin/store/courses/${C}`, { ...base, price: '499' })).ok);
    check('free on purpose (free_ok) is saved', (await call('POST', `/api/admin/store/courses/${C}`, { ...base, price: '0', free_ok: true })).ok);
    check('re-saving an accepted free course needs no second confirmation', (await call('POST', `/api/admin/store/courses/${C}`, { ...base, price: '0' })).ok);
    const p = (await call('GET', '/api/admin/products')).products.find(x => x.slug === 'catalyst-batch-1');
    check('old products editor refuses ₹0 + on sale', (await call('POST', '/api/admin/products', { id: p.id, title: p.title, price_rupees: '0', active: true })).status === 400);
    const prices = await call('POST', '/api/admin/store/prices', { rows: [{ id: p.id, price: '0', mrp: '', active: true, ord: 0 }] });
    check('price list editor refuses ₹0 + on sale', prices.status === 400, JSON.stringify(prices));

    // launch check
    const lc = await call('GET', '/api/admin/launch-check');
    const txt = lc.findings.map(x => `${x.level} ${x.area} ${x.text}`).join('\n');
    check('launch check answers', Array.isArray(lc.findings) && lc.findings.length > 3, JSON.stringify(lc).slice(0, 300));
    check('…flags no LIVE_SITE, no Razorpay, no SMS as must-fix', /block Server LIVE_SITE/.test(txt) && /block Payments No Razorpay/.test(txt) && /block Login No SMS/.test(txt), txt);
    check('…flags placeholders on the legal pages', /block Legal pages/.test(txt));
    check('…flags the free course on sale', /block Courses "Guard Course" is on sale at ₹0/.test(txt), txt);
    await call('POST', `/api/admin/store/courses/${C}`, { ...base, price: '499' });
    check('…and stops once it has a price, but says it is empty', !/Guard Course" is on sale at ₹0/.test((await call('GET', '/api/admin/launch-check')).findings.map(x => x.text).join('\n'))
      && /Guard Course" is on sale but has nothing inside/.test((await call('GET', '/api/admin/launch-check')).findings.map(x => x.text).join('\n')));
    const ch = (await call('POST', `/api/admin/store/courses/${C}/sections`, { title: 'Empty chapter' })).id;
    check('…empty chapter of a course on sale is a "check" item', (await call('GET', '/api/admin/launch-check')).findings.some(x => x.level === 'warn' && /Empty chapter/.test(x.text)), String(ch));
    await call('POST', '/api/admin/store/settings', { values: { business_address: '12 Main Road, Chennai 600001', support_email: 'help@example.com', support_phone: '9876543210', refund_days: '7', refund_usage: '10', refund_process_days: '7' } });
    check('…legal placeholders cleared after filling Settings', !(await call('GET', '/api/admin/launch-check')).findings.some(x => x.area === 'Legal pages'));
    // a book whose PDF vanished from the disk
    const books = (await call('GET', '/api/admin/books')).books;
    fs.renameSync(path.join(DATA, 'books', books[0].file), path.join(DATA, 'books', books[0].file + '.gone'));
    check('…missing book PDF is a must-fix', (await call('GET', '/api/admin/launch-check')).findings.some(x => x.level === 'block' && x.area === 'Books'));
    fs.renameSync(path.join(DATA, 'books', books[0].file + '.gone'), path.join(DATA, 'books', books[0].file));
    const cli = spawn(process.execPath, [path.join(ROOT, 'scripts', 'launch_check.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let cout = ''; cli.stdout.on('data', d => { cout += d; });
    const code = await new Promise(r => cli.on('close', r));
    check('command-line check prints the list and exits 1 while something must be fixed', code === 1 && /MUST FIX before launch/.test(cout), cout.slice(0, 300));

    // backups
    check('no backup yet → "check" item', (await call('GET', '/api/admin/launch-check')).findings.some(x => x.area === 'Backups'));
    const bk = await call('POST', '/api/admin/backup', {});
    check('Back up now saves a database copy', bk.ok && fs.existsSync(path.join(DATA, 'backups', bk.file)), JSON.stringify(bk));
    const lc2 = await call('GET', '/api/admin/launch-check');
    check('backup listed, Backups item gone', lc2.backups.length === 1 && !lc2.findings.some(x => x.area === 'Backups'));
    const Database = require(path.join(ROOT, 'lib', 'sqlite.js'));
    check('the copy opens and holds the data', new Database(path.join(DATA, 'backups', bk.file)).prepare("SELECT COUNT(*) n FROM products WHERE title='Guard Course'").get().n === 1);
    const student = await fetch(BASE + '/api/admin/launch-check');
    check('launch check is for admins only', student.status === 401 || student.status === 403, String(student.status));
    check('server log has no errors', !/Error|TypeError|SQLITE/.test(log), log.slice(-800));
  } catch (e) { fail++; console.log('ERROR', e); console.log(log.slice(-2000)); }
  finally {
    srv.kill();
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exitCode = fail ? 1 : 0;
  }
})();
