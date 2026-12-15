// Delete course, delete test and the Buyers page (with Excel download), on a FRESH install.
//   node tests/admin-tools.test.js        (temporary data folder, port 3916; your data/ is never touched)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const ExcelJS = require('exceljs');

const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-admintools-'));
const PORT = 3916, BASE = `http://localhost:${PORT}`;
const env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), NODE_ENV: 'test', RAZORPAY_KEY_ID: '', SMS_PROVIDER: '', LIVE_SITE: '' };

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  → ' + extra : '')); } };
function client() {
  const jar = {};
  const req = async (method, url, body) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    if (body) h['content-type'] = 'application/json';
    const res = await fetch(BASE + url, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    return res;
  };
  const json = async (m, u, b) => { const r = await req(m, u, b); let d = {}; try { d = await r.json(); } catch (_) {} return { status: r.status, ...d }; };
  return { req, get: u => json('GET', u), post: (u, b) => json('POST', u, b || {}) };
}

(async () => {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'first_run.js')], { env, stdio: 'ignore' });
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 100 && !log.includes('is running'); i++) await new Promise(r => setTimeout(r, 200));
  try {
    const A = client(), S = client();
    check('admin logs in', (await A.post('/api/account/login', { ident: 'admin@foodcatalysts.local', password: 'Admin@12345' })).user);
    const admHtml = await (await A.req('GET', '/admin')).text();
    check('admin page has grouped navigation and Buyers', admHtml.includes('class="admin-shell"') && admHtml.includes('id="admin-menu-toggle"') && admHtml.includes('data-tab="buyers"') && admHtml.includes('/js/admin-buyers.js'));

    // a student buys "ch1-v1" (demo payment) and starts but does not pay for "pyq-book"
    await S.post('/api/account/email-otp/send', { email: 'buyer1@example.com' });
    check('student signs up', (await S.post('/api/account/email-otp/verify', { email: 'buyer1@example.com', code: '123456', mode: 'signup', name: 'Buyer One', password: 'BuyerPass123!' })).user);
    const bill = { name: 'Buyer One', email: 'buyer1@example.com', state: 'Tamil Nadu' };
    const co = await S.post('/api/shop/checkout', { agree: true, items: ['ch1-v1'], bill });
    check('checkout ch1-v1 (demo)', co.demo && co.orderNo, JSON.stringify(co));
    check('demo payment succeeds', (await S.post('/api/shop/demo/' + co.orderNo, { result: 'success' })).ok);
    const paidOrder = (await A.get('/api/admin/store/orders?status=paid')).orders.find(o => o.order_no === co.orderNo);
    check('Orders records buyer email and the purchased item', paidOrder && paidOrder.email === 'buyer1@example.com' && paidOrder.items.some(i => /Chapter 1/.test(i.title)), JSON.stringify(paidOrder));
    const co2 = await S.post('/api/shop/checkout', { agree: true, items: ['pyq-book'], bill });
    await S.post('/api/shop/demo/' + co2.orderNo, { result: 'failure', reason: 'Card declined (demo)' });

    // ---------------- Buyers
    const b = await A.get('/api/admin/store/buyers');
    const row = (b.rows || []).find(r => r.order_no === co.orderNo);
    check('Buyers lists the purchase with student, course, amount, payment ID and access', row && row.name === 'Buyer One' && row.email === 'buyer1@example.com'
      && row.paid > 0 && /pay_DEMO/.test(row.payment_id) && row.mode === 'Demo' && /^Active/.test(row.access) && row.state === 'Tamil Nadu', JSON.stringify(row));
    check('Buyers summary counts 1 student, collected = amount paid', b.summary.students === 1 && b.summary.collected === row.order_total, JSON.stringify(b.summary));
    check('failed payment is not in paid buyers', !b.rows.some(r => r.order_no === co2.orderNo));
    const un = await A.get('/api/admin/store/buyers?status=unpaid');
    check('failed payment shows under unfinished payments with the reason', un.rows.some(r => r.order_no === co2.orderNo && /Card declined/.test(r.status)), JSON.stringify(un.rows));
    check('search by email finds the buyer', (await A.get('/api/admin/store/buyers?q=buyer1@example.com')).rows.length === 1);
    check('search for someone else finds nothing', (await A.get('/api/admin/store/buyers?q=nobody-here')).rows.length === 0);
    check('"Real only" leaves out demo payments', (await A.get('/api/admin/store/buyers?mode=live')).rows.length === 0);
    const tomorrow = new Date(Date.now() + 19800000 + 86400000).toISOString().slice(0, 10), today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
    check('date filter: today includes it, tomorrow does not', (await A.get(`/api/admin/store/buyers?from=${today}&to=${today}`)).rows.length === 1 && (await A.get(`/api/admin/store/buyers?from=${tomorrow}`)).rows.length === 0);
    check('course filter', (await A.get('/api/admin/store/buyers?product=' + row.course_id)).rows.length === 1 && (await A.get('/api/admin/store/buyers?product=999999')).rows.length === 0);

    const xr = await A.req('GET', '/api/admin/store/buyers.xlsx');
    check('Excel downloads', xr.status === 200 && /spreadsheetml/.test(xr.headers.get('content-type')) && /Food_Catalysts_Buyers_.*\.xlsx/.test(xr.headers.get('content-disposition')));
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await xr.arrayBuffer()));
    const ws = wb.getWorksheet('Buyers'), head = ws.getRow(1).values.slice(1), r2 = ws.getRow(2).values.slice(1);
    check('Excel has headings and the buyer row', head.includes('Student name') && head.includes('Payment ID') && r2.includes('Buyer One') && r2.includes('buyer1@example.com') && r2.includes(co.orderNo), JSON.stringify(r2));
    check('Excel has a Summary sheet', wb.getWorksheet('Summary') && JSON.stringify(wb.getWorksheet('Summary').getSheetValues()).includes('Students'));
    check('students cannot see Buyers or download it', (await S.get('/api/admin/store/buyers')).status === 403 && (await S.req('GET', '/api/admin/store/buyers.xlsx')).status === 403);

    // admin-given access appears only when asked
    const nc = await A.post('/api/admin/store/courses', { title: 'Delete Me Course' });
    const F = client(); await F.post('/api/account/email-otp/send', { email: 'free@example.com' });
    await F.post('/api/account/email-otp/verify', { email: 'free@example.com', code: '123456', mode: 'signup', name: 'Free Tester', password: 'FreePass123!' });
    await A.post(`/api/admin/store/courses/${nc.id}/grant`, { email: 'free@example.com' });
    check('admin-given course hidden by default, listed with "Also list courses given free"', !(await A.get('/api/admin/store/buyers')).rows.some(r => r.name === 'Free Tester')
      && (await A.get('/api/admin/store/buyers?admin=1')).rows.some(r => r.name === 'Free Tester' && /Given by admin/.test(r.how)));

    // ---------------- Delete course
    const hid = await A.post(`/api/admin/store/courses/${row.course_id}/delete`);
    check('deleting a bought course only hides it', hid.ok && hid.hidden && /hidden/.test(hid.message), JSON.stringify(hid));
    const after = await A.get('/api/admin/store/courses/' + row.course_id);
    check('hidden course still exists, not on sale', after.course && after.course.active === 0);
    check('hidden course page is gone from the website', (await fetch(BASE + '/p/ch1-v1')).status === 404);
    check('the buyer keeps access to the hidden course', /^Active/.test((await A.get('/api/admin/store/buyers?product=' + row.course_id)).rows[0].access) && (await S.get('/api/me/course/' + row.course_id)).status === 200);

    check('course given to a test student is also only hidden', (await A.post(`/api/admin/store/courses/${nc.id}/delete`)).hidden === true);
    const parent = await A.post('/api/admin/store/courses', { title: 'Bundle Parent' }), child = await A.post('/api/admin/store/courses', { title: 'Bundle Child' });
    await A.post(`/api/admin/store/courses/${parent.id}/include`, { child_id: child.id, on: true });
    const hc = await A.post(`/api/admin/store/courses/${child.id}/delete`);
    check('course inside another course (bundle) is only hidden, and says why', hc.hidden && /Bundle Parent/.test(hc.message), JSON.stringify(hc));
    await A.post(`/api/admin/store/courses/${parent.id}/include`, { child_id: child.id, on: false });
    check('after unticking it from the bundle it can be deleted', (await A.post(`/api/admin/store/courses/${child.id}/delete`)).deleted === true);
    const fresh = await A.post('/api/admin/store/courses', { title: 'Nobody Bought This' });
    const { tests } = await A.get('/api/admin/tests');
    const t1 = tests[0];
    await A.post(`/api/admin/store/courses/${fresh.id}/item`, { item_type: 'test', item_id: t1.id, on: true });
    const del = await A.post(`/api/admin/store/courses/${fresh.id}/delete`);
    check('course nobody has is really deleted', del.deleted && (await A.get('/api/admin/store/courses/' + fresh.id)).status === 404, JSON.stringify(del));
    check('its test is NOT deleted', (await A.get('/api/admin/tests')).tests.some(t => t.id === t1.id));

    // ---------------- Delete test
    const holder = await A.post('/api/admin/store/courses', { title: 'Test Holder' });
    const free = tests.find(t => t.free);
    await A.post(`/api/admin/store/courses/${holder.id}/item`, { item_type: 'test', item_id: free.id, on: true });
    const st = await S.post(`/api/exam/tests/${free.id}/start`);
    check('student starts the free test', st.attemptId, JSON.stringify(st));
    const d1 = await A.post(`/api/admin/tests/${free.id}/delete`, {});
    check('deleting a test students have taken asks first (nothing deleted)', d1.status === 409 && d1.needForce && d1.students === 1 && (await A.get('/api/admin/tests')).tests.some(t => t.id === free.id), JSON.stringify(d1));
    const d2 = await A.post(`/api/admin/tests/${free.id}/delete`, { force: true });
    check('confirmed delete removes the test', d2.ok && !(await A.get('/api/admin/tests')).tests.some(t => t.id === free.id), JSON.stringify(d2));
    check('…and takes it out of the course plan', !(await A.get('/api/admin/store/courses/' + holder.id)).plan.some(x => x.type === 'test' && x.id === free.id) && d2.courses === 1);
    const other = (await A.get('/api/admin/tests')).tests.find(t => t.attempts === 0);
    if (other) check('a test nobody took is deleted at once', (await A.post(`/api/admin/tests/${other.id}/delete`, {})).ok);
    check('students cannot delete tests or courses', (await S.post(`/api/admin/tests/${t1.id}/delete`, { force: true })).status === 403 && (await S.post(`/api/admin/store/courses/${holder.id}/delete`)).status === 403);
    check('deleted course id answers 404, not an error', (await A.post(`/api/admin/store/courses/${fresh.id}/delete`)).status === 404);

    // ---------------- Block / delete students (admins protected)
    const me = (await A.get('/api/account/me')).user;
    const adminId = me ? me.id : (await A.get('/api/admin/users?q=admin@foodcatalysts.local')).users[0].id;
    check('an admin cannot be blocked (no lock-out)', (await A.post(`/api/admin/users/${adminId}/block`, { blocked: true })).status === 400);
    check('an admin cannot be deleted', (await A.post(`/api/admin/users/${adminId}/delete`, {})).status === 400);
    check('admin still works afterwards', (await A.get('/api/admin/users')).users.length > 0);
    const sid = (await S.get('/api/account/me')).user.id;
    check('block a student → logged out at once', (await A.post(`/api/admin/users/${sid}/block`, { blocked: true })).ok && (await S.get('/api/account/library')).status === 401);
    const S2 = client();
    check('…and cannot log in again', !(await S2.post('/api/account/login', { ident: 'buyer1@example.com', password: 'BuyerPass123!' })).user);
    await A.post(`/api/admin/users/${sid}/block`, { blocked: false });
    check('unblock → can log in again', !!(await S2.post('/api/account/login', { ident: 'buyer1@example.com', password: 'BuyerPass123!' })).user);
    const dl = await A.post(`/api/admin/users/${sid}/delete`, {});
    check('delete a student who paid: emptied, paid order kept', dl.ok && dl.kept_orders === 1, JSON.stringify(dl));
    const gone = await A.get('/api/admin/users/' + sid);
    check('…name/e-mail/phone replaced, blocked, no access, no attempts left', gone.user.name === `Deleted user #${sid}` && !/buyer1/.test(gone.user.email) && gone.user.blocked === 1 && gone.entitlements.length === 0);
    const S3 = client();
    await S3.post('/api/account/email-otp/send', { email: 'buyer1@example.com' });
    check('…the old email can sign up again as a new student', !!(await S3.post('/api/account/email-otp/verify', { email: 'buyer1@example.com', code: '123456', mode: 'signup', name: 'New Person', password: 'NewPass123!' })).user);
    const buyers = await A.get('/api/admin/store/buyers?status=paid');
    check('…and the payment still shows in Buyers (for accounts)', JSON.stringify(buyers).includes(`Deleted user #${sid}`));
    const nb = (await A.get('/api/admin/users?q=buyer1@example.com')).users[0];
    const dn = await A.post(`/api/admin/users/${nb.id}/delete`, {});
    check('delete a student who never paid: removed for good', dn.ok && dn.kept_orders === 0 && (await A.get('/api/admin/users/' + nb.id)).status === 404);
    check('students cannot delete users', (await S2.post(`/api/admin/users/${adminId}/delete`, {})).status === 403 || (await S2.post(`/api/admin/users/${adminId}/delete`, {})).status === 401);
    check('server log has no errors', !/Error|TypeError|SQLITE/.test(log), log.slice(-800));
  } catch (e) { fail++; console.log('ERROR', e); console.log(log.slice(-1500)); }
  finally { srv.kill(); }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
  setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) {} process.exit(process.exitCode); }, 300);
})();
