// End-to-end test of Admin → Courses on a FRESH install (empty data folder).
//   node tests/courses.test.js            (uses a temporary data folder and port 3917)
// Creates a course, uploads a PDF into it, gives it to a student who signs up by email,
// opens a book page and checks the watermark, then imports the CSV and Excel question templates into the course.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-test-'));
const PORT = process.env.TEST_PORT || 3917;
const BASE = `http://localhost:${PORT}`;
const OUT = process.env.TEST_OUT || DATA;   // watermarked page image is saved here
const env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), NODE_ENV: 'test', RAZORPAY_KEY_ID: '', SMS_PROVIDER: '', STORAGE_PROVIDER: 'local', R2_ACCOUNT_ID: '', R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '', R2_MEDIA_BUCKET: '' };

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  → ' + extra : '')); } };

// a tiny browser: keeps cookies per "person"
function client() {
  const jar = {};
  const cookie = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  const keep = res => { for (const c of res.headers.getSetCookie ? res.headers.getSetCookie() : []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); } };
  async function req(method, url, body, headers = {}) {
    const h = { cookie: cookie(), ...headers };
    let b = body;
    if (body && !(body instanceof FormData)) { h['content-type'] = 'application/json'; b = JSON.stringify(body); }
    const res = await fetch(BASE + url, { method, headers: h, body: b });
    keep(res);
    return res;
  }
  const json = async (method, url, body) => { const r = await req(method, url, body); let d = {}; try { d = await r.json(); } catch (_) {} return { status: r.status, ...d }; };
  return { req, json, get: u => json('GET', u), post: (u, b) => json('POST', u, b) };
}

(async () => {
  console.log('Data folder: ' + DATA);
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'first_run.js')], { env, stdio: 'ignore' });
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 100 && !log.includes('is running'); i++) await new Promise(r => setTimeout(r, 200));
  try {
    const admin = client();
    const lg = await admin.post('/api/account/login', { ident: 'admin@foodcatalysts.local', password: 'Admin@12345' });
    check('admin logs in', lg.user && lg.user.role === 'admin', JSON.stringify(lg));
    const html = await (await admin.req('GET', '/admin')).text();
    check('admin page loads the Courses script and tab', html.includes('/js/admin-courses.js') && html.includes('data-tab="courses"'));

    // 1. Courses list and create
    const list = await admin.get('/api/admin/store/courses');
    check('courses list returns the starting catalogue', Array.isArray(list.courses) && list.courses.length > 5, String(list.courses && list.courses.length));
    const starter = (await admin.get('/api/admin/books')).books;
    check('starter book titles have a proper dash, no garbled characters', starter.length === 3 && starter.every(b => b.title.includes('–') && !/ΓÇ|┬/.test(b.title)), starter.map(b => b.title).join(' | '));    const one = list.courses.find(c => c.books > 0);
    check('course cards carry counts (books/videos/tests/courses)', one && ['books', 'videos', 'tests', 'courses'].every(k => typeof one[k] === 'number'));
    check('empty title is refused', (await admin.post('/api/admin/store/courses', { title: '' })).status === 400);
    const cr = await admin.post('/api/admin/store/courses', { title: 'Test Course: Unit 5 Notes & Mocks' });
    check('create course from a title only', cr.ok && cr.id, JSON.stringify(cr));
    check('slug made from the title', cr.slug === 'test-course-unit-5-notes-mocks', cr.slug);
    const cr2 = await admin.post('/api/admin/store/courses', { title: 'Test Course: Unit 5 Notes & Mocks' });
    check('same title gets a different slug', cr2.slug === 'test-course-unit-5-notes-mocks-2', cr2.slug);
    const C = cr.id;

    // 2. details
    const sv = await admin.post(`/api/admin/store/courses/${C}`, { title: 'Unit 5 Test Course', slug: 'unit-5-test-course', kind: 'materials', tagline: 'Notes and mocks for Unit 5',
      body_md: '## About\nEverything for **Unit 5**.', features_md: 'Unit 5 book\n2 mocks', mrp: '1,999', price: '999', validity_days: '365', badge: 'New', color: '#1E9E6A', active: true });
    check('save details', sv.ok, JSON.stringify(sv));
    let m = await admin.get(`/api/admin/store/courses/${C}`);
    check('details stored (price, MRP, validity, on sale)', m.course.price_paise === 99900 && m.course.mrp_paise === 199900 && m.course.validity_days === 365 && m.course.active === 1, JSON.stringify(m.course));
    const page = await admin.req('GET', '/p/unit-5-test-course');
    check('public course page shows', page.status === 200 && (await page.text()).includes('Unit 5 Test Course'));

    // 3. upload a PDF straight into the course
    const pdfName = fs.readdirSync(path.join(ROOT, 'starter-books')).find(f => f.endsWith('.pdf'));
    const fd = new FormData();
    fd.set('title', 'Unit 5 Book (test upload)'); fd.set('product_id', String(C));
    fd.set('pdf', await fs.openAsBlob(path.join(ROOT, 'starter-books', pdfName), { type: 'application/pdf' }), 'unit5.pdf');
    const up = await admin.post('/api/admin/books', fd);
    check('PDF uploaded', up.id && up.pages > 0, JSON.stringify(up));
    const B = up.id;
    m = await admin.get(`/api/admin/store/courses/${C}`);
    check('book is linked to the course', m.books.find(b => b.id === B && b.in));

    // add existing / remove
    const other = m.books.find(b => !b.in);
    await admin.post(`/api/admin/store/courses/${C}/item`, { item_type: 'book', item_id: other.id, on: true });
    m = await admin.get(`/api/admin/store/courses/${C}`);
    check('add existing book', m.books.find(b => b.id === other.id).in);
    await admin.post(`/api/admin/store/courses/${C}/item`, { item_type: 'book', item_id: other.id, on: false });
    m = await admin.get(`/api/admin/store/courses/${C}`);
    check('remove book', !m.books.find(b => b.id === other.id).in);

    // club courses
    const child = m.courses.find(x => !x.blocked);
    await admin.post(`/api/admin/store/courses/${C}/include`, { child_id: child.id, on: true });
    check('cannot make a loop (child includes parent)', (await admin.post(`/api/admin/store/courses/${child.id}/include`, { child_id: C, on: true })).status === 400);
    await admin.post(`/api/admin/store/courses/${C}/include`, { child_id: child.id, on: false });

    // 4. give it to a student by phone number
    const EMAIL = 'kavya@example.com';
    check('grant requires a student email', (await admin.post(`/api/admin/store/courses/${C}/grant`, {})).status === 400);
    const st = client();
    const sent = await st.post('/api/account/email-otp/send', { email: EMAIL });
    check('email code sent (test mode)', sent.sent, JSON.stringify(sent));
    const v = await st.post('/api/account/email-otp/verify', { email: EMAIL, code: '123456', mode: 'signup', name: 'Test Student Kavya', password: 'KavyaPass123!' });
    check('student signs up with email', v.user && v.user.email === EMAIL, JSON.stringify(v));
    const g = await admin.post(`/api/admin/store/courses/${C}/grant`, { email: EMAIL });
    check('grant gives the existing student the course', g.ok && !g.created && g.user.id === v.user.id, JSON.stringify(g));
    const g2 = await admin.post(`/api/admin/store/courses/${C}/grant`, { email: EMAIL });
    check('second grant to the same email is a no-op', g2.ok && !g2.created);
    m = await admin.get(`/api/admin/store/courses/${C}`);
    check('student listed once under the course', m.students.filter(s => s.id === g.user.id).length === 1);
    const pv = await admin.req('GET', `/api/admin/store/books/${B}/preview?user=${g.user.id}&page=1`);
    check('admin watermark preview renders', pv.status === 200 && pv.headers.get('content-type') === 'image/jpeg');

    // 5. Open the book as the signed-in student
    check('student is signed in after email verification', v.user && v.user.id === g.user.id, JSON.stringify(v));
    const lib = await st.get('/api/account/library');
    check('book is in the student\'s library', lib.books && lib.books.some(b => b.id === B), JSON.stringify(lib.books));
    const bk = await st.get(`/api/book/${B}`);
    check('book opens for the student', bk.book && bk.user.name === 'Test Student Kavya', JSON.stringify(bk));
    const img = await st.req('GET', `/api/book/${B}/page/1`, null, { 'x-fc-viewer': '1' });
    const buf = Buffer.from(await img.arrayBuffer());
    check('page 1 comes as a JPEG image', img.status === 200 && buf[0] === 0xff && buf[1] === 0xd8, String(img.status));
    fs.mkdirSync(OUT, { recursive: true });
    const imgFile = path.join(OUT, 'watermark_student_page1.jpg');
    fs.writeFileSync(imgFile, buf);   // open it: the student's name, masked phone and ID must be on the page
    const ev = await admin.get(`/api/admin/trace?book=${B}&page=1`);
    check('leak trace shows the student opened page 1', ev.views && ev.views.some(x => x.user_id === g.user.id));
    const other2 = (await admin.get('/api/admin/books')).books.find(b => b.id !== B && !m.books.find(x => x.id === b.id && x.in));
    const deny = await st.req('GET', `/api/book/${other2.id}`);
    check('student cannot open a book outside the course', deny.status === 403, String(deny.status));

    // 6. question templates: download and import into the course
    const x = await admin.req('GET', '/api/admin/question-template.xlsx');
    const xbuf = Buffer.from(await x.arrayBuffer());
    check('Excel template downloads', x.status === 200 && xbuf.slice(0, 2).toString() === 'PK' && /Food_Catalysts_Question_Template\.xlsx/.test(x.headers.get('content-disposition')));
    const c = await admin.req('GET', '/api/admin/question-template.csv');
    const ctext = await c.text();
    check('CSV template downloads with the owner\'s columns', c.status === 200 && ctext.includes('Section,Topic,Question,Option A,Option B,Option C,Option D,Option E,Answer,Marks,Negative,Explanation,Source,Difficulty'));
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(xbuf);
    check('Excel template has sheets How to fill, Test, Questions', wb.worksheets.map(w => w.name).join('|') === 'How to fill|Test|Questions');
    check('Excel template has 3 sample rows', wb.getWorksheet('Questions').rowCount === 4);

    const imp = async (file, name, type, extra = {}) => {
      const f = new FormData();
      for (const [k, val] of Object.entries({ course_id: String(C), published: 'yes', ...extra })) f.set(k, val);
      f.set('file', new Blob([file], { type }), name);
      return admin.post('/api/admin/tests/import', f);
    };
    const t1 = await imp(fs.readFileSync(path.join(ROOT, 'templates', 'Food_Catalysts_Question_Template.xlsx')), 'Food_Catalysts_Question_Template.xlsx', 'application/octet-stream');
    check('Excel template imports (3 questions, 3 sections)', t1.questions === 3 && t1.sections === 3, JSON.stringify(t1));
    const t2 = await imp(fs.readFileSync(path.join(ROOT, 'templates', 'Food_Catalysts_Question_Template.csv')), 'Food_Catalysts_Question_Template.csv', 'text/csv',
      { title: 'CSV template test', kind: 'mock', duration: '120', marks: '0.5', neg: '0', free: 'no' });
    check('CSV template imports (3 questions)', t2.questions === 3, JSON.stringify(t2));
    // the other spellings: unit, option_a, Correct answer, lower case, answer as text
    const alt = 'unit,TOPIC,question,option_a,option_b,option_c,option_d,Correct answer,difficulty,source\r\n' +
      'Food Laws,Licensing,"Which form is used to apply for an FSSAI registration?",Form A,Form B,Form C,Form D,A,Easy,FSS (Licensing and Registration) Regulations 2011\r\n' +
      'Nutrition,Vitamins,"Deficiency of vitamin C causes",Rickets,Scurvy,Beriberi,Pellagra,Scurvy,Easy,\r\n';
    const t3 = await imp(Buffer.from(alt), 'alt.csv', 'text/csv', { title: 'Alt columns', kind: 'subject', duration: '30', marks: '1', neg: '0' });
    check('importer accepts unit / option_a / Correct answer / answer as text', t3.questions === 2 && t3.sections === 2, JSON.stringify(t3));
    const bad = await imp(Buffer.from('Question,Option A,Option B,Answer\r\nQ?,x,y,C\r\n'), 'bad.csv', 'text/csv', { title: 'Bad' });
    check('answer pointing to an empty option is refused with the row number', bad.status === 400 && /Row 2/.test(bad.error), JSON.stringify(bad));

    const { DatabaseSync } = require('node:sqlite');
    const sdb = new DatabaseSync(path.join(DATA, 'platform.db'), { readOnly: true });
    const q1 = sdb.prepare('SELECT topic,source,difficulty,answer,marks,neg FROM questions WHERE test_id=? ORDER BY ord').all(t1.testId);
    check('topic, source and difficulty are stored', q1[0].topic === 'FSS Act 2006: officers' && q1[0].source === 'FSS Act, 2006' && q1[2].difficulty === 'Medium', JSON.stringify(q1[0]));
    const t1row = sdb.prepare('SELECT title,marks_per_q,neg_mark,duration_min FROM tests WHERE id=?').get(t1.testId);
    check('Excel Test sheet settings used (TN MRB pattern ½ mark, no negative, 120 min)', t1row.marks_per_q === 0.5 && t1row.neg_mark === 0 && t1row.duration_min === 120, JSON.stringify(t1row));
    const q3 = sdb.prepare('SELECT answer,topic FROM questions WHERE test_id=? ORDER BY ord').all(t3.testId);
    check('"Scurvy" as the answer is read as B', q3[1].answer === 'B', JSON.stringify(q3));
    const sampleOk = sdb.prepare("SELECT COUNT(*) c FROM tests WHERE title LIKE '%Meghalaya%'").get().c;
    check('first_run sample test still imports with the new importer', sampleOk === 1);
    sdb.close();

    m = await admin.get(`/api/admin/store/courses/${C}`);
    check('all three tests are linked to the course', [t1, t2, t3].every(t => m.tests.find(x => x.id === t.testId && x.in)));
    // course plan: default order = order added (book, then 3 tests); put a mock first, then the book, then the rest
    m = await admin.get(`/api/admin/store/courses/${C}`);
    check('plan lists items in the order they were added', m.plan.map(x => x.type + x.id).join() === ['book' + B, 'test' + t1.testId, 'test' + t2.testId, 'test' + t3.testId].join(), JSON.stringify(m.plan.map(x => x.type + x.id)));
    const wanted = [{ type: 'test', id: t3.testId }, { type: 'book', id: B }, { type: 'test', id: t1.testId }, { type: 'test', id: t2.testId }];
    check('save a new order', (await admin.post(`/api/admin/store/courses/${C}/order`, { items: wanted })).ok);
    m = await admin.get(`/api/admin/store/courses/${C}`);
    check('admin sees the new order', m.plan.map(x => x.type + x.id).join() === wanted.map(x => x.type + x.id).join());
    const mc = await st.get(`/api/me/course/${C}`);
    check('student course page has the same order', mc.items && mc.items.map(x => x.type + x.id).join() === wanted.map(x => x.type + x.id).join(), JSON.stringify(mc));
    check('book in the plan is already marked as read, mocks are not', mc.items[1].done === true && mc.items[0].done === false);
    check('book link carries the way back to the course page', mc.items[1].url === `/viewer?b=${B}&back=${encodeURIComponent('/my-course?c=' + C)}`, mc.items[1].url);
    check('other courses stay private', (await st.get(`/api/me/course/${child.id}`)).status === 404);
    const dash = await st.get('/api/me/dashboard');
    check('dashboard Open goes to the course page', (dash.products.find(x => x.id === C) || {}).hasPlan === true);
    check('my-course page is served', (await st.req('GET', `/my-course?c=${C}`)).status === 200);
    const pub = await (await st.req('GET', '/p/unit-5-test-course')).text();
    check('public page shows the course plan in order', pub.includes('Course plan') && pub.indexOf('Alt columns') < pub.indexOf('Unit 5 Book (test upload)'));
    const vh = await (await st.req('GET', `/viewer?b=${B}`)).text();
    check('reader has a Close link that works without scripts', /<a [^>]*id="close"[^>]*href="\/library"/.test(vh));
    const fdv = new FormData(); fdv.set('title', 'Link test'); fdv.set('vdo_id', 'abc123'); fdv.set('course_id', String(C));
    const vd = await admin.post('/api/admin/videos', fdv);
    m = await admin.get(`/api/admin/store/courses/${C}`);
    check('video added to a course goes to the end of the plan', m.plan[m.plan.length - 1].type === 'video' && m.plan[m.plan.length - 1].id === Number(vd.id), JSON.stringify(vd));

    const tl = await st.get('/api/exam/tests');
    check('student can take the course tests', [t1, t2, t3].every(t => (tl.tests.find(x => x.id === t.testId) || {}).access === true));
    // a mock test opened from the course keeps the way back to the course, through instructions → exam → result
    const plan2 = (await st.get(`/api/me/course/${C}`)).items;
    const firstTest = plan2.find(x => x.type === 'test');
    check('course test link carries the course', firstTest.url === `/instructions?t=${firstTest.id}&c=${C}`, firstTest.url);
    const ih = await (await st.req('GET', firstTest.url)).text();
    check('instructions page has the Back link, side panel and course path script', ih.includes('id="backlink"') && ih.includes('id="side"') && ih.includes('/js/course-path.js'));
    const sa = await st.post(`/api/exam/tests/${firstTest.id}/start`, { course_id: C });
    check('test started from the course', sa.attemptId, JSON.stringify(sa));
    check('submit the test', (await st.post(`/api/exam/attempts/${sa.attemptId}/submit`, {})).status !== 400);
    const rs = await st.get(`/api/exam/attempts/${sa.attemptId}/result`);
    check('result remembers the course (way back + next step)', rs.attempt && rs.attempt.courseId === C && rs.attempt.testId === firstTest.id, JSON.stringify(rs.attempt));
    const rh = await (await st.req('GET', `/result?a=${sa.attemptId}`)).text();
    check('result page has the Back link, side panel and Next step box', rh.includes('id="backlink"') && rh.includes('id="side"') && rh.includes('id="nextbar"') && rh.includes('/js/course-path.js'));
    check('from a course, the menu highlights My Courses (not My Mock Tests)', /<a href="\/my-courses" class="on">/.test(rh) && /<a href="\/my-courses" class="on">/.test(ih));
    check('the finished test is ticked in the course plan', (await st.get(`/api/me/course/${C}`)).items.find(x => x.type === 'test' && x.id === firstTest.id).done === true);
    const sb = await st.post(`/api/exam/tests/${t2.testId}/start`, { course_id: child.id });
    const rb = await st.get(`/api/exam/attempts/${sb.attemptId}/result`).catch(() => ({}));
    check('a course the student does not have, or that does not contain the test, is not remembered', (await st.post(`/api/exam/attempts/${sb.attemptId}/submit`, {})) && (await st.get(`/api/exam/attempts/${sb.attemptId}/result`)).attempt.courseId === null, JSON.stringify(rb));
    // dashboard: course path card with the next step, and course-aware links
    const db2 = await st.get('/api/me/dashboard');
    const path1 = (db2.paths || []).find(x => x.id === C);
    check('dashboard shows the course path with progress and the next step', !!(path1 && path1.total === plan2.length && path1.done >= 2 && path1.next
      && (path1.next.url.includes(`c=${C}`) || path1.next.url.includes(encodeURIComponent('/my-course?c=' + C)))), JSON.stringify(path1));
    check('dashboard "Take mock" keeps the course when the mock is a course step', !db2.nextMock || !plan2.some(x => x.type === 'test' && x.id === db2.nextMock.id) || db2.nextMock.url === `/instructions?t=${db2.nextMock.id}&c=${C}`, JSON.stringify(db2.nextMock));
    check('dashboard "Resume" keeps the course for a course book', !db2.resume || db2.resume.kind !== 'book' || db2.resume.url.includes(encodeURIComponent('/my-course?c=' + C)), JSON.stringify(db2.resume));
    const sc = await st.post(`/api/exam/tests/${t3.testId}/start`, {});
    await st.post(`/api/exam/attempts/${sc.attemptId}/submit`, {});
    check('a test opened outside a course has no course path', (await st.get(`/api/exam/attempts/${sc.attemptId}/result`)).attempt.courseId === null);
    check('…and its pages keep My Mock Tests highlighted', /<a href="\/tests" class="on">/.test(await (await st.req('GET', `/result?a=${sc.attemptId}`)).text()) && /<a href="\/tests" class="on">/.test(await (await st.req('GET', `/instructions?t=${t3.testId}`)).text()));

    const cl = await admin.get('/api/admin/store/courses');
    const card = cl.courses.find(x => x.id === C);
    check('course card counts: 1 book, 3 tests, 1 student', card.books === 1 && card.tests === 3 && card.students === 1, JSON.stringify(card));

    // the old Products editor (POST /api/admin/products) keeps the course plan order; a new item goes last
    const planBefore = (await admin.get(`/api/admin/store/courses/${C}`)).plan.map(x => x.type + x.id);
    const cur = (await admin.get('/api/admin/products')).products.find(p => p.id === C);
    const extraBook = (await admin.get('/api/admin/books')).books.find(b => !cur.items.some(i => i.item_type === 'book' && i.item_id === b.id));
    const oldItems = [...cur.items].reverse().concat([{ item_type: 'book', item_id: extraBook.id }]);
    const op = await admin.post('/api/admin/products', { id: C, title: 'Unit 5 Test Course', description: 'x', price_rupees: '999', validity_days: '365', items: oldItems });
    check('old products editor saves', op.id === C, JSON.stringify(op));
    const planAfter = (await admin.get(`/api/admin/store/courses/${C}`)).plan.map(x => x.type + x.id);
    check('old products editor keeps the plan order, new book at the end', planAfter.join() === planBefore.concat(['book' + extraBook.id]).join(), planBefore.join() + ' → ' + planAfter.join());

    // a real video file uploaded into the course: ffmpeg makes encrypted HLS, the student can play it
    const FF = require('ffmpeg-static');
    const mp4 = path.join(DATA, 'class.mp4');
    execFileSync(FF, ['-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=24:duration=8', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=8',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', mp4], { stdio: 'ignore' });
    const fdu = new FormData(); fdu.set('title', 'Unit 5 Class 1 (real upload)'); fdu.set('course_id', String(C));
    fdu.set('video', await fs.openAsBlob(mp4, { type: 'video/mp4' }), 'class.mp4');
    const vu = await admin.post('/api/admin/videos', fdu);
    check('video file accepted and processing', vu.id && vu.status === 'processing', JSON.stringify(vu));
    let vrow;
    for (let i = 0; i < 150; i++) { vrow = (await admin.get('/api/admin/videos')).videos.find(x => x.id === Number(vu.id)); if (vrow.status !== 'processing') break; await new Promise(r => setTimeout(r, 400)); }
    check('ffmpeg turns it into HLS (status ready, duration 8 s)', vrow.status === 'ready' && vrow.duration_s === 8, JSON.stringify(vrow));
    const vdir = path.join(DATA, 'videos', String(vu.id));
    const vfiles = fs.readdirSync(vdir);
    const quality = vfiles.find(f => /^q\d{2,4}$/.test(f));
    const qfiles = quality ? fs.readdirSync(path.join(vdir, quality)) : [];
    check('adaptive encrypted pieces and key made; original MP4 removed', vfiles.includes('index.m3u8') && quality && qfiles.includes('enc.key') && qfiles.some(f => /^seg\d+\.ts$/.test(f)) && !fs.readdirSync(path.join(DATA, 'videos')).some(f => f.endsWith('.mp4')), `${vfiles.join()}, ${qfiles.join()}`);
    m = await admin.get(`/api/admin/store/courses/${C}`);
    check('uploaded video goes to the end of the plan', m.plan[m.plan.length - 1].type === 'video' && m.plan[m.plan.length - 1].id === Number(vu.id));
    const mcv = (await st.get(`/api/me/course/${C}`)).items.find(x => x.type === 'video' && x.id === Number(vu.id));
    check('course video link carries the course (for the side panel and Back)', mcv && mcv.url === `/watch?v=${vu.id}&c=${C}` && mcv.note === 'under 1 min', JSON.stringify(mcv));
    const wh = await (await st.req('GET', `/watch?v=${vu.id}&c=${C}`)).text();
    check('video page has the full-screen button, Back link and side panel', wh.includes('id="fsbtn"') && wh.includes('id="backlink"') && wh.includes('id="side"') && wh.includes('nofullscreen'));
    const fetchHdr = { 'sec-fetch-dest': 'empty' };
    const vinfo = await st.get(`/api/video/${vu.id}`);
    check('student can open the uploaded video', vinfo.source === 'hls' && vinfo.viewer && vinfo.viewer.id === g.user.id, JSON.stringify(vinfo));
    const master = await (await st.req('GET', `/api/video/${vu.id}/index.m3u8`, null, fetchHdr)).text();
    check('master playlist offers the adaptive rendition', master.includes(`/api/video/${vu.id}/hls/${quality}/index.m3u8`), master.slice(0, 300));
    const pl = await (await st.req('GET', `/api/video/${vu.id}/hls/${quality}/index.m3u8`, null, fetchHdr)).text();
    check('playlist is encrypted (AES-128) and points to the key and pieces through the site', pl.includes('METHOD=AES-128') && pl.includes(`URI="/api/video/${vu.id}/hls/${quality}/key"`) && pl.includes(`/api/video/${vu.id}/hls/${quality}/seg/seg`), pl.slice(0, 300));
    const seg = pl.split('\n').find(l => l.startsWith('/api/video/'));
    const kr = await st.req('GET', `/api/video/${vu.id}/hls/${quality}/key`, null, fetchHdr);
    const sr = await st.req('GET', seg, null, fetchHdr);
    const kbuf = Buffer.from(await kr.arrayBuffer()), sbuf = Buffer.from(await sr.arrayBuffer());
    check('key (16 bytes) and first piece download for the student', kr.status === 200 && kbuf.length === 16 && sr.status === 200 && sbuf.length > 1000);
    check('piece is really encrypted (no MPEG-TS sync byte)', sbuf[0] !== 0x47 || sbuf[188] !== 0x47);
    const dec = require('crypto').createDecipheriv('aes-128-cbc', kbuf, Buffer.from((pl.match(/IV=0x([0-9a-fA-F]{32})/) || [])[1] || '', 'hex'));
    const plain = Buffer.concat([dec.update(sbuf), dec.final()]);
    check('piece decrypts with the key into a real video stream', plain[0] === 0x47 && plain[188] === 0x47);
    check('opening the playlist as a page is blocked', (await st.req('GET', `/api/video/${vu.id}/index.m3u8`, null, { 'sec-fetch-dest': 'document' })).status === 403);
    const outsider = client();
    await outsider.post('/api/account/email-otp/send', { email: 'outsider@example.com' });
    const ov = await outsider.post('/api/account/email-otp/verify', { email: 'outsider@example.com', code: '123456', mode: 'signup', name: 'Outsider', password: 'OutsiderPass123!' });
    const ok403 = (await outsider.req('GET', `/api/video/${vu.id}/hls/${quality}/key`, null, fetchHdr)).status;
    check('a student without the course cannot watch it', ov.user && ok403 === 403, 'login: ' + JSON.stringify(ov) + ' key status: ' + ok403);

    // non-admins are kept out
    check('students cannot use the course API', (await st.get('/api/admin/store/courses')).status === 403);
    console.log(`\nWatermarked page saved: ${imgFile}`);
  } catch (e) { fail++; console.log('ERROR', e); console.log(log.slice(-2000)); }
  finally {
    srv.kill();
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exitCode = fail ? 1 : 0;
  }
})();
