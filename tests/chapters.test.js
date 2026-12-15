// End-to-end test of course chapters and sub-chapters on a FRESH install.
//   node tests/chapters.test.js            (temporary data folder, port 3921)
// Admin makes chapters / sub-chapters, uploads into them, moves things around, renames, deletes; the student
// sees the chapters (an empty chapter = "uploaded soon"); the public page shows the chapters.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-chap-'));
const PORT = process.env.TEST_PORT || 3921;
const BASE = `http://localhost:${PORT}`;
const env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), NODE_ENV: 'test', RAZORPAY_KEY_ID: '', SMS_PROVIDER: '' };

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  → ' + extra : '')); } };
function client() {
  const jar = {};
  const cookie = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  const keep = res => { for (const c of res.headers.getSetCookie ? res.headers.getSetCookie() : []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); } };
  async function req(method, url, body) {
    const h = { cookie: cookie() };
    let b = body;
    if (body && !(body instanceof FormData)) { h['content-type'] = 'application/json'; b = JSON.stringify(body); }
    const res = await fetch(BASE + url, { method, headers: h, body: b });
    keep(res);
    return res;
  }
  const json = async (method, url, body) => { const r = await req(method, url, body); let d = {}; try { d = await r.json(); } catch (_) {} return { status: r.status, ...d }; };
  return { req, json, get: u => json('GET', u), post: (u, b) => json('POST', u, b) };
}
// the tree as short text: "[Ch A: book:1, [Sub: test:2]] video:3"
const show = list => list.map(n => n.kind === 'section' ? `[${n.title}: ${show(n.children)}]` : `${n.type}:${n.id}`).join(', ');

(async () => {
  console.log('Data folder: ' + DATA);
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'first_run.js')], { env, stdio: 'ignore' });
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 100 && !log.includes('is running'); i++) await new Promise(r => setTimeout(r, 200));
  try {
    const admin = client();
    await admin.post('/api/account/login', { ident: 'admin@foodcatalysts.local', password: 'Admin@12345' });
    const C = (await admin.post('/api/admin/store/courses', { title: 'Chapter Test Course' })).id;
    await admin.post(`/api/admin/store/courses/${C}`, { title: 'Chapter Test Course', slug: 'chapter-test-course', kind: 'materials', price: '499', active: true });
    const S = `/api/admin/store/courses/${C}`;
    const course = () => admin.get(S);

    // 1. chapters and sub-chapters
    check('empty chapter name refused', (await admin.post(`${S}/sections`, { title: ' ' })).status === 400);
    const ch1 = (await admin.post(`${S}/sections`, { title: 'FSS Act' })).id;
    const ch2 = (await admin.post(`${S}/sections`, { title: 'Food Microbiology' })).id;
    const sub = await admin.post(`${S}/sections`, { title: 'Definitions', parent_id: ch1 });
    check('chapter and sub-chapter made', ch1 && ch2 && sub.id, JSON.stringify(sub));
    check('a sub-chapter cannot hold another sub-chapter', (await admin.post(`${S}/sections`, { title: 'Too deep', parent_id: sub.id })).status === 400);
    const other = (await admin.post('/api/admin/store/courses', { title: 'Other course' })).id;
    check('a chapter of another course is refused as parent', (await admin.post(`${S}/sections`, { title: 'x', parent_id: (await admin.post(`/api/admin/store/courses/${other}/sections`, { title: 'Other ch' })).id })).status === 404);
    let m = await course();
    check('sections listed with numbers 1, 1.1, 2', m.sections.map(s => s.no + ' ' + s.title).join('|') === '1 FSS Act|1.1 Definitions|2 Food Microbiology', JSON.stringify(m.sections));

    // 2. upload a PDF into the sub-chapter, a test into chapter 1, an existing book at the top
    const pdf = fs.readdirSync(path.join(ROOT, 'starter-books')).find(f => f.endsWith('.pdf'));
    const fd = new FormData();
    fd.set('title', 'Definitions notes'); fd.set('product_id', String(C)); fd.set('section_id', String(sub.id));
    fd.set('pdf', await fs.openAsBlob(path.join(ROOT, 'starter-books', pdf), { type: 'application/pdf' }), 'defs.pdf');
    const B = (await admin.post('/api/admin/books', fd)).id;
    const tf = new FormData();
    tf.set('title', 'FSS Act chapter test'); tf.set('course_id', String(C)); tf.set('section_id', String(ch1)); tf.set('published', 'yes');
    tf.set('duration', '10'); tf.set('marks', '0.5'); tf.set('neg', '0'); tf.set('free', 'no');
    tf.set('text', '1. Which section of the FSS Act deals with the powers of the Food Safety Officer?\nA. Section 29\nB. Section 30\nC. Section 38\nD. Section 42\nAnswer: C\n');
    const T = (await admin.post('/api/admin/tests/import', tf)).testId;
    const starter = (await admin.get('/api/admin/books')).books.find(b => b.id !== B);
    await admin.post(`${S}/item`, { item_type: 'book', item_id: starter.id, on: true });
    m = await course();
    check('uploads land in the chosen chapter / sub-chapter', show(m.tree) === `[FSS Act: [Definitions: book:${B}], test:${T}], [Food Microbiology: ], book:${starter.id}`, show(m.tree));
    check('plan (flat) follows the chapters and carries the chapter name', m.plan.map(x => x.chapter).join('|') === '1.1 Definitions|1 FSS Act|', JSON.stringify(m.plan.map(x => x.chapter)));

    // 3. rearrange: chapter 2 first, the loose book into chapter 2, the test to the top
    const tree = [{ kind: 'section', id: ch2, children: [{ type: 'book', id: starter.id }] }, { type: 'test', id: T },
      { kind: 'section', id: ch1, children: [{ kind: 'section', id: sub.id, children: [{ type: 'book', id: B }] }] }];
    check('save plan', (await admin.post(`${S}/plan`, { tree })).ok);
    m = await course();
    check('new order and places stored', show(m.tree) === `[Food Microbiology: book:${starter.id}], test:${T}, [FSS Act: [Definitions: book:${B}]]`, show(m.tree));
    check('numbers follow the new order', m.sections.map(s => s.no + ' ' + s.title).join('|') === '1 Food Microbiology|2 FSS Act|2.1 Definitions');
    const deep = [{ kind: 'section', id: ch1, children: [{ kind: 'section', id: ch2, children: [{ kind: 'section', id: sub.id, children: [] }] }] }];
    check('plan with a sub-chapter inside a sub-chapter refused', (await admin.post(`${S}/plan`, { tree: deep })).status === 400);
    check('…and nothing changed (rolled back)', show((await course()).tree) === show(m.tree));
    check('plan with a chapter of another course refused', (await admin.post(`${S}/plan`, { tree: [{ kind: 'section', id: 99999, children: [] }] })).status === 400);

    // 4. rename and note
    check('rename + note', (await admin.post(`${S}/sections/${ch1}`, { title: 'FSS Act, 2006', note: 'Expected in January 2027' })).ok);
    m = await course();
    check('rename stored', m.sections.find(s => s.id === ch1).title === 'FSS Act, 2006' && m.sections.find(s => s.id === ch1).note === 'Expected in January 2027');
    // the older products editor must keep chapters when it re-saves the items
    const prod = (await admin.get('/api/admin/products')).products.find(p => p.id === C);
    const resave = await admin.post('/api/admin/products', { id: C, title: prod.title, price_rupees: '499', active: true, items: prod.items });
    check('old products editor keeps the chapter of each item', resave.id === C && show((await course()).tree) === show(m.tree), JSON.stringify(resave) + ' ' + show((await course()).tree));

    // 5. a third chapter left empty, then the student view
    const ch3 = (await admin.post(`${S}/sections`, { title: 'Food Additives' })).id;
    await admin.post(`${S}/sections/${ch3}`, { note: 'Coming in February' });
    const st = client();
    await st.post('/api/account/email-otp/send', { email: 'chapter@example.com' });
    await st.post('/api/account/email-otp/verify', { email: 'chapter@example.com', code: '123456', mode: 'signup', name: 'Chapter Student', password: 'ChapterPass123!' });
    await admin.post(`${S}/grant`, { email: 'chapter@example.com' });
    const me = await st.get(`/api/me/course/${C}`);
    check('student gets the chapter tree', Array.isArray(me.tree) && me.tree.filter(n => n.section).map(n => n.section.no + ' ' + n.section.title).join('|') === '1 Food Microbiology|2 FSS Act, 2006|3 Food Additives', JSON.stringify(me.tree));
    const ch3n = me.tree.find(n => n.section && n.section.id === ch3);
    check('empty chapter is there with its note (student page shows "uploaded soon")', ch3n && !ch3n.children.length && ch3n.section.note === 'Coming in February');
    check('tree items point into the items list in order', JSON.stringify(me.tree).match(/"i":\d+/g).join() === '"i":0,"i":1,"i":2' && me.items.length === 3);
    check('items carry their chapter', me.items[2].chapter === '2.1 Definitions' && me.items[1].chapter === '', JSON.stringify(me.items.map(x => x.chapter)));
    const dash = await st.get('/api/me/dashboard');
    check('dashboard course path counts all items', dash.paths.some(p => p.id === C && p.total === 3));
    const mc = await st.req('GET', `/my-course?c=${C}`);
    check('My course page loads (new script)', mc.status === 200 && /my-course\.js\?v=\d+/.test(await mc.text()));

    // 5b. "My Courses" page (its name is a setting)
    const mine = await st.get('/api/me/courses');
    const mc1 = (mine.courses || []).find(c => c.id === C);
    check('My Courses API lists the course with chapters, counts, progress and next step', mc1 && mc1.chapters === 3 && mc1.total === 3 && mc1.counts.book === 2 && mc1.counts.test === 1
      && mc1.next && mc1.url === `/my-course?c=${C}` && mine.label === 'My Courses', JSON.stringify(mc1));
    const mcp = await (await st.req('GET', '/my-courses')).text();
    check('My Courses page loads and is highlighted in the menu', /<a href="\/my-courses" class="on">My Courses<\/a>/.test(mcp) && mcp.includes('/js/my-courses.js'));
    check('the course page highlights My Courses too', /<a href="\/my-courses" class="on">/.test(await (await st.req('GET', `/my-course?c=${C}`)).text()));
    check('rename the page in Settings', (await admin.post('/api/admin/store/settings', { values: { courses_menu_label: 'My Batches' } })).ok);
    check('menu and API use the new name', /<a href="\/my-courses" class="on">My Batches<\/a>/.test(await (await st.req('GET', '/my-courses')).text())
      && (await st.get(`/api/me/course/${C}`)).label === 'My Batches' && (await st.get('/api/me/dashboard')).coursesLabel === 'My Batches');
    await admin.post('/api/admin/store/settings', { values: { courses_menu_label: '' } });
    check('empty name falls back to "My Courses"', (await st.get('/api/me/courses')).label === 'My Courses');

    // 6. public page: chapters in the plan, honest "still being uploaded: 1 chapter" in the price box
    const page = await (await client().req('GET', '/p/chapter-test-course')).text();
    check('public page lists the chapters', page.includes('Chapter 1') && page.includes('Food Microbiology') && page.includes('Definitions') && page.includes('3 chapters'));
    check('price box says 1 chapter is still being uploaded', /Still being uploaded: 1 chapter\b/.test(page), (page.match(/ready-note[^<]*<b>[^<]*<\/b>[^<]*/) || [''])[0]);

    // 7. delete: keep items, then remove items
    let r = await admin.post(`${S}/sections/${ch1}/delete`, { keep_items: true });
    m = await course();
    check('delete chapter, keep items → items move up, sub-chapter gone', r.ok && show(m.tree) === `[Food Microbiology: book:${starter.id}], test:${T}, [Food Additives: ], book:${B}`, show(m.tree));
    check('the deleted chapter is really gone', !m.sections.some(s => s.id === ch1 || s.id === sub.id));
    r = await admin.post(`${S}/sections/${ch2}/delete`, { keep_items: false });
    m = await course();
    check('delete chapter with items → items taken out of the course', r.ok && !m.plan.some(x => x.type === 'book' && x.id === starter.id), r.message);
    check('…but the book is still in the library', (await admin.get('/api/admin/books')).books.some(b => b.id === starter.id));
    check('deleting a missing chapter → 404', (await admin.post(`${S}/sections/${ch2}/delete`, {})).status === 404);
    // "add existing" straight into a chapter
    await admin.post(`${S}/item`, { item_type: 'book', item_id: starter.id, on: true, section_id: ch3 });
    check('add existing with section_id goes into that chapter', show((await course()).tree).includes(`[Food Additives: book:${starter.id}]`), show((await course()).tree));
    await admin.post(`${S}/item`, { item_type: 'book', item_id: starter.id, on: false });
    check('student lost the removed book from this course', (await st.get(`/api/me/course/${C}`)).items.every(x => !(x.type === 'book' && x.id === starter.id)));

    // 8. deleting the course (no buyers) deletes its chapters
    const D = (await admin.post('/api/admin/store/courses', { title: 'Throwaway' })).id;
    await admin.post(`/api/admin/store/courses/${D}/sections`, { title: 'Ch' });
    const del = await admin.post(`/api/admin/store/courses/${D}/delete`, {});
    check('course with chapters deletes cleanly', del.ok && del.deleted, JSON.stringify(del));
  } catch (e) { fail++; console.log('ERROR', e); console.log(log.slice(-2000)); }
  finally {
    srv.kill();
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exitCode = fail ? 1 : 0;
  }
})();
