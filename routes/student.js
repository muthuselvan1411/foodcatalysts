// Student dashboard data: what they own, continue where they stopped, next mock, weak areas, locked items, performance.
const express = require('express');
const { db, now, getSetting } = require('../lib/db');
const { requireUser, canTakeTest, canWatch, canReadBook } = require('../lib/auth');
const store = require('../lib/store');

const r = express.Router();
r.use(requireUser);

// topic-wise accuracy across a user's submitted attempts (sections act as topics/units)
function topicStats(userId, attemptIds) {
  if (!attemptIds.length) return [];
  return db.prepare(`SELECT COALESCE(s.name, t.title) topic, SUM(CASE WHEN rs.choice IS NOT NULL AND rs.choice=q.answer THEN 1 ELSE 0 END) right_n,
      SUM(CASE WHEN rs.choice IS NOT NULL THEN 1 ELSE 0 END) tried, COUNT(*) total
    FROM responses rs JOIN questions q ON q.id=rs.question_id JOIN tests t ON t.id=q.test_id LEFT JOIN sections s ON s.id=q.section_id
    WHERE rs.attempt_id IN (${attemptIds.map(() => '?').join(',')}) AND q.answer<>'X' GROUP BY topic HAVING total>=3`).all(...attemptIds)
    .map(x => ({ topic: x.topic, right: x.right_n, tried: x.tried, total: x.total, acc: x.total ? Math.round(100 * x.right_n / x.total) : 0 }));
}

r.get('/dashboard', (req, res) => {
  const u = req.user;
  const ctx = { owned: store.ownedIds(u.id), paid: store.paidMap(u.id) };
  const ents = db.prepare(`SELECT e.product_id, MAX(COALESCE(e.expires_at, 9e15)) exp, MAX(e.created_at) since FROM entitlements e
    WHERE e.user_id=? AND e.revoked=0 AND (e.expires_at IS NULL OR e.expires_at > ?) GROUP BY e.product_id`).all(u.id, now());
  const mine = ents.map(e => { const p = store.byId(e.product_id); return p && { id: p.id, slug: p.slug, title: p.title, kind: p.kind, url: store.productUrl(p), validTill: e.exp >= 9e15 ? null : e.exp, isNew: now() - e.since < 3 * 86400000,
    hasPlan: store.courseContents(p.id).length > 0 || store.courseSections(p.id).length > 0 }; }).filter(Boolean);

  // classes, books, mocks the user can use
  const vids = db.prepare("SELECT * FROM videos WHERE status='ready'").all();
  const myVids = vids.filter(v => !v.free && canWatch(u, v));
  const watched = new Set(db.prepare("SELECT item_id FROM progress WHERE user_id=? AND kind='video' AND done=1").all(u.id).map(x => x.item_id));
  const books = db.prepare('SELECT id,title,pages FROM books').all().filter(b => canReadBook(u, b.id));
  const opened = new Set(db.prepare('SELECT DISTINCT book_id FROM page_views WHERE user_id=?').all(u.id).map(x => x.book_id));
  const ownedBookProducts = [...ctx.owned].map(store.byId).filter(p => p && ['book', 'pyq'].includes(p.kind)).length;
  const tests = db.prepare('SELECT * FROM tests WHERE published=1').all().filter(t => canTakeTest(u, t));
  const attempts = db.prepare('SELECT a.*, t.title FROM attempts a JOIN tests t ON t.id=a.test_id WHERE a.user_id=? ORDER BY a.id DESC').all(u.id);
  const triedTests = new Set(attempts.map(a => a.test_id));
  const paidTests = tests.filter(t => !t.free);
  const nextMock = paidTests.find(t => !triedTests.has(t.id)) || tests.find(t => !triedTests.has(t.id)) || null;

  // continue where you stopped: the latest page read or class watched
  const lastPage = db.prepare('SELECT pv.book_id, pv.page, pv.ts, b.title, b.pages FROM page_views pv JOIN books b ON b.id=pv.book_id WHERE pv.user_id=? ORDER BY pv.ts DESC LIMIT 1').get(u.id);
  const lastVid = db.prepare("SELECT e.detail, e.ts FROM events e WHERE e.user_id=? AND e.kind='video_view' ORDER BY e.id DESC LIMIT 1").get(u.id);
  // the student's courses that have a course plan: progress and the next step (links keep the course)
  const prog = progressOf(u.id);
  const paths = mine.filter(p => p.hasPlan).map(p => ({ p, items: planItems(p.id, prog) })).filter(x => x.items.length).map(({ p, items }) => {
    return { id: p.id, title: p.title, done: items.filter(x => x.done).length, total: items.length, next: nextStep(items), items };
  });
  // the course a class / book / mock belongs to (the first of the student's courses that has it as a step)
  const courseOf = (type, id) => (paths.find(c => c.items.some(x => x.type === type && x.id === id)) || {}).id || null;

  const inProgress = attempts.find(a => !a.submitted_at && a.ends_at > now());
  let resume = null;
  if (inProgress) resume = { kind: 'mock', title: inProgress.title, url: `/exam?a=${inProgress.id}`, note: 'Test in progress' };   // the attempt remembers its course
  else {
    const v = lastVid && db.prepare('SELECT id,title FROM videos WHERE id=?').get(Number(String(lastVid.detail).split(' ')[1]));
    if (lastPage && (!v || lastPage.ts >= lastVid.ts)) {
      const c = courseOf('book', lastPage.book_id);
      resume = { kind: 'book', title: lastPage.title, url: `/viewer?b=${lastPage.book_id}&p=${lastPage.page}${c ? '&back=' + encodeURIComponent('/my-course?c=' + c) : ''}`, note: `Page ${lastPage.page} of ${lastPage.pages}` };
    } else if (v) { const c = courseOf('video', v.id); resume = { kind: 'class', title: v.title, url: `/watch?v=${v.id}${c ? '&c=' + c : ''}`, note: 'Last class you watched' }; }
  }

  const started = [...myVids.filter(v => watched.has(v.id)), ...books.filter(b => opened.has(b.id)), ...paidTests.filter(t => triedTests.has(t.id))].length;
  const totalItems = myVids.length + books.length + paidTests.length;
  const submitted = attempts.filter(a => a.submitted_at).slice(0, 10).map(a => a.id);
  const weak = topicStats(u.id, submitted).sort((a, b) => a.acc - b.acc).slice(0, 3);

  // locked items, each with the user's own upgrade price
  const locked = ['catalyst-batch-1', 'book-module', 'test-series', 'pyq-combo'].map(store.bySlug).filter(p => p && p.active && !ctx.owned.has(p.id))
    .map(p => ({ ...store.publicProduct(p, u.id, ctx) })).slice(0, 4);
  const ann = db.prepare('SELECT * FROM announcements ORDER BY pinned DESC, id DESC LIMIT 5').all();
  const live = db.prepare('SELECT id,title,starts_at,duration_min,platform FROM live_sessions WHERE starts_at + duration_min*60000 > ? ORDER BY starts_at LIMIT 2').all(now());

  res.json({ user: { name: u.name, phone: u.phone }, products: mine, resume, coursesLabel: getSetting('courses_menu_label'),
    counts: { classes: { done: myVids.filter(v => watched.has(v.id)).length, total: myVids.length }, books: { owned: ownedBookProducts, uploaded: books.length, opened: books.filter(b => opened.has(b.id)).length },
      mocks: { done: paidTests.filter(t => triedTests.has(t.id)).length, total: paidTests.length } },
    progress: totalItems ? Math.round(100 * started / totalItems) : 0, started, totalItems,
    nextMock: nextMock && { id: nextMock.id, title: nextMock.title, isNew: now() - nextMock.created_at < 7 * 86400000,
      url: `/instructions?t=${nextMock.id}${courseOf('test', nextMock.id) ? '&c=' + courseOf('test', nextMock.id) : ''}` },
    paths: paths.map(({ items, ...c }) => c), weak, locked, announcements: ann, live });
});

// what the student has done so far (opened books, watched classes, submitted tests)
function progressOf(uid) {
  return {
    opened: new Set(db.prepare('SELECT DISTINCT book_id FROM page_views WHERE user_id=?').all(uid).map(x => x.book_id)),
    watched: new Set(db.prepare("SELECT item_id FROM progress WHERE user_id=? AND kind='video' AND done=1").all(uid).map(x => x.item_id)),
    tried: new Map(db.prepare('SELECT test_id, MAX(score) best, COUNT(*) n FROM attempts WHERE user_id=? AND submitted_at IS NOT NULL GROUP BY test_id').all(uid).map(x => [x.test_id, x])),
  };
}
// a course's steps in plan order, each with a link that keeps the course (way back + course path)
function planItems(id, { opened, watched, tried }) {
  const back = encodeURIComponent(`/my-course?c=${id}`);
  return store.courseContents(id).map(x => {
    const o = { type: x.type, id: x.id, title: x.title, ready: true, done: false, note: '', chapter: x.chapter, sec: x.section_id || null };
    if (x.type === 'book') { o.url = `/viewer?b=${x.id}&back=${back}`; o.done = opened.has(x.id); o.note = `${x.pages} pages`; }
    if (x.type === 'video') { o.url = `/watch?v=${x.id}&c=${id}`; o.ready = x.status === 'ready'; o.done = watched.has(x.id); o.note = !x.duration_s ? '' : x.duration_s < 60 ? 'under 1 min' : Math.round(x.duration_s / 60) + ' min'; }
    if (x.type === 'test') { o.url = `/instructions?t=${x.id}&c=${id}`; o.ready = !!x.published; const t = tried.get(x.id); o.done = !!t; o.note = `${x.questions} questions · ${x.duration_min} min${t ? ' · best score ' + t.best : ''}`; }
    return o;
  });
}
const nextStep = items => items.find(x => x.ready && !x.done) || null;

// where "Open" goes for a course: its course page when it has a plan, else the Library / Tests / Classes page
const openUrl = (p, hasPlan) => hasPlan ? '/my-course?c=' + p.id
  : ['book', 'pyq', 'materials', 'chapter_set', 'pyq_combo'].includes(p.kind) ? '/library' : ['mock', 'test_series'].includes(p.kind) ? '/tests' : '/classes';
// "My Courses": every course the student has (bought or given), with progress, chapters and the next step
r.get('/courses', (req, res) => {
  const u = req.user, prog = progressOf(u.id);
  const ents = db.prepare(`SELECT e.product_id, MAX(COALESCE(e.expires_at, 9e15)) exp, MAX(e.created_at) since FROM entitlements e
    WHERE e.user_id=? AND e.revoked=0 AND (e.expires_at IS NULL OR e.expires_at > ?) GROUP BY e.product_id ORDER BY since DESC`).all(u.id, now());
  const card = p => {
    const items = planItems(p.id, prog), chapters = store.courseSections(p.id).filter(s => !s.depth).length, has = items.length > 0 || chapters > 0;
    const n = { book: 0, video: 0, test: 0 }; for (const x of items) n[x.type]++;
    return { id: p.id, title: p.title, tagline: p.tagline || '', color: p.color || '', chapters, counts: n, total: items.length, done: items.filter(x => x.done).length,
      next: nextStep(items), url: openUrl(p, has), hasPlan: has };
  };
  const courses = ents.map(e => {
    const p = store.byId(e.product_id); if (!p) return null;
    return { ...card(p), validTill: e.exp >= 9e15 ? null : e.exp, isNew: now() - e.since < 3 * 86400000,
      included: store.children(p.id).map(store.byId).filter(Boolean).map(c => { const k = card(c); return { id: k.id, title: k.title, url: k.url, total: k.total, done: k.done, chapters: k.chapters }; }) };
  }).filter(Boolean);
  res.json({ courses, label: getSetting('courses_menu_label') });
});

// one course the student owns: its books, classes and mocks in the order the admin set (course plan)
r.get('/course/:id', (req, res) => {
  const u = req.user, id = Number(req.params.id);
  const p = store.byId(id);
  const owned = store.ownedIds(u.id);
  if (!p || (u.role !== 'admin' && !owned.has(id))) return res.status(404).json({ error: 'This course is not in your account.' });
  const items = planItems(id, progressOf(u.id));
  const included = store.children(id).map(store.byId).filter(Boolean).map(c => ({ id: c.id, title: c.title, items: store.courseContents(c.id).length }));
  // chapters as a tree; items are given as their place in `items` ({ i }), so ticks and links come from one list
  let k = 0;
  const shape = list => list.map(n => n.kind === 'section' ? { section: { id: n.id, no: n.no, title: n.title, note: n.note }, children: shape(n.children) } : { i: k++ });
  res.json({ course: { id: p.id, title: p.title, tagline: p.tagline }, label: getSetting('courses_menu_label'), items, tree: shape(store.courseTree(id)), included,
    done: items.filter(x => x.done).length });
});

r.get('/performance', (req, res) => {
  const atts = db.prepare(`SELECT a.id, a.test_id, t.title, t.kind, a.started_at, a.submitted_at, a.score, a.correct, a.wrong, a.unattempted,
      (SELECT COUNT(*) FROM questions q WHERE q.test_id=a.test_id) n, (SELECT SUM(time_ms) FROM responses r WHERE r.attempt_id=a.id) time_ms,
      t.marks_per_q FROM attempts a JOIN tests t ON t.id=a.test_id WHERE a.user_id=? AND a.submitted_at IS NOT NULL ORDER BY a.submitted_at`).all(req.user.id);
  for (const a of atts) {
    a.max = a.n * a.marks_per_q;
    a.pct = a.max ? Math.round(100 * a.score / a.max) : 0;
    a.accuracy = a.correct + a.wrong ? Math.round(100 * a.correct / (a.correct + a.wrong)) : 0;
    a.secPerQ = a.correct + a.wrong ? Math.round((a.time_ms || 0) / 1000 / (a.correct + a.wrong)) : 0;
  }
  const topics = topicStats(req.user.id, atts.map(a => a.id)).sort((a, b) => b.acc - a.acc);
  res.json({ attempts: atts, topics });
});

module.exports = r;
