// Free 30-day quiz: "Add materials" after the live quiz ends (MCQs, video, PDF), on a FRESH install.
//   node tests/quiz.test.js        (temporary data folder, port 3915; your data/ is never touched)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-quiz-'));
const PORT = 3915, BASE = `http://localhost:${PORT}`;
// the live quiz "started" 5 minutes ago today, so today's day is live right now
const ist = new Date(Date.now() + 19800000), pad = n => String(n).padStart(2, '0');
const startedAt = new Date(Date.now() + 19800000 - 5 * 60000);
const QUIZ_TIME = `${pad(startedAt.getUTCHours())}:${pad(startedAt.getUTCMinutes())}`;
const day = off => new Date(Date.now() + 19800000 - 5 * 60000 + off * 86400000).toISOString().slice(0, 10);
const env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), NODE_ENV: 'test', RAZORPAY_KEY_ID: '', SMS_PROVIDER: '', LIVE_SITE: '', QUIZ_TIME, QUIZ_LIVE_MINUTES: '30' };

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  → ' + extra : '')); } };
function client() {
  const jar = {};
  const req = async (method, url, body) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    let b = body; if (body && !(body instanceof FormData)) { h['content-type'] = 'application/json'; b = JSON.stringify(body); }
    const res = await fetch(BASE + url, { method, headers: h, body: b });
    for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    return res;
  };
  const json = async (m, u, b) => { const r = await req(m, u, b); let d = {}; try { d = await r.json(); } catch (_) {} return { status: r.status, ...d }; };
  return { req, get: u => json('GET', u), post: (u, b) => json('POST', u, b || {}) };
}
const QS = n => Array.from({ length: n }, (_, i) => `${i + 1}. Sample question ${i + 1}?\nA. one\nB. two\nC. three\nD. four\nAnswer: B\nExplanation: because.`).join('\n\n');
const pdfBlob = () => new Blob(['%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'], { type: 'application/pdf' });

(async () => {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'first_run.js')], { env, stdio: 'ignore' });
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 100 && !log.includes('is running'); i++) await new Promise(r => setTimeout(r, 200));
  try {
    const A = client(), S = client();
    check('admin logs in', (await A.post('/api/account/login', { ident: 'admin@foodcatalysts.local', password: 'Admin@12345' })).user);
    await S.post('/api/account/email-otp/send', { email: 'quiz@example.com' });
    check('student signs up', (await S.post('/api/account/email-otp/verify', { email: 'quiz@example.com', code: '123456', mode: 'signup', name: 'Quiz Student', password: 'QuizPass123!' })).user);

    // three days: ended yesterday, live now (today), upcoming tomorrow
    for (const [d, date, topic] of [[101, day(-1), 'FSS Act basics'], [102, day(0), 'Food microbiology'], [103, day(1), 'Preservation']])
      check(`add Day ${d}`, (await A.post('/api/admin/quiz-days', { day: d, quiz_date: date, topic })).ok);
    const list = (await A.get('/api/admin/quiz-days')).days;
    const st = d => (list.find(x => x.day === d) || {}).state;
    check('days know their live state: ended / live / upcoming', st(101) === 'ended' && st(102) === 'live' && st(103) === 'upcoming', JSON.stringify(list.map(x => [x.day, x.state, x.quiz_date])) + ' QUIZ_TIME=' + QUIZ_TIME);
    const adm = await (await A.req('GET', '/admin')).text();
    check('admin page loads the quiz script', adm.includes('/js/admin-quiz.js'));

    // MCQs: pasted text into Day 101 (ended) and, early, into Day 103 (upcoming)
    const imp = async (d, n) => { const f = new FormData(); f.set('title', `Day ${d} Quiz`); f.set('kind', 'quiz'); f.set('free', 'yes'); f.set('published', 'yes'); f.set('quizDay', String(d)); f.set('duration', '15'); f.set('marks', '1'); f.set('neg', '0'); f.set('text', QS(n)); return A.post('/api/admin/tests/import', f); };
    const t101 = await imp(101, 5), t103 = await imp(103, 3);
    check('MCQs added to Day 101 and (early) to Day 103', t101.testId && t101.questions === 5 && t103.testId && t103.questions === 3, JSON.stringify([t101, t103]));
    const l2 = (await A.get('/api/admin/quiz-days')).days;
    check('both days are linked to their tests', l2.find(x => x.day === 101).test_id === t101.testId && l2.find(x => x.day === 103).test_id === t103.testId);
    const stl = (await S.get('/api/exam/tests')).tests;
    check('student can take Day 101 MCQs (live quiz over)', stl.some(t => t.id === t101.testId && t.access) && (await S.get('/api/exam/tests/' + t101.testId)).status === 200);
    check('Day 103 MCQs stay hidden until its live quiz ends (list, open, start)', !stl.some(t => t.id === t103.testId) && (await S.get('/api/exam/tests/' + t103.testId)).status === 404
      && (await S.post(`/api/exam/tests/${t103.testId}/start`)).status === 404);
    check('admin can still preview the early MCQs', (await A.get('/api/exam/tests/' + t103.testId)).status === 200);
    const papers = await (await fetch(BASE + '/papers')).text();
    check('free papers list shows Day 101 but not Day 103', papers.includes('Day 101 Quiz') && !papers.includes('Day 103 Quiz'));
    check('Day 103 test page is not reachable early', (await fetch(`${BASE}/papers/${t103.testId}-day-103-quiz`)).status === 404);

    // PDF
    const fp = new FormData(); fp.set('pdf', pdfBlob(), 'Day 101 answers.pdf');
    const p1 = await A.post('/api/admin/quiz-days/101/pdf', fp);
    check('PDF uploaded to Day 101', p1.ok && p1.name === 'Day 101 answers.pdf', JSON.stringify(p1));
    const fbad = new FormData(); fbad.set('pdf', new Blob(['hello'], { type: 'application/pdf' }), 'fake.pdf');
    check('a file that is not a PDF is refused', (await A.post('/api/admin/quiz-days/101/pdf', fbad)).status === 400);
    const fp3 = new FormData(); fp3.set('pdf', pdfBlob(), 'Day 103.pdf');
    await A.post('/api/admin/quiz-days/103/pdf', fp3);
    const l3 = (await A.get('/api/admin/quiz-days')).days, pdf101 = l3.find(x => x.day === 101).pdf_file, pdf103 = l3.find(x => x.day === 103).pdf_file;
    const dl = await fetch(`${BASE}/files/${pdf101}`);
    check('anyone can download the Day 101 PDF', dl.status === 200 && (await dl.text()).startsWith('%PDF') && /Day 101 answers\.pdf/.test(dl.headers.get('content-disposition') || ''));
    check('the Day 103 PDF cannot be downloaded before its live quiz', (await fetch(`${BASE}/files/${pdf103}`)).status === 404);

    // video (VdoCipher ID, so no processing wait) + YouTube
    const fv = new FormData(); fv.set('title', 'Day 101 explanation'); fv.set('vdo_id', 'abc'); fv.set('free', '1'); fv.set('quiz_day', '101');
    const v1 = await A.post('/api/admin/videos', fv);
    const fv3 = new FormData(); fv3.set('title', 'Day 103 explanation'); fv3.set('vdo_id', 'xyz'); fv3.set('free', '1'); fv3.set('quiz_day', '103');
    const v3 = await A.post('/api/admin/videos', fv3);
    const l4 = (await A.get('/api/admin/quiz-days')).days;
    check('uploaded videos are linked to their days', l4.find(x => x.day === 101).video_id === Number(v1.id) && l4.find(x => x.day === 103).video_id === Number(v3.id));
    check('student can open the Day 101 video, not the Day 103 one yet', (await S.get('/api/video/' + v1.id)).status === 200 && (await S.get('/api/video/' + v3.id)).status === 404);
    check('YouTube link must be https', (await A.post('/api/admin/quiz-days/101/link', { youtube_url: 'youtube.com/x' })).status === 400);
    check('YouTube link saved', (await A.post('/api/admin/quiz-days/101/link', { youtube_url: 'https://youtu.be/abc123' })).ok);

    // public quiz page
    const fq = await (await fetch(BASE + '/free-quiz')).text();
    const row = d => (fq.match(new RegExp(`Day ${d}<small>[\\s\\S]*?</div></div>`)) || [''])[0];
    check('quiz page, Day 101: MCQs, video, YouTube and PDF buttons', /Take Day 101 MCQs/.test(row(101)) && /Explanation video/.test(row(101)) && /YouTube/.test(row(101)) && /Day 101 PDF/.test(row(101)), row(101).slice(0, 400));
    check('quiz page, Day 102: "Live now" on Telegram', /Live now/.test(row(102)), row(102).slice(0, 300));
    check('quiz page, Day 103: nothing given away early', !/MCQs|Explanation video|PDF/.test(row(103)), row(103).slice(0, 300));

    // editing date/topic keeps the materials; removing works
    await A.post('/api/admin/quiz-days', { day: 101, quiz_date: day(-1), topic: 'FSS Act basics (edited)' });
    const l5 = (await A.get('/api/admin/quiz-days')).days.find(x => x.day === 101);
    check('changing date/topic keeps the MCQs, video, YouTube and PDF', l5.topic.endsWith('(edited)') && l5.test_id === t101.testId && l5.video_id === Number(v1.id) && l5.youtube_url && l5.pdf_file === pdf101);
    check('remove the PDF: file deleted, link gone', (await A.post('/api/admin/quiz-days/101/clear', { what: 'pdf' })).ok && !fs.existsSync(path.join(DATA, 'public', pdf101)) && (await fetch(`${BASE}/files/${pdf101}`)).status === 404);
    check('remove the MCQs from the day (the test itself stays)', (await A.post('/api/admin/quiz-days/101/clear', { what: 'test' })).ok && (await A.get('/api/admin/tests')).tests.some(t => t.id === t101.testId));
    const anyTest = (await A.get('/api/admin/tests')).tests.find(t => t.id !== t101.testId && t.id !== t103.testId);
    check('choose an existing test for a day (made free and published)', (await A.post('/api/admin/quiz-days/101/link', { test_id: anyTest.id })).ok && (await A.get('/api/admin/tests')).tests.find(t => t.id === anyTest.id).free === 1);
    check('students cannot use the admin quiz tools', (await S.post('/api/admin/quiz-days/101/clear', { what: 'video' })).status === 403 && (await S.get('/api/admin/quiz-days')).status === 403);
    check('a DELETE without data is refused (CSRF guard stays strict)', (await A.req('DELETE', '/api/admin/quiz-days/103')).status === 415);
    check('deleting a day (as the admin page sends it) removes its PDF file', (await A.req('DELETE', '/api/admin/quiz-days/103', {})).status === 200 && !fs.existsSync(path.join(DATA, 'public', pdf103)));
    const cj = fs.readFileSync(path.join(ROOT, 'public', 'js', 'common.js'), 'utf8');
    check('the shared page code sends {} with every DELETE/POST (so all admin Delete buttons work)', /o\.method !== 'GET' && o\.body === undefined\) o\.body = \{\}/.test(cj));
    // early-bird strip and the batch page while the batch is on sale / hidden
    const home1 = await (await fetch(BASE + '/')).text();
    const b1 = await fetch(BASE + '/catalyst-batch-1', { redirect: 'manual' });
    check('batch on sale: early-bird strip links to the batch page, which opens', /EARLY BIRD[\s\S]{0,300}href="\/catalyst-batch-1"/.test(home1) && b1.status === 200);
    const batch = (await A.get('/api/admin/store/courses')).courses.find(x => x.slug === 'catalyst-batch-1');
    const det = (await A.get('/api/admin/store/courses/' + batch.id)).course;
    const save = active => A.post('/api/admin/store/courses/' + batch.id, { title: det.title, kind: det.kind, tagline: det.tagline, body_md: det.body_md, features_md: det.features_md, mrp: det.mrp_paise / 100, price: det.price_paise / 100, validity_days: det.validity_days, badge: det.badge, color: det.color, active });
    check('admin hides the batch (On sale unticked)', (await save(false)).ok);
    const home2 = await (await fetch(BASE + '/')).text();
    const b2 = await fetch(BASE + '/catalyst-batch-1', { redirect: 'manual' });
    check('batch hidden: no early-bird strip; the free quiz strip shows instead', !home2.includes('EARLY BIRD') && home2.includes('href="/free-quiz">Join free'));
    check('batch hidden: old batch links go to the plans page, not a 404', b2.status === 302 && b2.headers.get('location') === '/compare' && (await fetch(BASE + '/compare')).status === 200);
    check('batch on sale again: page and strip are back', (await save(true)).ok && (await fetch(BASE + '/catalyst-batch-1', { redirect: 'manual' })).status === 200 && (await (await fetch(BASE + '/')).text()).includes('EARLY BIRD'));
    check('server log has no errors', !/TypeError|ReferenceError|SQLITE_ERROR/.test(log), log.slice(-800));
  } catch (e) { fail++; console.log('ERROR', e); console.log(log.slice(-1500)); }
  finally { srv.kill(); }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
  setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) {} process.exit(process.exitCode); }, 300);
})();
