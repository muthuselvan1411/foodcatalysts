// Shop layout from 14 Dec 2026, on a FRESH install:
//   Materials = Book Module on top + 4 sections (PYQ · FSS Act & Rules · FSS Regulations · FSSAI);
//   mocks sold only as the whole series (with PYQ mocks); video classes only inside Catalyst Batch 1;
//   Compare shows mocks + books + videos vs the full course.
//   node tests/catalogue.test.js      (temporary data folder, port 3913; your data/ is never touched)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DATA = process.env.CAT_DATA || fs.mkdtempSync(path.join(os.tmpdir(), 'fc-cat-'));
const FRESH = !process.env.CAT_DATA;
const PORT = Number(process.env.CAT_PORT || 3913), BASE = `http://localhost:${PORT}`;
const env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), NODE_ENV: 'test', RAZORPAY_KEY_ID: '', SMS_PROVIDER: '', LIVE_SITE: '' };

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  → ' + extra : '')); } };
function client() {
  const jar = {};
  const req = async (method, url, body, o = {}) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    let b = body; if (body !== undefined && !(body instanceof FormData)) { h['content-type'] = 'application/json'; b = JSON.stringify(body); }
    const res = await fetch(BASE + url, { method, headers: h, body: b, redirect: o.redirect || 'follow' });
    for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    return res;
  };
  const json = async (m, u, b) => { const r = await req(m, u, b); let d = {}; try { d = await r.json(); } catch (_) {} return { status: r.status, ...d }; };
  return { req, html: async u => (await req('GET', u)).text(), get: u => json('GET', u), post: (u, b) => json('POST', u, b || {}) };
}
const buys = html => [...html.matchAll(/data-buy="([^"]+)"/g)].map(m => m[1]);

(async () => {
  if (FRESH) execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'first_run.js')], { env, stdio: 'ignore' });
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 100 && !log.includes('is running'); i++) await new Promise(r => setTimeout(r, 200));
  try {
    const G = client(), A = client(), S = client();
    // ---------- Materials
    const m = await G.html('/materials');
    const iModule = m.indexOf('Complete Book Module'), iPyq = m.indexOf('id="pyq"');
    check('Materials: Book Module (Ch 1–10 + PYQ + Explanations) is on top', iModule > 0 && iPyq > iModule);
    const heads = [...m.matchAll(/<section id="([\w-]+)"[^>]*><h2>([^<]+)<\/h2>/g)].map(x => x[2]);
    check('Materials: exactly four sections in order', JSON.stringify(heads) === JSON.stringify(['1. PYQ Book', '2. FSS Act and Rules', '3. FSS Regulations', '4. FSSAI: websites, recent notices and initiatives']), JSON.stringify(heads));
    const mb = buys(m);
    check('Materials: buy buttons for the module, PYQ books, Ch 1 Part 1, Ch 3 book and Ch 2 book', ['book-module', 'pyq-combo', 'pyq-book', 'pyq-expl-1', 'pyq-expl-2', 'pyq-expl-3', 'ch1-v1', 'ch3-set', 'ch2-v1'].every(s => mb.includes(s)), mb.join(','));
    check('Materials: other chapter books are not sold one by one', !['ch5', 'ch4-v1', 'ch10-v2', 'ch3-v1', 'material-set', 'ch1-v2'].some(s => mb.includes(s)));
    check('Materials: Book Module shows the saving against single books', /books one by one: <s>₹[\d,]+<\/s> → in this module: ₹4,499/.test(m) && /You save ₹/.test(m), (m.match(/books one by one[^<]*/) || [''])[0]);
    const pb = await G.html('/p/pyq-book');
    check('PYQ Book page: Corrigendum book included free', pb.includes('Corrigendum book included free'));
    const red = await G.req('GET', '/pyq-books', undefined, { redirect: 'manual' });
    check('/pyq-books now goes to the PYQ section of Materials', red.status === 301 && red.headers.get('location') === '/materials#pyq');
    // ---------- Mock tests
    const mt = await G.html('/mock-tests');
    // owner's rule (confirmed again 14 Dec 2026): mocks are sold only as the Complete Mock Test Series
    check('Mock Tests: only one buy option, the whole series', JSON.stringify([...new Set(buys(mt))]) === '["test-series"]', buys(mt).join(','));
    check('Mock Tests: explains topic / section-wise, chapter-wise, full portion and PYQ mocks', ['Topic / section-wise mock', 'Chapter-wise mock', 'Full portion mock', 'PYQ mock'].every(t => mt.includes(t)));
    check('single mock products cannot be bought (cart refuses them)', (await G.post('/api/shop/quote', { items: ['full-mocks', 'chapter-mocks', 'topic-mocks', 'pyq-mocks'] })).quote.lines.length === 0);
    // ---------- Video classes
    const vc = await G.html('/video-classes');
    check('Video Classes: no video product for sale; only Catalyst Batch 1', [...new Set(buys(vc))].every(s => s === 'catalyst-batch-1') && vc.includes('Video classes come only with Catalyst Batch 1'));
    check('unit packs are no longer sold', (await G.post('/api/shop/quote', { items: ['unit-3', 'unit-5'] })).quote.lines.length === 0 && (await G.req('GET', '/p/unit-3')).status === 404);
    const un = await G.req('GET', '/units', undefined, { redirect: 'manual' });
    check('/units goes to Video Classes', un.status === 301 && un.headers.get('location') === '/video-classes');
    const home = await G.html('/');
    check('menu: Materials, Mock Tests, Video Classes (no separate PYQ Books)', /href="\/video-classes"[^>]*>Video Classes/.test(home) && !/href="\/pyq-books"/.test(home));
    // ---------- Compare
    const cp = await G.html('/compare');
    check('Compare: videos (worth ₹4,999) + Book Module ₹4,499 + Mock series ₹1,499 = ₹10,997', cp.includes('₹4,999') && cp.includes('₹4,499') && cp.includes('₹1,499') && cp.includes('<s>₹10,997</s>'));
    check('Compare: Catalyst Batch 1 ₹7,999, "You save ₹2,998"', cp.includes('₹7,999') && cp.includes('You save ₹2,998'));
    check('batch page shows the same saving box', (await G.html('/catalyst-batch-1')).includes('You save ₹2,998'));
    check('admin login', (await A.post('/api/account/login', { ident: 'admin@foodcatalysts.local', password: 'Admin@12345' })).user);
    check('admin changes the video value in Settings', (await A.post('/api/admin/store/settings', { values: { video_classes_value: '6000' } })).ok);
    check('Compare uses the new value (₹6,000; save ₹3,999)', (await G.html('/compare')).includes('You save ₹3,999'));
    // ---------- access: the batch includes the module; the mock series includes PYQ mocks
    const courses = (await A.get('/api/admin/store/courses')).courses, cid = s => courses.find(c => c.slug === s).id;
    const fd = new FormData();
    for (const [k, v] of Object.entries({ title: 'TN MRB FSO 2019 paper (PYQ mock)', kind: 'pyq', free: 'no', published: 'yes', duration: '120', marks: '0.5', neg: '0',
      text: '1. Sample PYQ?\nA. a\nB. b\nC. c\nD. d\nAnswer: A\n\n2. Another PYQ?\nA. a\nB. b\nC. c\nD. d\nAnswer: C' })) fd.set(k, v);
    const imp = await A.post('/api/admin/tests/import', fd);
    check('admin imports a paid previous paper', imp.testId && imp.questions === 2, JSON.stringify(imp));
    const t = { id: imp.testId };
    check('admin marks it as "PYQ mock"', (await A.post('/api/admin/store/test-meta', { id: t.id, series: 'pyq', unit_no: '' })).ok);
    const sp = await G.html('/p/test-series');
    const inside = (sp.match(/<h2>Inside this series<\/h2>[\s\S]*?Sold only as this complete series/) || [''])[0];
    check('mock series page lists all four kinds: topic, chapter, full portion and PYQ mocks', ['Subject knowledge mocks', 'Topic / section-wise mocks', 'Chapter-wise mocks', 'Full portion mocks', 'PYQ mocks'].every(t => inside.includes(t)), inside.slice(0, 300));
    check('…with the renamed sub-products (no old counts in the names)', !sp.includes('Full Mock Test Series (20 full mocks)') && !sp.includes('Chapter-wise Mock Series (50 mocks)'));
    check('…and shows "N ready" under PYQ mocks once a PYQ mock is published', /PYQ mocks<\/b>[\s\S]{0,200}\d+ ready/.test(inside), inside.slice(-600));
    await S.post('/api/account/email-otp/send', { email: 'series@example.com' });
    await S.post('/api/account/email-otp/verify', { email: 'series@example.com', code: '123456', mode: 'signup', name: 'Series Student', password: 'SeriesPass123!' });
    check('before buying: the PYQ mock is locked', (await S.get('/api/exam/tests/' + t.id)).access === false);
    const g = await A.post(`/api/admin/store/courses/${cid('test-series')}/grant`, { email: 'series@example.com' });
    check('student gets the Complete Mock Test Series', g.ok, JSON.stringify(g));
    const tt = (await S.get('/api/exam/tests/' + t.id));
    check('the series opens PYQ mocks', tt.access === true, JSON.stringify(tt).slice(0, 200));
    const B = client(); await B.post('/api/account/email-otp/send', { email: 'batch@example.com' }); await B.post('/api/account/email-otp/verify', { email: 'batch@example.com', code: '123456', mode: 'signup', name: 'Batch Student', password: 'BatchPass123!' });
    const g2 = await A.post(`/api/admin/store/courses/${cid('catalyst-batch-1')}/grant`, { email: 'batch@example.com' });
    check('a Catalyst Batch 1 student owns the Book Module and the PYQ Book', g2.ok && (await B.html('/p/book-module')).includes('You own this') && (await B.html('/p/pyq-book')).includes('You own this'));
    // batch hidden: visitors see no batch buy, the admin gets a clear warning with a link to fix it
    const bd = (await A.get('/api/admin/store/courses/' + cid('catalyst-batch-1'))).course;
    const saveB = active => A.post('/api/admin/store/courses/' + bd.id, { title: bd.title, kind: bd.kind, tagline: bd.tagline, body_md: bd.body_md, features_md: bd.features_md, mrp: bd.mrp_paise / 100, price: bd.price_paise / 100, validity_days: bd.validity_days, badge: bd.badge, color: bd.color, active });
    await saveB(false);
    const cpG = await G.html('/compare'), cpA = await A.html('/compare');
    check('batch hidden: visitors cannot buy it on Compare (and see no admin warning)', !buys(cpG).includes('catalyst-batch-1') && !cpG.includes('Only you (admin) see this'));
    check('batch hidden: the admin sees a red warning with a link to the course', cpA.includes('Only you (admin) see this: Catalyst Batch 1 is hidden') && cpA.includes(`/admin#course-${bd.id}`)
      && (await A.html('/video-classes')).includes('Only you (admin) see this') && (await A.html('/')).includes('Only you (admin) see this'));
    await saveB(true);
    const cpBack = await G.html('/compare');
    check('batch on sale again: Compare has the Enrol buttons and "You save" box, no warning', buys(cpBack).includes('catalyst-batch-1') && cpBack.includes('You save') && !(await A.html('/compare')).includes('Only you (admin) see this'));
    check('one-time offer after payment points at the mock series', (await A.get('/api/admin/store/settings')).groups.flatMap(x => x.items).find(x => x.key === 'oto_slug').value === 'test-series');
    check('server log has no errors', !/TypeError|ReferenceError|SQLITE_ERROR/.test(log), log.slice(-800));
  } catch (e) { fail++; console.log('ERROR', e); console.log(log.slice(-1500)); }
  finally { srv.kill(); }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
  setTimeout(() => { if (FRESH) try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) {} process.exit(process.exitCode); }, 300);
})();
