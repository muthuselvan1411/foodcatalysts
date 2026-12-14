(async () => {
  await FC.requireLogin();
  const aid = Number(FC.qs('a'));
  let r;
  await FC.topbar('/tests');   // the menu highlight is set on the server (Dashboard when the test came from a course)
  try { r = await FC.api(`/api/exam/attempts/${aid}/result`); } catch (e) { FC.show(document.getElementById('msg'), e.message); return; }
  document.getElementById('title').textContent = r.test.title + ' — Result';
  const pct = r.maxMarks ? Math.max(0, Math.round(100 * r.score / r.maxMarks)) : 0;
  const mins = Math.floor(r.attempt.timeTaken_s / 60), secs = r.attempt.timeTaken_s % 60;
  const reason = { time_up: 'Submitted automatically when time ran out.', violations: 'Submitted automatically after repeated exits from the exam screen.', candidate: '' }[r.attempt.reason] || '';
  document.getElementById('res').innerHTML = `
  ${reason ? `<div class="msg err" style="display:block">${reason}</div>` : ''}
  <div class="card"><div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">
    <div class="stat"><b>${r.score} / ${r.maxMarks}</b><span class="muted small">Score</span></div>
    <div class="stat"><b>${r.rank} / ${r.candidates}</b><span class="muted small">Rank</span></div>
    <div class="stat"><b>${r.percentile}</b><span class="muted small">Percentile</span></div>
    <div class="stat"><b>${r.accuracy}%</b><span class="muted small">Accuracy</span></div>
    <div class="stat"><b>${mins}m ${secs}s</b><span class="muted small">Time taken</span></div></div>
    <div class="bar" style="margin-top:8px"><i style="width:${pct}%"></i></div>
    <div class="small muted" style="margin-top:6px">Correct ${r.correct} · Wrong ${r.wrong} · Not attempted ${r.unattempted} · Topper ${r.topper} · Average ${r.average}</div></div>
  ${r.sections.length > 1 ? `<h2>Section-wise score</h2><div class="card" style="padding:0;overflow:auto"><table><tr><th>Section</th><th>Score</th><th>Correct</th><th>Wrong</th><th>Not attempted</th><th>Questions</th></tr>
    ${r.sections.map(s => `<tr><td>${FC.esc(s.name)}</td><td>${s.score}</td><td>${s.correct}</td><td>${s.wrong}</td><td>${s.un}</td><td>${s.total}</td></tr>`).join('')}</table></div>` : ''}
  <h2>Question map</h2><div class="card"><div class="small muted" style="margin-bottom:8px">Green: correct · Red: wrong · Grey: not attempted · Purple: deleted question. Tap a number to see its solution.</div>
    <div class="qmap">${r.perQ.map(q => `<a class="${q.result}" href="/review?a=${aid}&n=${q.n}" title="${q.time_s}s">${q.n}</a>`).join('')}</div></div>
  <h2>Time spent</h2><div class="card small">Slowest questions: ${[...r.perQ].sort((a, b) => b.time_s - a.time_s).slice(0, 8).map(q => `Q${q.n} (${q.time_s}s, ${q.result})`).join(' · ')}</div>
  <div style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="/review?a=${aid}&n=1">View solutions</a>${r.attempt.courseId ? `<a class="btn ghost" id="backcourse" href="/my-course?c=${r.attempt.courseId}">← Back to course</a>` : '<a class="btn ghost" href="/tests">More tests</a>'}<a class="btn green" id="shareWa" target="_blank" rel="noopener">Share score on WhatsApp</a><a class="btn ghost" id="shareTg" target="_blank" rel="noopener">Share on Telegram</a></div>`;
  // the test was started from a course: way back, the course steps at the side, and the next step above the score
  const back = document.getElementById('backlink');
  const cid = r.attempt.courseId;
  if (cid) FC.coursePath({ cid, type: 'test', id: r.attempt.testId, nowLabel: 'Just finished', markDone: true, back,
    side: document.getElementById('side'), next: document.getElementById('nextbar'), wrap: document.getElementById('wwrap') })
    .then(p => { const b = document.getElementById('backcourse'); if (b) b.textContent = '← Back to ' + p.course.title; })
    .catch(() => {});
  else back.hidden = false;
  const shareText = `I scored ${r.score}/${r.maxMarks} (rank ${r.rank}) in "${r.test.title}" on Food Catalysts, a real CBT mock test for Food Safety Officer exams. Try it free:`;
  const url = location.origin + '/papers';
  document.getElementById('shareWa').href = 'https://wa.me/?text=' + encodeURIComponent(shareText + ' ' + url);
  document.getElementById('shareTg').href = 'https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(shareText);
})();
