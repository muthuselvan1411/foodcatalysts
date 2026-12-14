const express = require('express');
const { db, now, logEvent } = require('../lib/db');
const { requireUser, canTakeTest, clientIp } = require('../lib/auth');
const cfg = require('../lib/config');
const store = require('../lib/store');
const quiz = require('../lib/quiz');
// a free quiz day's MCQs open for students only after that day's live Telegram quiz has ended (admins can always preview)
const held = (req, testId) => req.user.role !== 'admin' && quiz.waiting(db).tests.has(testId);
const HELD = `This quiz opens here after the live quiz on Telegram (${cfg.QUIZ_TIME}). Join the live quiz on Telegram first.`;

const r = express.Router();
r.use(requireUser);

const OPTS = ['A', 'B', 'C', 'D', 'E'];

function testById(id) { return db.prepare('SELECT * FROM tests WHERE id=?').get(id); }
function questionsOf(testId) {
  return db.prepare('SELECT q.*, s.ord AS sord FROM questions q LEFT JOIN sections s ON s.id=q.section_id WHERE q.test_id=? ORDER BY COALESCE(s.ord,0), q.ord').all(testId);
}

// ---------- scoring ----------
function scoreAttempt(att) {
  const test = testById(att.test_id);
  const qs = questionsOf(att.test_id);
  const resp = new Map(db.prepare('SELECT * FROM responses WHERE attempt_id=?').all(att.id).map(x => [x.question_id, x]));
  let score = 0, correct = 0, wrong = 0, un = 0;
  const sections = {};
  for (const q of qs) {
    const rr = resp.get(q.id);
    const choice = rr && rr.choice && (rr.status === 'ans' || rr.status === 'amr') ? rr.choice : null;
    const m = q.marks ?? test.marks_per_q, ng = q.neg ?? test.neg_mark;
    const sec = sections[q.section_id || 0] = sections[q.section_id || 0] || { score: 0, correct: 0, wrong: 0, un: 0, total: 0 };
    sec.total++;
    if (q.answer === 'X') { score += m; sec.score += m; correct++; sec.correct++; continue; } // deleted question: marks to all
    if (!choice) { un++; sec.un++; continue; }
    if (q.answer.split(/[,/ ]+/).includes(choice)) { score += m; sec.score += m; correct++; sec.correct++; }
    else { score -= ng; sec.score -= ng; wrong++; sec.wrong++; }
  }
  return { score: Math.round(score * 100) / 100, correct, wrong, un, sections };
}

function submit(att, reason) {
  if (att.submitted_at) return;
  const s = scoreAttempt(att);
  db.prepare('UPDATE attempts SET submitted_at=?, submit_reason=?, score=?, correct=?, wrong=?, unattempted=? WHERE id=? AND submitted_at IS NULL')
    .run(Math.min(now(), att.ends_at + 5000), reason, s.score, s.correct, s.wrong, s.un, att.id);
}

// returns the attempt if it belongs to the user; auto-submits if time is over
function ownAttempt(req, res) {
  const att = db.prepare('SELECT * FROM attempts WHERE id=? AND user_id=?').get(Number(req.params.aid), req.user.id);
  if (!att) { res.status(404).json({ error: 'Attempt not found.' }); return null; }
  if (!att.submitted_at && now() > att.ends_at) { submit(att, 'time_up'); return db.prepare('SELECT * FROM attempts WHERE id=?').get(att.id); }
  return att;
}

// ---------- listing ----------
r.get('/tests', (req, res) => {
  // series + unit_no are needed by canTakeTest (mock series / unit packs) and group the student's list
  const tests = db.prepare(`SELECT t.id,t.title,t.exam,t.year,t.kind,t.series,t.unit_no,t.duration_min,t.free,
      (SELECT COUNT(*) FROM questions q WHERE q.test_id=t.id) AS questions,
      (SELECT SUM(COALESCE(q.marks,t.marks_per_q)) FROM questions q WHERE q.test_id=t.id) AS max_marks
    FROM tests t WHERE t.published=1 ORDER BY t.id`).all().filter(t => !held(req, t.id))
    .sort((a, b) => a.title.localeCompare(b.title, 'en', { numeric: true, sensitivity: 'base' }) || a.id - b.id);
  for (const t of tests) {
    t.access = canTakeTest(req.user, t);
    const a = db.prepare('SELECT id, submitted_at, score, ends_at FROM attempts WHERE user_id=? AND test_id=? ORDER BY id DESC LIMIT 1').get(req.user.id, t.id);
    t.last = a ? { id: a.id, done: !!a.submitted_at || now() > a.ends_at, score: a.score } : null;
  }
  // chapter names for the "By chapter" pathway (Unit 1 → its title)
  const chapters = db.prepare('SELECT unit, title FROM chapters ORDER BY ord, id').all()
    .map(c => ({ n: Number((String(c.unit).match(/(\d+)/) || [])[1]) || null, unit: c.unit, title: c.title })).filter(c => c.n);
  res.json({ tests, chapters });
});

r.get('/tests/:id', (req, res) => {
  const t = testById(Number(req.params.id));
  if (!t || (!t.published && req.user.role !== 'admin')) return res.status(404).json({ error: 'Test not found.' });
  if (held(req, t.id)) return res.status(404).json({ error: HELD });
  const sections = db.prepare('SELECT s.id,s.name,(SELECT COUNT(*) FROM questions q WHERE q.section_id=s.id) n FROM sections s WHERE s.test_id=? ORDER BY ord').all(t.id);
  const n = db.prepare('SELECT COUNT(*) c FROM questions WHERE test_id=?').get(t.id).c;
  res.json({ test: { id: t.id, title: t.title, exam: t.exam, year: t.year, duration_min: t.duration_min, marks_per_q: t.marks_per_q, neg_mark: t.neg_mark, instructions: t.instructions, questions: n }, sections, access: canTakeTest(req.user, t, { demo: true }), violationLimit: cfg.FOCUS_VIOLATION_LIMIT });
});

r.post('/tests/:id/start', (req, res) => {
  const t = testById(Number(req.params.id));
  if (!t || (!t.published && req.user.role !== 'admin')) return res.status(404).json({ error: 'Test not found.' });
  if (held(req, t.id)) return res.status(404).json({ error: HELD });
  if (!canTakeTest(req.user, t, { demo: true })) return res.status(403).json({ error: 'Buy this test series to attempt this test.' });
  // started from a course plan: remember the course, only if the student has it and the test is one of its steps
  const cid = Number((req.body || {}).course_id) || null;
  const course = cid && (req.user.role === 'admin' || store.ownedIds(req.user.id).has(cid))
    && store.courseContents(cid).some(x => x.type === 'test' && x.id === t.id) ? cid : null;
  const open = db.prepare('SELECT * FROM attempts WHERE user_id=? AND test_id=? AND submitted_at IS NULL AND ends_at>? ORDER BY id DESC LIMIT 1').get(req.user.id, t.id, now());
  if (open) { if (course && !open.course_id) db.prepare('UPDATE attempts SET course_id=? WHERE id=?').run(course, open.id); return res.json({ attemptId: open.id, resumed: true }); }
  const start = now();
  const info = db.prepare('INSERT INTO attempts(user_id,test_id,started_at,ends_at,course_id) VALUES (?,?,?,?,?)').run(req.user.id, t.id, start, start + t.duration_min * 60000, course);
  const ins = db.prepare('INSERT INTO responses(attempt_id,question_id,status,updated_at) VALUES (?,?,?,?)');
  db.transaction(() => { for (const q of questionsOf(t.id)) ins.run(info.lastInsertRowid, q.id, 'nv', start); })();
  logEvent(req.user.id, 'exam_start', `test ${t.id}`, clientIp(req));
  res.json({ attemptId: info.lastInsertRowid, resumed: false });
});

// ---------- live exam ----------
r.get('/attempts/:aid/state', (req, res) => {
  const att = ownAttempt(req, res); if (!att) return;
  const t = testById(att.test_id);
  const sections = db.prepare('SELECT id,name FROM sections WHERE test_id=? ORDER BY ord').all(t.id);
  const palette = db.prepare(`SELECT q.id, q.section_id, r.status FROM questions q JOIN responses r ON r.question_id=q.id AND r.attempt_id=?
    LEFT JOIN sections s ON s.id=q.section_id WHERE q.test_id=? ORDER BY COALESCE(s.ord,0), q.ord`).all(att.id, t.id);
  res.json({
    attempt: { id: att.id, submitted: !!att.submitted_at, endsAt: att.ends_at, serverNow: now(), violations: att.focus_violations },
    test: { id: t.id, title: t.title, duration_min: t.duration_min, marks_per_q: t.marks_per_q, neg_mark: t.neg_mark },
    sections, palette, candidate: { name: req.user.name, id: req.user.id }, violationLimit: cfg.FOCUS_VIOLATION_LIMIT,
  });
});

// one question at a time; never the answer
r.get('/attempts/:aid/q/:qid', (req, res) => {
  const att = ownAttempt(req, res); if (!att) return;
  if (att.submitted_at) return res.status(409).json({ error: 'Test already submitted.', submitted: true });
  const q = db.prepare('SELECT * FROM questions WHERE id=? AND test_id=?').get(Number(req.params.qid), att.test_id);
  if (!q) return res.status(404).json({ error: 'Question not found.' });
  const rr = db.prepare('SELECT * FROM responses WHERE attempt_id=? AND question_id=?').get(att.id, q.id);
  if (rr.status === 'nv') db.prepare("UPDATE responses SET status='na', updated_at=? WHERE attempt_id=? AND question_id=?").run(now(), att.id, q.id);
  const options = OPTS.map(k => ({ key: k, text: q['opt_' + k.toLowerCase()] })).filter(o => o.text);
  res.json({ id: q.id, text: q.text, options, choice: rr.choice, status: rr.status === 'nv' ? 'na' : rr.status });
});

r.post('/attempts/:aid/q/:qid', (req, res) => {
  const att = ownAttempt(req, res); if (!att) return;
  if (att.submitted_at) return res.status(409).json({ error: 'Time is over. Your test has been submitted.', submitted: true });
  const q = db.prepare('SELECT id FROM questions WHERE id=? AND test_id=?').get(Number(req.params.qid), att.test_id);
  if (!q) return res.status(404).json({ error: 'Question not found.' });
  const { action, choice, time_ms } = req.body || {};
  const c = OPTS.includes(choice) ? choice : null;
  const add0 = Math.max(0, Math.min(Number(time_ms) || 0, 30 * 60000));
  if (action === 'time') {   // just leaving the question without saving: record the time only
    db.prepare('UPDATE responses SET time_ms=time_ms+? WHERE attempt_id=? AND question_id=?').run(add0, att.id, q.id);
    return res.json({ ok: true });
  }
  let status;
  if (action === 'clear') status = 'na';
  else if (action === 'mark') status = c ? 'amr' : 'mr';
  else status = c ? 'ans' : 'na';
  const add = Math.max(0, Math.min(Number(time_ms) || 0, 30 * 60000));
  db.prepare('UPDATE responses SET choice=?, status=?, time_ms=time_ms+?, updated_at=? WHERE attempt_id=? AND question_id=?')
    .run(action === 'clear' ? null : c, status, add, now(), att.id, q.id);
  res.json({ ok: true, status });
});

r.post('/attempts/:aid/violation', (req, res) => {
  const att = ownAttempt(req, res); if (!att) return;
  if (att.submitted_at) return res.json({ submitted: true });
  db.prepare('UPDATE attempts SET focus_violations=focus_violations+1 WHERE id=?').run(att.id);
  const v = att.focus_violations + 1;
  logEvent(req.user.id, 'exam_violation', `attempt ${att.id}: ${String((req.body || {}).kind || '').slice(0, 40)} (#${v})`, clientIp(req));
  if (v >= cfg.FOCUS_VIOLATION_LIMIT) { submit(att, 'violations'); return res.json({ violations: v, submitted: true }); }
  res.json({ violations: v, limit: cfg.FOCUS_VIOLATION_LIMIT });
});

r.post('/attempts/:aid/submit', (req, res) => {
  const att = ownAttempt(req, res); if (!att) return;
  submit(att, 'candidate');
  res.json({ ok: true });
});

// ---------- results and in-site solution review ----------
r.get('/attempts/:aid/result', (req, res) => {
  const att = ownAttempt(req, res); if (!att) return;
  if (!att.submitted_at) return res.status(409).json({ error: 'Test not submitted yet.' });
  const t = testById(att.test_id);
  const qs = questionsOf(t.id);
  const maxMarks = qs.reduce((s, q) => s + (q.marks ?? t.marks_per_q), 0);
  const s = scoreAttempt(att);
  const secNames = Object.fromEntries(db.prepare('SELECT id,name FROM sections WHERE test_id=?').all(t.id).map(x => [x.id, x.name]));
  // rank among everyone's FIRST submitted attempt
  const firsts = db.prepare(`SELECT a.user_id, a.score, (a.submitted_at-a.started_at) dur FROM attempts a
    WHERE a.test_id=? AND a.submitted_at IS NOT NULL AND a.id = (SELECT MIN(id) FROM attempts b WHERE b.user_id=a.user_id AND b.test_id=a.test_id AND b.submitted_at IS NOT NULL)`).all(t.id);
  const N = firsts.length;
  const better = firsts.filter(f => f.score > att.score).length;
  const lower = firsts.filter(f => f.score < att.score).length;
  const top = firsts.length ? Math.max(...firsts.map(f => f.score)) : att.score;
  const avg = firsts.length ? firsts.reduce((a, b) => a + b.score, 0) / N : att.score;
  const times = db.prepare('SELECT r.question_id, r.time_ms, r.choice, r.status FROM responses r WHERE r.attempt_id=?').all(att.id);
  const tmap = new Map(times.map(x => [x.question_id, x]));
  const perQ = qs.map((q, i) => {
    const x = tmap.get(q.id) || {};
    const ch = x.choice && (x.status === 'ans' || x.status === 'amr') ? x.choice : null;
    const res_ = q.answer === 'X' ? 'deleted' : !ch ? 'skipped' : q.answer.split(/[,/ ]+/).includes(ch) ? 'correct' : 'wrong';
    return { n: i + 1, result: res_, time_s: Math.round((x.time_ms || 0) / 1000) };
  });
  res.json({
    test: { id: t.id, title: t.title, duration_min: t.duration_min },
    attempt: { id: att.id, courseId: att.course_id || null, testId: att.test_id, submittedAt: att.submitted_at, reason: att.submit_reason, timeTaken_s: Math.round((att.submitted_at - att.started_at) / 1000) },
    score: s.score, maxMarks, correct: s.correct, wrong: s.wrong, unattempted: s.un,
    accuracy: s.correct + s.wrong ? Math.round(100 * s.correct / (s.correct + s.wrong)) : 0,
    sections: Object.entries(s.sections).map(([id, v]) => ({ name: secNames[id] || 'All questions', ...v, score: Math.round(v.score * 100) / 100 })),
    rank: better + 1, candidates: Math.max(N, 1), percentile: N > 1 ? Math.round(10000 * lower / (N - 1)) / 100 : 100,
    topper: top, average: Math.round(avg * 100) / 100, perQ,
  });
});

r.get('/attempts/:aid/review/:n', (req, res) => {
  const att = ownAttempt(req, res); if (!att) return;
  if (!att.submitted_at) return res.status(409).json({ error: 'Solutions open after you submit.' });
  const qs = questionsOf(att.test_id);
  const i = Number(req.params.n) - 1;
  const q = qs[i];
  if (!q) return res.status(404).json({ error: 'No such question.' });
  const rr = db.prepare('SELECT * FROM responses WHERE attempt_id=? AND question_id=?').get(att.id, q.id) || {};
  const options = OPTS.map(k => ({ key: k, text: q['opt_' + k.toLowerCase()] })).filter(o => o.text);
  res.json({
    n: i + 1, total: qs.length, text: q.text, options, answer: q.answer, explanation: q.explanation || '',
    yourChoice: rr.choice && (rr.status === 'ans' || rr.status === 'amr') ? rr.choice : null, time_s: Math.round((rr.time_ms || 0) / 1000),
    viewer: { name: req.user.name, id: req.user.id },
  });
});

r.get('/my/attempts', (req, res) => {
  res.json({ attempts: db.prepare(`SELECT a.id, a.test_id, t.title, a.started_at, a.submitted_at, a.score, a.correct, a.wrong, a.unattempted
    FROM attempts a JOIN tests t ON t.id=a.test_id WHERE a.user_id=? ORDER BY a.id DESC LIMIT 100`).all(req.user.id) });
});

module.exports = { router: r, scoreAttempt };
