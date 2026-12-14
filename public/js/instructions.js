(async () => {
  await FC.requireLogin();
  await FC.topbar('/tests');
  const msg = document.getElementById('msg');
  const id = Number(FC.qs('t'));
  let d;
  try { d = await FC.api('/api/exam/tests/' + id); } catch (e) { FC.show(msg, e.message); return; }
  const t = d.test;
  // opened from a course: way back to the course and the course steps at the side
  const cid = Number(FC.qs('c')) || null;
  if (cid) FC.coursePath({ cid, type: 'test', id, nowLabel: 'You are here', back: document.getElementById('backlink'),
    side: document.getElementById('side'), wrap: document.getElementById('wwrap') }).catch(() => {});
  document.getElementById('title').textContent = t.title;
  document.getElementById('vlimit').textContent = d.violationLimit;
  document.getElementById('info').innerHTML = `<table style="max-width:560px"><tr><th>Questions</th><td>${t.questions}</td></tr><tr><th>Duration</th><td>${t.duration_min} minutes</td></tr>
    <tr><th>Marking</th><td>+${t.marks_per_q} for each correct answer; −${t.neg_mark} for each wrong answer; 0 for unanswered</td></tr>
    ${d.sections.length ? `<tr><th>Sections</th><td>${d.sections.map(s => `${FC.esc(s.name)} (${s.n})`).join(', ')}</td></tr>` : ''}</table>`;
  if (t.instructions) document.getElementById('extra').innerHTML = `<h2>Test-specific instructions</h2><div class="small" style="white-space:pre-wrap">${FC.esc(t.instructions)}</div>`;
  const start = document.getElementById('start'), agree = document.getElementById('agree');
  if (!d.access) { FC.show(msg, 'This test is part of a paid series. Buy it to attempt.'); agree.disabled = true; return; }
  agree.onchange = () => { start.disabled = !agree.checked; };
  start.onclick = async () => {
    start.disabled = true;
    try {
      if (!FC.isApp) { try { await document.documentElement.requestFullscreen(); } catch (_) {} }
      const r = await FC.api(`/api/exam/tests/${id}/start`, { method: 'POST', body: { course_id: cid } });
      location.href = '/exam?a=' + r.attemptId;
    } catch (e) { FC.show(msg, e.message); start.disabled = false; }
  };
})();
