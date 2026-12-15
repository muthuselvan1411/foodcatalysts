// Free demos per course, one upload in many clubbed courses, and sharper book pages, on a FRESH install.
//   node tests/demo.test.js            (temporary data folder, port 3925)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-demo-'));
const PORT = process.env.TEST_PORT || 3925;
const BASE = `http://localhost:${PORT}`;
const env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), NODE_ENV: 'test', RAZORPAY_KEY_ID: '', SMS_PROVIDER: '', LIVE_SITE: '' };

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  → ' + extra : '')); } };
function client() {
  const jar = {};
  const req = async (method, url, body, headers = {}) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...headers };
    let b = body;
    if (body && !(body instanceof FormData)) { h['content-type'] = 'application/json'; b = JSON.stringify(body); }
    const r = await fetch(BASE + url, { method, headers: h, body: b, redirect: 'manual' });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    return r;
  };
  const json = async (m, u, b) => { const r = await req(m, u, b); let d = {}; try { d = await r.json(); } catch (_) {} return { status: r.status, ...d }; };
  return { req, json, get: u => json('GET', u), post: (u, b) => json('POST', u, b) };
}
const page = (c, b, n, hd) => c.req('GET', `/api/book/${b}/page/${n}${hd ? '?hd=1' : ''}`, null, { 'X-FC-Viewer': '1' });

(async () => {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'first_run.js')], { env, stdio: 'ignore' });
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 100 && !log.includes('is running'); i++) await new Promise(r => setTimeout(r, 200));
  try {
    const admin = client();
    await admin.post('/api/account/login', { ident: 'admin@foodcatalysts.local', password: 'Admin@12345' });
    const mk = async (title, slug, price) => { const id = (await admin.post('/api/admin/store/courses', { title })).id;
      await admin.post(`/api/admin/store/courses/${id}`, { title, slug, kind: 'materials', price, active: true }); return id; };
    // the owner's shape: PDF books course + Mock course, clubbed into a Complete course
    const PDFC = await mk('PDF Books Course', 'pdf-books-course', '1999');
    const MOCK = await mk('Mock Course', 'mock-course', '999');
    const FULL = await mk('Complete Course', 'complete-course', '4999');

    // one PDF upload, then the SAME book added to the complete course too (no second upload)
    const pdf = fs.readdirSync(path.join(ROOT, 'starter-books')).find(f => f.endsWith('.pdf'));
    const fd = new FormData(); fd.set('title', 'FSS Act notes'); fd.set('product_id', String(PDFC));
    fd.set('pdf', await fs.openAsBlob(path.join(ROOT, 'starter-books', pdf), { type: 'application/pdf' }), 'fss.pdf');
    const B = (await admin.post('/api/admin/books', fd)).id;
    const ch = (await admin.post(`/api/admin/store/courses/${FULL}/sections`, { title: 'Chapter 1: FSS Act' })).id;
    await admin.post(`/api/admin/store/courses/${FULL}/item`, { item_type: 'book', item_id: B, on: true, section_id: ch });
    let m = await admin.get(`/api/admin/store/courses/${FULL}`);
    check('"Add existing" shows where a book already is', m.books.find(b => b.id === B).used.includes('PDF Books Course'), JSON.stringify(m.books.find(b => b.id === B)));
    check('same book sits in two courses (one upload)', (await admin.get('/api/admin/books')).books.find(b => b.id === B).products.length === 2);
    // a demo sample + a demo mock in the PDF / mock courses
    const fd2 = new FormData(); fd2.set('title', 'FSS Act: free sample pages'); fd2.set('product_id', String(PDFC));
    fd2.set('pdf', await fs.openAsBlob(path.join(ROOT, 'starter-books', pdf), { type: 'application/pdf' }), 'sample.pdf');
    const S = (await admin.post('/api/admin/books', fd2)).id;
    const tf = new FormData();
    tf.set('title', 'Mini mock'); tf.set('course_id', String(MOCK)); tf.set('published', 'yes'); tf.set('duration', '10'); tf.set('marks', '0.5'); tf.set('neg', '0'); tf.set('free', 'no');
    tf.set('text', '1. Which section of the FSS Act deals with the powers of the Food Safety Officer?\nA. Section 29\nB. Section 30\nC. Section 38\nD. Section 42\nAnswer: C\n');
    const T = (await admin.post('/api/admin/tests/import', tf)).testId;
    // club: Complete = PDF course + Mock course
    await admin.post(`/api/admin/store/courses/${FULL}/include`, { child_id: PDFC, on: true });
    await admin.post(`/api/admin/store/courses/${FULL}/include`, { child_id: MOCK, on: true });
    m = await admin.get(`/api/admin/store/courses/${FULL}`);
    check('"buyer gets in total" counts clubbed courses once per item', m.totals.books === 2 && m.totals.tests === 1 && m.totals.courses === 2, JSON.stringify(m.totals));

    // a student who bought NOTHING
    const st = client(), EMAIL = 'demo.visitor@example.com';
    await st.post('/api/account/email-otp/send', { email: EMAIL });
    const v = await st.post('/api/account/email-otp/verify', { email: EMAIL, code: '123456', mode: 'signup', name: 'Demo Visitor', password: 'DemoPass123!' });
    check('a new visitor signs up with email', v.user && v.user.id, JSON.stringify(v));
    check('before: sample book closed to a non-buyer', (await st.get(`/api/book/${S}`)).status === 403);
    check('before: mock closed to a non-buyer', (await st.post(`/api/exam/tests/${T}/start`, {})).status === 403);
    check('demo on an item of another course is refused', (await admin.post(`/api/admin/store/courses/${MOCK}/demo`, { item_type: 'book', item_id: S, on: true })).status === 404);
    check('mark sample book as free demo', (await admin.post(`/api/admin/store/courses/${PDFC}/demo`, { item_type: 'book', item_id: S, on: true })).ok);
    check('mark mini mock as free demo', (await admin.post(`/api/admin/store/courses/${MOCK}/demo`, { item_type: 'test', item_id: T, on: true })).ok);
    check('demo book opens for a logged-in non-buyer', (await st.get(`/api/book/${S}`)).status === 200);
    const pg = await page(st, S, 1);
    check('…and its pages come (watermarked image)', pg.status === 200 && pg.headers.get('content-type') === 'image/jpeg');
    check('the paid book is still closed', (await st.get(`/api/book/${B}`)).status === 403 && (await page(st, B, 1)).status === 403);
    check('demo mock can be started', !!(await st.post(`/api/exam/tests/${T}/start`, {})).attemptId);
    check('demo is NOT listed as owned in My Books', !((await st.get('/api/account/library')).books || []).some(b => b.id === S));
    check('…nor counted on the dashboard', (await st.get('/api/me/dashboard')).counts.books.uploaded === 0);
    check('logged-out visitors are sent to log in', (await fetch(`${BASE}/api/book/${S}`)).status === 401);
    // public pages
    const pub = await (await fetch(`${BASE}/p/pdf-books-course`)).text();
    check('buying page shows "Try a free demo" with a Read link', pub.includes('Try a free demo') && pub.includes(`/viewer?b=${S}&amp;back=`), '');
    const full = await (await fetch(`${BASE}/p/complete-course`)).text();
    check('the complete course page also shows the demos of its clubbed courses', full.includes('FSS Act: free sample pages') && full.includes('Mini mock') && full.includes('Try a free demo'));
    const lc = (await admin.get('/api/admin/launch-check')).findings;
    check('launch check names courses on sale without a demo', lc.some(x => x.area === 'Free demos' && !x.text.includes('"Complete Course"') && !x.text.includes('"PDF Books Course"') && /Catalyst Batch 1|Book Module/.test(x.text)), lc.filter(x => x.area === 'Free demos').map(x => x.text).join(' | '));
    // demo closes when the course goes off sale, or when unmarked
    await admin.post(`/api/admin/store/courses/${PDFC}`, { title: 'PDF Books Course', slug: 'pdf-books-course', kind: 'materials', price: '1999', active: false });
    check('hidden course → its demo closes', (await st.get(`/api/book/${S}`)).status === 403);
    await admin.post(`/api/admin/store/courses/${PDFC}`, { title: 'PDF Books Course', slug: 'pdf-books-course', kind: 'materials', price: '1999', active: true });
    await admin.post(`/api/admin/store/courses/${PDFC}/demo`, { item_type: 'book', item_id: S, on: false });
    check('unmarked → closed again', (await st.get(`/api/book/${S}`)).status === 403);
    // old product editor keeps the demo flag
    await admin.post(`/api/admin/store/courses/${PDFC}/demo`, { item_type: 'book', item_id: S, on: true });
    const prod = (await admin.get('/api/admin/products')).products.find(p => p.id === PDFC);
    await admin.post('/api/admin/products', { id: PDFC, title: prod.title, price_rupees: '1999', active: true, items: prod.items });
    check('re-saving in the old editor keeps the demo', (await st.get(`/api/book/${S}`)).status === 200);

    // the old Books tab: choosing the selling product must not take the PDF out of other courses
    const single = (await admin.get('/api/admin/books')).products[0];
    await admin.post(`/api/admin/books/${B}/link`, { product_id: single.id });
    const where = (await admin.get('/api/admin/books')).books.find(b => b.id === B).products.map(p => p.id);
    check('Books tab link keeps the book in its courses', where.includes(PDFC) && where.includes(FULL) && where.includes(single.id), JSON.stringify(where));
    await admin.post(`/api/admin/books/${B}/link`, { product_id: '' });
    check('…and clearing it removes only the single-book product', (await admin.get('/api/admin/books')).books.find(b => b.id === B).products.length === 2);

    // clubbing: buying the complete course opens the PDF course book and the mock
    await admin.post(`/api/admin/store/courses/${FULL}/grant`, { email: EMAIL });
    check('complete course buyer reads the book of the clubbed PDF course', (await st.get(`/api/book/${B}`)).status === 200);
    check('…and it is in My Books now', (await st.get('/api/account/library')).books.some(b => b.id === B));

    // chapter-wise notes: a PDF mapped to "Chapter 1 · Vol 1" in the Books tab shows under Unit 1 for students
    const allP = (await admin.get('/api/admin/products')).products;
    const v1 = allP.find(p => p.slug === 'ch1-v1');
    const fd3 = new FormData(); fd3.set('title', 'FSS Act 2006 notes'); fd3.set('product_id', String(v1.id));
    fd3.set('pdf', await fs.openAsBlob(path.join(ROOT, 'starter-books', pdf), { type: 'application/pdf' }), 'act.pdf');
    const NB = (await admin.post('/api/admin/books', fd3)).id;
    const achs = (await admin.get('/api/admin/chapters')).chapters;
    const u1 = achs.find(c => /^Unit 1$/.test(c.unit)), u2 = achs.find(c => /^Unit 2$/.test(c.unit));
    check('Admin Chapters tab shows the mapped PDF under Unit 1', u1 && u1.vols.some(v => v.id === v1.id && v.books.some(b => b.id === NB)), JSON.stringify(u1 && u1.vols));
    check('…and Unit 2 has no PDF yet', u2 && u2.vols.every(v => !v.books.length));
    let lib = await st.get('/api/account/library');
    let L1 = lib.chapters.find(c => c.unit === 'Unit 1');
    check('student without Vol 1: Unit 1 lists the PDF locked with an Unlock link', L1 && L1.vols.some(v => v.books.some(b => b.id === NB && !b.canRead) && /\/p\/ch1-v1|ch1-v1/.test(v.url)), JSON.stringify(L1));
    check('Unit 2 shows as uploaded soon (no PDFs)', lib.chapters.find(c => c.unit === 'Unit 2').vols.every(v => !v.books.length));
    await admin.post(`/api/admin/store/courses/${v1.id}/grant`, { email: EMAIL });
    lib = await st.get('/api/account/library');
    L1 = lib.chapters.find(c => c.unit === 'Unit 1');
    check('student who owns Vol 1 can read it from Unit 1', L1.vols.some(v => v.books.some(b => b.id === NB && b.canRead)));
    check('…and it is not repeated on the top shelf', lib.books.find(b => b.id === NB).inChapter === true);
    check('Course contents page says notes are available for Unit 1', /Notes available/.test(await (await fetch(`${BASE}/course`)).text()));
    check('admin overview counts chapters with notes', (await admin.get('/api/admin/overview')).chaptersReady >= 1);

    // PYQ notes: PYQ Book + Corrigendum (same product) and Explanation Vol 1–3 (starter PDFs sit in the set)
    const pyqP = allP.find(p => p.slug === 'pyq-book');
    const fd4 = new FormData(); fd4.set('title', 'PYQ Corrigendum'); fd4.set('product_id', String(pyqP.id));
    fd4.set('pdf', await fs.openAsBlob(path.join(ROOT, 'starter-books', pdf), { type: 'application/pdf' }), 'corr.pdf');
    const CB = (await admin.post('/api/admin/books', fd4)).id;
    lib = await st.get('/api/account/library');
    const pq = lib.pyq || [];
    const pb = pq.find(v => /^PYQ Book/.test(v.title));
    check('PYQ notes lists PYQ Book with the Corrigendum (locked)', pb && pb.books.some(b => b.id === CB && !b.canRead), JSON.stringify(pq.map(v => v.title)));
    const e2 = pq.find(v => /Vol 2/.test(v.title));
    check('Explanation Vol 2 PDF shows under "Vol 2" with a buy link', e2 && e2.books.length === 1 && /Volume 2/.test(e2.books[0].title) && e2.url.startsWith('/'), JSON.stringify(e2));
    check('PYQ books are not repeated on the top shelf', lib.books.every(b => !/PYQ Explanation/.test(b.title) || b.inChapter));
    const combo = allP.find(p => p.slug === 'pyq-combo');
    await admin.post(`/api/admin/store/courses/${combo.id}/grant`, { email: EMAIL });
    lib = await st.get('/api/account/library');
    check('PYQ Combo owner reads the Corrigendum and all 3 explanation volumes', lib.pyq.flatMap(v => v.books).filter(b => b.canRead).length === 4, JSON.stringify(lib.pyq));
    check('PYQ notes in order: PYQ Book first, then Vol 1, 2, 3', /PYQ Book/.test(lib.pyq[0].title) && /Vol 1/.test(lib.pyq[1].title) && /Vol 3/.test(lib.pyq[3].title), lib.pyq.map(v => v.title).join(' | '));

    // mock types: guessed from the name, or chosen; each type sold alone; My Mock Tests sees them
    const imp = async (title, extra = {}) => { const f = new FormData(); f.set('title', title); f.set('published', 'yes'); f.set('free', 'no'); f.set('kind', 'mock');
      for (const [k, v] of Object.entries(extra)) f.set(k, v);
      f.set('text', '1. Who appoints the Food Safety Officer?\nA. FSSAI\nB. Commissioner of Food Safety\nC. Designated Officer\nD. Collector\nAnswer: B\n'); return admin.post('/api/admin/tests/import', f); };
    const tA = await imp('Unit 1 Mock 3 - Sec 4 to 16', { series: 'auto' });
    check('Auto: "Unit 1 Mock 3 - Sec 4 to 16" → topic / section-wise, chapter 1', tA.series === 'topic' && tA.unit_no === 1, JSON.stringify(tA));
    const tC = await imp('FSS Act full chapter test', { series: 'chapter', unit_no: '1' });
    check('chosen: chapter-wise mock, chapter 1', tC.series === 'chapter' && tC.unit_no === 1);
    const tF = await imp('Grand test 1', { series: 'full' });
    const st2 = client();
    await st2.post('/api/account/email-otp/send', { email: 'mock.buyer@example.com' });
    await st2.post('/api/account/email-otp/verify', { email: 'mock.buyer@example.com', code: '123456', mode: 'signup', name: 'Mock Buyer', password: 'MockPass123!' });
    const prods = (await admin.get('/api/admin/products')).products;
    check('mocks are sold only as the complete series (no single mock product on sale)', prods.filter(p => p.kind === 'test_series' && p.active).map(p => p.slug).join() === 'test-series',
      prods.filter(p => p.kind === 'test_series' && p.active).map(p => p.slug).join());
    let mine = await st2.get('/api/exam/tests');
    check('before buying: none of these mocks open', [tA, tC, tF].every(x => (mine.tests.find(t => t.id === x.testId) || {}).access === false));
    await admin.post(`/api/admin/store/courses/${prods.find(p => p.slug === 'test-series').id}/grant`, { email: 'mock.buyer@example.com' });
    mine = await st2.get('/api/exam/tests');
    const acc = id => (mine.tests.find(t => t.id === id) || {}).access;
    check('series buyer: topic, chapter-wise and full portion mocks are all in My Mock Tests (was empty: bug)', acc(tA.testId) === true && acc(tC.testId) === true && acc(tF.testId) === true && mine.tests.find(t => t.id === tA.testId).unit_no === 1);
    check('…and can start it', !!(await st2.post(`/api/exam/tests/${tA.testId}/start`, {})).attemptId);
    check('chapter names come with the list (for "By chapter")', mine.chapters.some(c => c.n === 1 && /Unit 1/.test(c.unit)));
    const tp = await (await st2.req('GET', '/tests')).text();
    check('My Mock Tests page: chapter / type views, no year filter', /tests\.js\?v=\d+/.test(tp) && tp.includes('By chapter') && !tp.includes('All years'));

    // sample material ("Look inside"): real PDF pages with a SAMPLE watermark, public, chosen per course
    const vis = async u => { const r = await fetch(BASE + u); return { status: r.status, type: r.headers.get('content-type'), text: r.headers.get('content-type')?.startsWith('text') ? await r.text() : '', buf: r.headers.get('content-type') === 'image/jpeg' ? Buffer.from(await r.arrayBuffer()) : null }; };
    let pv = await vis('/p/pdf-books-course');
    check('no sample yet: visitors see no "Look inside" and no made-up layout', !pv.text.includes('Look inside') && !pv.text.includes('Layout preview'));
    check('…the admin sees how to add one', (await (await admin.req('GET', '/p/pdf-books-course')).text()).includes('Add sample material'));
    check('bad page list is refused', (await admin.post(`/api/admin/store/courses/${PDFC}/sample`, { book_id: B, pages: 'abc' })).status === 400);
    check('pages beyond the book are refused', (await admin.post(`/api/admin/store/courses/${PDFC}/sample`, { book_id: B, pages: '9000-9005' })).status === 400);
    const sv = await admin.post(`/api/admin/store/courses/${PDFC}/sample`, { book_id: B, pages: '2-3, 1' });
    check('sample saved: pages 2, 3, 1', JSON.stringify(sv.pages) === '[2,3,1]', JSON.stringify(sv));
    pv = await vis('/p/pdf-books-course');
    check('course page shows "Look inside: sample material" with 3 real pages', pv.text.includes('Look inside: sample material') && [0, 1, 2].every(i => pv.text.includes(`/sample/${PDFC}/${i}.jpg`)) && !pv.text.includes(`/sample/${PDFC}/3.jpg`));
    const img = await vis(`/sample/${PDFC}/0.jpg`);
    const meta = img.buf && await require(path.join(ROOT, 'node_modules', 'sharp'))(img.buf).metadata();
    check('sample page image is public, JPEG, at most 1000 px wide', img.status === 200 && meta && meta.width <= 1000, `${img.status} ${img.type} ${meta && meta.width}`);
    check('a page outside the sample list is not served', (await vis(`/sample/${PDFC}/3.jpg`)).status === 404);
    const fv = await vis('/p/complete-course');
    check('the clubbing course shows the samples of the course inside it', fv.text.includes(`/sample/${FULL}/0.jpg`) && (await vis(`/sample/${FULL}/0.jpg`)).status === 200);
    const cm = await admin.get(`/api/admin/store/courses/${FULL}`);
    check('course manager says those samples come from the clubbed course', cm.sample.shown.length === 3 && cm.sample.shown.every(s => s.inherited));
    await admin.post(`/api/admin/store/courses/${PDFC}`, { title: 'PDF Books Course', slug: 'pdf-books-course', kind: 'materials', price: '1999', active: false });
    check('hidden course: its sample images are not served to visitors', (await vis(`/sample/${PDFC}/0.jpg`)).status === 404);
    await admin.post(`/api/admin/store/courses/${PDFC}`, { title: 'PDF Books Course', slug: 'pdf-books-course', kind: 'materials', price: '1999', active: true });
    check('launch check lists PDF courses without sample pages', (await admin.get('/api/admin/launch-check')).findings.some(x => x.area === 'Sample material' && !x.text.includes('"PDF Books Course"')));

    // sharper pages: normal and HD level
    const sharp = require(path.join(ROOT, 'node_modules', 'sharp'));
    const w = async r => (await sharp(Buffer.from(await r.arrayBuffer())).metadata()).width;
    const std = await w(await page(st, B, 2)), hd = await w(await page(st, B, 2, true));
    check('page image normal ≥ 1200 px wide, HD ≥ 1750 px (was 910)', std >= 1200 && hd >= 1750 && hd > std, `${std} / ${hd}`);
    check('new viewer script asks for HD on big screens', /hd=1/.test(fs.readFileSync(path.join(ROOT, 'public', 'js', 'viewer.js'), 'utf8')));
    check('server log has no errors', !/Error|TypeError|SQLITE/.test(log), log.slice(-800));
  } catch (e) { fail++; console.log('ERROR', e); console.log(log.slice(-2000)); }
  finally {
    srv.kill();
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exitCode = fail ? 1 : 0;
  }
})();
