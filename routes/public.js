// Public, search-engine-friendly pages (rendered on the server so Google can read them).
const express = require('express');
const path = require('path');
const fs = require('fs');
const { marked } = require('marked');
const { db } = require('../lib/db');
const cfg = require('../lib/config');
const { layout, esc, abs, orgLd, slugify } = require('../lib/seo');
const quiz = require('../lib/quiz');

const r = express.Router();
const rupees = p => '₹' + (p / 100).toLocaleString('en-IN');
const kinds = { pyq: 'Previous year paper', mock: 'Full mock test', sectional: 'Sectional test', subject: 'Subject test', quiz: 'Daily quiz (free)' };
const testPath = t => `/papers/${t.id}-${slugify(t.title)}`;

// old course URLs now point at Catalyst Batch 1
r.get('/courses/:idslug', (req, res) => res.redirect(301, '/catalyst-batch-1'));
r.get('/media/:name', (req, res, next) => {
  if (!/^[a-f0-9]{16}\.(png|jpg)$/.test(req.params.name) || !db.prepare('SELECT 1 FROM products WHERE image=? OR partner_logo=?').get(req.params.name, req.params.name)) return next();
  res.set('Cache-Control', 'public, max-age=86400').sendFile(path.join(cfg.DATA_DIR, 'public', req.params.name));
});

// ---------------- course contents (chapters: available / uploading soon) ----------------
r.get('/course', (req, res) => {
  const store = require('../lib/store');
  const ch = db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM videos v WHERE v.chapter_id=c.id AND v.status='ready') nvid FROM chapters c ORDER BY course, ord, id`).all()
    // notes = PDFs mapped to that unit's volumes that are on sale (same source as the student Library)
    .map(c => ({ ...c, notes: store.unitBooks(store.unitNo(c.unit)).filter(v => v.product.active).reduce((n, v) => n + v.books.length, 0) }));
  const courses = [...new Set(ch.map(c => c.course))];
  // public page: shows what each unit covers. Upload status ("coming soon") is shown on the buying page, not here.
  const body = `<div class="wrap"><h1>Course contents: what each unit covers</h1>
  <p class="muted">The full TN MRB FSO syllabus, unit by unit, with the topics taught in each.</p>
  ${courses.map(co => `<h2>${esc(co)}</h2>${ch.filter(c => c.course === co).map(c => `<div class="card" style="margin-bottom:12px">
    <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><h3 style="margin:0;color:var(--navy)">${esc(c.unit)}: ${esc(c.title)}</h3>
    <span>${c.notes ? `<span class="pill free">✔ Notes available</span> <a class="btn small" href="/materials">See notes</a> ` : ''}${c.nvid ? `<span class="pill free">▶ ${c.nvid} video class${c.nvid > 1 ? 'es' : ''}</span> <a class="btn small" href="/classes">Watch</a>` : ''}</span></div>
    ${c.topics ? `<ul class="small" style="margin:8px 0 0">${c.topics.split(/\n+/).filter(Boolean).map(t => `<li>${esc(t.replace(/^[-•*]\s*/, ''))}</li>`).join('')}</ul>` : ''}</div>`).join('')}`).join('') || '<div class="card muted">See the <a href="/syllabus">syllabus</a> for the full list of topics.</div>'}
  <a class="btn green" href="/catalyst-batch-1">Join the course</a></div>`;
  res.send(layout({ req, title: 'Course Contents: Chapter-wise FSO Notes', description: `TN MRB Food Safety Officer syllabus, unit by unit: ${ch.slice(0, 8).map(c => c.title).join(', ')}.`,
    path: '/course', body, breadcrumbs: [['Course contents', '/course']], jsonld: [orgLd()], scripts: ['/js/static.js'] }));
});

// ---------------- syllabus and articles ----------------
function listPage(kind, req, res) {
  const pages = db.prepare('SELECT slug,title,description,updated_at FROM pages WHERE published=1 AND kind=? ORDER BY updated_at DESC').all(kind);
  const base = kind === 'syllabus' ? '/syllabus' : '/articles';
  const h = kind === 'syllabus' ? 'Exam syllabus' : 'Articles and exam updates';
  const body = `<div class="wrap"><h1>${h}</h1><div class="grid">${pages.map(p => `<a class="card" style="text-decoration:none;color:inherit" href="${base}/${p.slug}"><b style="color:var(--navy)">${esc(p.title)}</b>
    <div class="small muted">${esc(p.description || '')}</div><div class="small muted" style="margin-top:6px">Updated ${new Date(p.updated_at).toLocaleDateString('en-IN')}</div></a>`).join('') || '<div class="card muted">Coming soon.</div>'}</div></div>`;
  res.send(layout({ req, title: kind === 'syllabus' ? 'Syllabus: TN MRB FSO, FSSAI CFSO and State FSO Exams' : 'Articles: Food Safety Officer Exam Updates',
    description: kind === 'syllabus' ? 'Complete syllabus for the Tamil Nadu MRB Food Safety Officer, FSSAI CFSO, Food Analyst and state FSO exams, with exam pattern and preparation tips.' : 'Exam notifications, preparation strategy and important topics for Food Safety Officer exams.',
    path: base, body, breadcrumbs: [[h, base]], scripts: ['/js/static.js'] }));
}
function onePage(kind, req, res, next) {
  const p = db.prepare('SELECT * FROM pages WHERE slug=? AND kind=?').get(req.params.slug, kind);
  if (!p || (!p.published && !(req.user && req.user.role === 'admin'))) return next();
  const base = kind === 'syllabus' ? '/syllabus' : '/articles';
  const body = `<div class="wrap" style="max-width:900px"><article class="card md">
    <h1>${esc(p.title)}</h1><div class="small muted">Updated ${new Date(p.updated_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })} · ${esc(cfg.SITE_NAME)}</div>
    ${p.file || p.file2 ? `<p style="display:flex;gap:8px;flex-wrap:wrap">${[[p.file, p.file_name], [p.file2, p.file2_name]].filter(x => x[0]).map(([f, n]) => `<a class="btn ghost small" href="/files/${esc(f)}" rel="nofollow">📄 Download: ${esc(n || 'PDF')}</a>`).join('')}</p>` : ''}
    ${marked.parse(p.body_md || '')}
    <div style="margin-top:18px;display:flex;gap:8px;flex-wrap:wrap"><a class="btn green" href="/papers">Practise previous year papers</a><a class="btn ghost" href="/course">See course contents</a></div>
  </article></div>`;
  const jsonld = [{ '@context': 'https://schema.org', '@type': 'Article', headline: p.title, description: p.description || '', dateModified: new Date(p.updated_at).toISOString(),
    datePublished: new Date(p.created_at).toISOString(), author: { '@type': 'Organization', name: cfg.SITE_NAME }, publisher: { '@type': 'Organization', name: cfg.SITE_NAME, logo: { '@type': 'ImageObject', url: abs('/fc_logo.png') } },
    mainEntityOfPage: abs(`${base}/${p.slug}`), keywords: p.keywords || undefined }];
  res.send(layout({ req, title: p.seo_title || p.title, description: p.description, path: `${base}/${p.slug}`, body, jsonld, ogType: 'article',
    breadcrumbs: [[kind === 'syllabus' ? 'Syllabus' : 'Articles', base], [p.title, `${base}/${p.slug}`]], noindex: !p.published, scripts: ['/js/static.js'] }));
}
r.get('/syllabus', (req, res) => listPage('syllabus', req, res));
r.get('/syllabus/:slug', (req, res, next) => onePage('syllabus', req, res, next));
r.get('/articles', (req, res) => listPage('article', req, res));
r.get('/articles/:slug', (req, res, next) => onePage('article', req, res, next));

// public attachments (e.g. official syllabus PDF) — only files attached to published pages
r.get('/files/:name', (req, res, next) => {
  const p = db.prepare('SELECT file,file_name,file2,file2_name FROM pages WHERE (file=? OR file2=?) AND published=1').get(req.params.name, req.params.name);
  if (!p) {
    // a free quiz day's PDF: only after that day's live quiz has ended
    const q = db.prepare('SELECT quiz_date, pdf_name FROM quiz_days WHERE pdf_file=?').get(req.params.name);
    if (!q || quiz.dayState(q.quiz_date) !== 'ended') return next();
    return res.download(path.join(cfg.DATA_DIR, 'public', req.params.name), q.pdf_name || req.params.name);
  }
  const name = p.file === req.params.name ? p.file_name : p.file2_name;
  res.download(path.join(cfg.DATA_DIR, 'public', req.params.name), name || req.params.name);
});

// ---------------- previous papers / mock tests catalogue (no questions shown) ----------------
r.get('/papers', (req, res) => {
  const { exam = '', year = '', kind = '' } = req.query;
  const hold = quiz.waiting(db).tests;   // a quiz day's MCQs appear only after that day's live quiz
  let tests = db.prepare(`SELECT t.*, (SELECT COUNT(*) FROM questions q WHERE q.test_id=t.id) n FROM tests t WHERE t.published=1 ORDER BY t.year DESC, t.id DESC`).all().filter(t => !hold.has(t.id));
  const exams = [...new Set(tests.map(t => t.exam).filter(Boolean))].sort();
  const years = [...new Set(tests.map(t => t.year).filter(Boolean))].sort((a, b) => b - a);
  tests = tests.filter(t => (!exam || t.exam === exam) && (!year || String(t.year) === year) && (!kind || t.kind === kind));
  const sel = (name, opts, cur, all) => `<select name="${name}"><option value="">${all}</option>${opts.map(o => `<option ${String(o[0]) === cur ? 'selected' : ''} value="${esc(o[0])}">${esc(o[1])}</option>`).join('')}</select>`;
  const body = `<div class="wrap"><h1>Food Safety Officer previous year papers and mock tests</h1>
  <p class="muted">Attempt FSSAI CFSO, TN MRB FSO and state FSO previous year papers as real CBT exams. Get your rank, percentile and detailed solutions. ${tests.length} tests.</p>
  <form class="filters" method="get" action="/papers">${sel('exam', exams.map(e => [e, e]), exam, 'All exams')}${sel('year', years.map(y => [y, y]), year, 'All years')}${sel('kind', Object.entries(kinds), kind, 'All types')}<button class="btn" style="flex:0">Filter</button></form>
  <div class="card" style="padding:0">${tests.map(t => `<div class="test-row"><div class="meta"><a href="${testPath(t)}"><b>${esc(t.title)}</b></a><div class="small muted">${t.year || ''} · ${kinds[t.kind] || t.kind} · ${t.n} questions · ${t.duration_min} min</div></div>
    ${t.free ? '<span class="pill free">FREE</span>' : '<span class="pill">Premium</span>'}<a class="btn small" href="${testPath(t)}">View</a></div>`).join('') || '<div style="padding:16px" class="muted">No tests found.</div>'}</div></div>`;
  res.send(layout({ req, title: `FSO Previous Year Question Papers and Mock Tests${exam ? ' – ' + exam : ''}${year ? ' ' + year : ''}`,
    description: 'Online FSO previous year question papers and mock tests: TN MRB FSO, FSSAI CFSO, Gujarat, Kerala, Odisha, Meghalaya and other state Food Safety Officer exams, in a real CBT exam interface with solutions.',
    path: '/papers' + (exam || year || kind ? '?' + new URLSearchParams(Object.fromEntries(Object.entries({ exam, year, kind }).filter(([, v]) => v))).toString() : ''), body,
    breadcrumbs: [['Previous papers', '/papers']], scripts: ['/js/static.js'] }));
});

r.get('/papers/:idslug', (req, res, next) => {
  const id = parseInt(req.params.idslug, 10);
  const t = db.prepare('SELECT * FROM tests WHERE id=? AND published=1').get(id);
  if (!t || quiz.waiting(db).tests.has(t.id)) return next();
  if (req.params.idslug !== `${t.id}-${slugify(t.title)}`) return res.redirect(301, testPath(t));
  const n = db.prepare('SELECT COUNT(*) c FROM questions WHERE test_id=?').get(t.id).c;
  const secs = db.prepare('SELECT s.name,(SELECT COUNT(*) FROM questions q WHERE q.section_id=s.id) n FROM sections s WHERE s.test_id=? ORDER BY ord').all(t.id);
  const desc = t.description || `${t.title}: ${n} questions, ${t.duration_min} minutes, +${t.marks_per_q}/−${t.neg_mark} marking. Attempt it online in a real CBT exam interface, then get your rank, percentile and detailed explanations from Food Catalysts.`;
  const body = `<div class="wrap" style="max-width:900px"><div class="card"><h1>${esc(t.title)}</h1><p>${esc(desc)}</p>
    <table style="max-width:560px"><tr><th>Exam</th><td>${esc(t.exam || '—')}</td></tr><tr><th>Year</th><td>${t.year || '—'}</td></tr><tr><th>Type</th><td>${kinds[t.kind] || t.kind}</td></tr>
    <tr><th>Questions</th><td>${n}</td></tr><tr><th>Duration</th><td>${t.duration_min} minutes</td></tr><tr><th>Marking</th><td>+${t.marks_per_q} correct, −${t.neg_mark} wrong</td></tr>
    ${secs.length ? `<tr><th>Sections</th><td>${secs.map(s => `${esc(s.name)} (${s.n})`).join(', ')}</td></tr>` : ''}<tr><th>Access</th><td>${t.free ? 'Free' : 'Premium (included in the test series)'}</td></tr></table>
    <p class="small muted">Questions are shown only during the test. Solutions open inside your account after you submit.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn green" href="/instructions?t=${t.id}">Attempt now</a>${t.free ? '' : '<a class="btn ghost" href="/catalyst-batch-1">Unlock all tests</a>'}</div></div>
    <h2>More tests</h2><div class="card" style="padding:0">${db.prepare('SELECT * FROM tests WHERE published=1 AND id<>? AND (exam=? OR year=?) ORDER BY year DESC LIMIT 12').all(t.id, t.exam, t.year)
      .filter(x => !quiz.waiting(db).tests.has(x.id)).slice(0, 6).map(x => `<div class="test-row"><div class="meta"><a href="${testPath(x)}"><b>${esc(x.title)}</b></a></div></div>`).join('') || '<div style="padding:12px"><a href="/papers">All tests</a></div>'}</div></div>`;
  const jsonld = [{ '@context': 'https://schema.org', '@type': 'LearningResource', name: t.title, description: desc, learningResourceType: 'Practice test', educationalUse: 'assessment',
    educationalLevel: 'Professional exam', inLanguage: 'en', timeRequired: `PT${t.duration_min}M`, isAccessibleForFree: !!t.free, provider: { '@type': 'Organization', name: cfg.SITE_NAME, url: abs('/') }, url: abs(testPath(t)) }];
  res.send(layout({ req, title: `${t.title}: Online Mock Test with Solutions`, description: desc, path: testPath(t), body, jsonld,
    breadcrumbs: [['Previous papers', '/papers'], [t.title, testPath(t)]], scripts: ['/js/static.js'] }));
});


// ---------------- FREE: Telegram quiz materials & videos, demo classes, YouTube classes ----------------
function ytEmbed(url) {
  try {
    const u = new URL(url);
    const list = u.searchParams.get('list');
    let id = u.searchParams.get('v');
    if (!id && /youtu\.be$/.test(u.hostname)) id = u.pathname.slice(1);
    if (!id) { const m = u.pathname.match(/\/(?:shorts|live|embed)\/([\w-]{6,})/); if (m) id = m[1]; }
    if (id) return { src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}${list ? '?list=' + encodeURIComponent(list) : ''}`, thumb: `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg` };
    if (list) return { src: `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(list)}` };
  } catch (_) {}
  return null;
}
const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const niceDate = d => new Date(d + 'T00:00:00+05:30').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const joinButtons = () => `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0">
  <a class="btn" href="${esc(cfg.TELEGRAM_URL)}" target="_blank" rel="noopener"><img class="telegram-icon" src="/icons/telegram.svg?v=2" alt="" width="20" height="20" loading="lazy"> Join the Telegram channel</a>
  <a class="btn ghost" href="${esc(cfg.TELEGRAM_DISCUSSION_URL)}" target="_blank" rel="noopener">💬 Quiz discussion group</a>
  <a class="btn red" href="${esc(cfg.YOUTUBE_URL)}" target="_blank" rel="noopener">▶ Subscribe on YouTube</a></div>`;

r.get('/free-quiz', (req, res) => {
  const days = db.prepare(`SELECT q.*, t.published tpub, t.title ttitle, (SELECT COUNT(*) FROM questions x WHERE x.test_id=q.test_id) tq,
      v.status vstatus, v.duration_s FROM quiz_days q LEFT JOIN tests t ON t.id=q.test_id LEFT JOIN videos v ON v.id=q.video_id ORDER BY q.day`).all();
  // materials (MCQs, video, PDF) are shown only after that day's live quiz has ended, so nothing is given away early
  for (const d of days) {
    d.state = quiz.dayState(d.quiz_date);
    if (d.state !== 'ended') { d.test_id = null; d.video_id = null; d.youtube_url = null; d.pdf_file = null; }
  }
  const today = istToday();
  const first = days[0], last = days[days.length - 1];
  const videos = days.filter(d => (d.video_id && d.vstatus === 'ready') || d.youtube_url);
  const body = `<div class="wrap">
  <div class="hero"><img src="/fc_logo.png" alt="Food Catalysts" width="110" height="110"><div style="flex:1;min-width:260px">
    <div class="pill free" style="background:var(--gold);color:var(--navy)">100% FREE</div>
    <h1 style="margin-top:8px">Telegram Quiz Materials &amp; Videos: ${esc(cfg.QUIZ_CHALLENGE_TITLE)}</h1>
    <div>For <b>TNFSO 2027 · FSSAI CFSO 2027 · FSSAI Technical Officer 2027</b>. A live quiz on Telegram every day at <b>${esc(cfg.QUIZ_TIME)}</b>.
    Afterwards, the day's MCQs and the explanation video are added here for practice.${first ? ` Challenge period: <b>${niceDate(first.quiz_date)} – ${niceDate(last.quiz_date)}</b>.` : ''}</div>
    ${joinButtons()}</div></div>
  <div class="stats"><div><b>30</b>MCQs every day</div><div><b>${days.length * 30 || 900}</b>questions in ${days.length || 30} days</div><div><b>PYQs + practice</b>topic-wise</div><div><b>Explanations</b>for every question</div><div><b>Weekly</b>mixed revision tests</div></div>
  <h2>How to take part</h2><div class="card"><ol style="margin:0">
    <li>Join the Food Catalysts Telegram channel and the discussion group, where the quiz runs.</li>
    <li>Take the quiz every day at ${esc(cfg.QUIZ_TIME)}: 30 questions, 30 seconds each. Toppers are announced right after the quiz.</li>
    <li>Missed it, or want to revise? Take the same day's MCQs here as a timed test, then watch the explanation video.</li>
    <li>Track your progress. Every quiz you take here shows your score, rank and solutions.</li></ol>
    <p class="small muted" style="margin-bottom:0">Subjects: Food Laws (FSS Act, Rules, Regulations and FSSAI) · Food Microbiology · Food Preservation and Processing.</p></div>
  ${videos.length ? `<h2>Latest explanation videos</h2><div class="grid">${videos.slice(-3).reverse().map(d => {
      const yt = d.youtube_url && ytEmbed(d.youtube_url);
      return `<div class="card"><b style="color:var(--navy)">Day ${d.day}: ${esc(d.topic)}</b>
        ${yt ? `<div class="yt" style="margin-top:8px"><iframe src="${esc(yt.src)}" title="Day ${d.day} explanation" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe></div>` : ''}
        ${d.video_id && d.vstatus === 'ready' ? `<a class="btn small" style="margin-top:8px" href="/watch?v=${d.video_id}">▶ Watch on Food Catalysts${d.duration_s ? ' (' + Math.round(d.duration_s / 60) + ' min)' : ''}</a>` : ''}</div>`;
    }).join('')}</div>` : ''}
  <h2>30-day topic roadmap</h2>
  <div class="card" style="padding:0">${days.map(d => {
      const rev = /revision|grand test/i.test(d.topic);
      const past = d.quiz_date < today, isToday = d.quiz_date === today;
      const acts = [];
      if (d.test_id && d.tpub) acts.push(`<a class="btn small green" href="/instructions?t=${d.test_id}">📝 Take Day ${d.day} MCQs${d.tq ? ' (' + d.tq + ')' : ''}</a>`);
      if (d.video_id && d.vstatus === 'ready') acts.push(`<a class="btn small" href="/watch?v=${d.video_id}">▶ Explanation video</a>`);
      if (d.youtube_url) acts.push(`<a class="btn small ghost" href="${esc(d.youtube_url)}" target="_blank" rel="noopener">YouTube</a>`);
      if (d.pdf_file) acts.push(`<a class="btn small ghost" href="/files/${esc(d.pdf_file)}" rel="nofollow">📄 Day ${d.day} PDF</a>`);
      if (!acts.length) acts.push(d.state === 'live' ? `<a class="btn small gold" href="${esc(cfg.TELEGRAM_DISCUSSION_URL)}" target="_blank" rel="noopener">🔴 Live now on Telegram, join</a>`
        : isToday && d.state === 'upcoming' ? `<a class="btn small gold" href="${esc(cfg.TELEGRAM_DISCUSSION_URL)}" target="_blank" rel="noopener">🔴 Live today at ${esc(cfg.QUIZ_TIME)}, join on Telegram</a>`
        : d.state === 'ended' || past ? '<span class="pill locked">⏳ Materials uploading soon</span>' : `<span class="pill">On Telegram · ${esc(cfg.QUIZ_TIME)}</span>`);
      return `<div class="day ${rev ? 'rev' : ''}"><div class="d">Day ${d.day}<small>${new Date(d.quiz_date + 'T00:00:00+05:30').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}</small></div>
        <div><b>${esc(d.topic)}</b>${isToday ? ' <span class="pill free">TODAY</span>' : ''}</div><div class="acts">${acts.join('')}</div></div>`;
    }).join('') || '<div style="padding:14px" class="muted">The roadmap will be published soon.</div>'}</div>
  <p class="small muted">The daily MCQs and videos are free. Create a free account to take the tests and watch the videos, so your scores and progress are saved.</p>
  <div class="card" style="margin-top:16px;background:var(--cream)"><b>Want the complete preparation?</b> The FSO Complete Course includes chapter-wise notes, the PYQ Explanation Books for 57 papers, recorded classes and full-length CBT mock tests.
    <div style="margin-top:10px"><a class="btn green" href="/catalyst-batch-1">See the course</a> <a class="btn ghost" href="/course">Course contents</a></div></div>
  </div>`;
  const jsonld = [{ '@context': 'https://schema.org', '@type': 'Course', name: `${cfg.QUIZ_CHALLENGE_TITLE}: Telegram Quiz Materials & Videos (Free)`, isAccessibleForFree: true,
    description: 'Free daily 30-MCQ quiz for TNFSO, FSSAI CFSO and Technical Officer 2027, with explanation videos and practice tests.',
    provider: { '@type': 'Organization', name: cfg.SITE_NAME, sameAs: abs('/') }, offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR', category: 'Free' },
    hasCourseInstance: { '@type': 'CourseInstance', courseMode: 'Online', ...(first ? { startDate: first.quiz_date, endDate: last.quiz_date } : {}) } }];
  res.send(layout({ req, title: 'Free Daily FSO Quiz: TNFSO, FSSAI CFSO & Technical Officer 2027 | Telegram Quiz Materials & Videos',
    description: `Free 30-day daily quiz challenge: 30 MCQs every day at ${cfg.QUIZ_TIME} on Telegram for TNFSO, FSSAI CFSO and Technical Officer 2027. PYQs and practice MCQs with explanation videos.`,
    path: '/free-quiz', body, jsonld, breadcrumbs: [['Free quiz materials and videos', '/free-quiz']], scripts: ['/js/static.js'] }));
});

r.get('/demo-classes', (req, res) => {
  const demos = db.prepare("SELECT * FROM links WHERE category='demo' ORDER BY ord, id").all();
  const hosted = db.prepare("SELECT v.id, v.title, v.duration_s FROM videos v WHERE v.free=1 AND v.status='ready' AND v.id NOT IN (SELECT video_id FROM quiz_days WHERE video_id IS NOT NULL) ORDER BY v.ord, v.id").all();
  const body = `<div class="wrap"><h1>Free demo classes</h1><p class="muted">Watch sample classes from the Food Catalysts FSO course before you join.</p>${joinButtons()}
    <div class="grid">${demos.map(d => { const yt = ytEmbed(d.url); return `<div class="card"><b style="color:var(--navy)">${esc(d.title)}</b>${d.note ? `<div class="small muted">${esc(d.note)}</div>` : ''}
      ${yt ? `<div class="yt" style="margin-top:8px"><iframe src="${esc(yt.src)}" title="${esc(d.title)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe></div>` : `<a class="btn small" href="${esc(d.url)}" target="_blank" rel="noopener">Open</a>`}</div>`; }).join('')}
    ${hosted.map(v => `<div class="card"><b style="color:var(--navy)">${esc(v.title)}</b><div class="small muted">${v.duration_s ? (v.duration_s < 60 ? 'under 1 min' : Math.round(v.duration_s / 60) + ' min') + ' · ' : ''}free with a free account</div><a class="btn small" style="margin-top:10px" href="/watch?v=${v.id}">▶ Watch demo</a></div>`).join('')}</div>
    ${!demos.length && !hosted.length ? `<div class="card">Watch our free classes on <a href="${esc(cfg.YOUTUBE_URL)}" target="_blank" rel="noopener">YouTube</a> and try the free daily quiz on <a href="${esc(cfg.TELEGRAM_URL)}" target="_blank" rel="noopener">Telegram</a>.</div>` : ''}
    <div style="margin-top:16px"><a class="btn green" href="/catalyst-batch-1">Join the full course</a> <a class="btn ghost" href="/free-quiz">Free daily quiz</a></div></div>`;
  res.send(layout({ req, title: 'Free Demo Classes: Food Safety Officer (TNFSO, FSSAI CFSO)', description: 'Free demo classes from the Food Catalysts FSO course: FSS Act, food microbiology, food preservation and more.',
    path: '/demo-classes', body, breadcrumbs: [['Demo classes', '/demo-classes']], scripts: ['/js/static.js'] }));
});

r.get('/youtube-classes', (req, res) => {
  const series = db.prepare("SELECT * FROM links WHERE category='series' ORDER BY ord, id").all();
  const body = `<div class="wrap"><h1>YouTube classes and series</h1><p class="muted">Free classes on the Food Catalysts YouTube channel, organised as series.</p>${joinButtons()}
    <div class="grid youtube-series-grid">${series.map(d => { const yt = ytEmbed(d.url); return `<div class="card"><b style="color:var(--navy)">${esc(d.title)}</b>${d.note ? `<div class="small muted">${esc(d.note)}</div>` : ''}
      ${yt ? `<div class="yt" style="margin-top:8px"><iframe src="${esc(yt.src)}" title="${esc(d.title)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe></div>` : ''}
      <a class="btn small red" style="margin-top:10px" href="${esc(d.url)}" target="_blank" rel="noopener">▶ Open on YouTube</a></div>`; }).join('') || `<div class="card">Visit our channel: <a href="${esc(cfg.YOUTUBE_URL)}" target="_blank" rel="noopener">${esc(cfg.YOUTUBE_URL)}</a></div>`}</div></div>`;
  res.send(layout({ req, title: 'YouTube Classes: FSO Exam Series by Food Catalysts', description: 'Free YouTube class series for TN FSO and FSSAI CFSO: PYQ explanations, daily MCQ explanations, FSS Act, microbiology and food preservation.',
    path: '/youtube-classes', body, breadcrumbs: [['YouTube classes', '/youtube-classes']], scripts: ['/js/static.js'] }));
});

// ---------------- sitemap and robots ----------------
r.get('/sitemap.xml', (req, res) => {
  const urls = [['/'], ['/free-quiz'], ['/demo-classes'], ['/youtube-classes'], ['/course'], ['/papers'], ['/syllabus'], ['/articles']];
  const hold = quiz.waiting(db).tests;
  for (const t of db.prepare('SELECT id,title,created_at FROM tests WHERE published=1').all()) if (!hold.has(t.id)) urls.push([testPath(t), t.created_at]);
  const { productUrl } = require('../lib/store');
  for (const p of db.prepare("SELECT * FROM products WHERE active=1 AND slug IS NOT NULL").all()) urls.push([productUrl(p), p.created_at]);
  for (const u of ['/materials', '/mock-tests', '/video-classes', '/compare', '/free', '/about', '/faq', '/contact', '/results', '/legal/terms', '/legal/privacy', '/legal/refund', '/legal/shipping', '/legal/pricing', '/legal/disclaimer']) urls.push([u]);
  for (const p of db.prepare('SELECT kind,slug,updated_at FROM pages WHERE published=1').all()) urls.push([`/${p.kind === 'syllabus' ? 'syllabus' : 'articles'}/${p.slug}`, p.updated_at]);
  const unique = new Map();
  for (const [url, changed] of urls) if (!unique.has(url)) unique.set(url, changed);
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...unique].map(([u, t]) => {
    const date = t && new Date(t);
    return `<url><loc>${esc(abs(u))}</loc>${date && !Number.isNaN(date.getTime()) ? `<lastmod>${date.toISOString().slice(0, 10)}</lastmod>` : ''}</url>`;
  }).join('\n')}\n</urlset>`);
});
r.get('/robots.txt', (req, res) => {
  if (!cfg.LIVE_SITE || !/^https:\/\/[^/]+\.[^/]+/.test(cfg.BASE_URL)) return res.type('text/plain').send('User-agent: *\nDisallow: /\n');
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\nDisallow: /files/\nDisallow: /media/\n\nSitemap: ${abs('/sitemap.xml')}\n`);
});

module.exports = r;
