(async () => {
  await FC.requireLogin();
  const { attempts, topics } = await FC.api('/api/me/performance');
  const e = FC.esc, box = document.getElementById('box');
  if (!attempts.length) { box.innerHTML = '<div class="card"><p style="margin-top:0">Take a mock test to see your score trend, accuracy and weak topics here.</p><a class="btn" href="/tests">Go to mock tests</a></div>'; return; }
  // score trend (SVG line chart, % of maximum marks)
  const W = 640, H = 220, P = 34, n = attempts.length;
  const x = i => P + (n === 1 ? (W - 2 * P) / 2 : i * (W - 2 * P) / (n - 1)), y = v => H - P - v * (H - 2 * P) / 100;
  const pts = attempts.map((a, i) => `${x(i)},${y(a.pct)}`).join(' ');
  const svg = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="Score trend">
    ${[0, 25, 50, 75, 100].map(v => `<line x1="${P}" x2="${W - P}" y1="${y(v)}" y2="${y(v)}" stroke="#ece4d3"/><text x="${P - 6}" y="${y(v) + 4}" font-size="11" text-anchor="end" fill="#6c6478">${v}%</text>`).join('')}
    <polyline points="${pts}" fill="none" stroke="#2B1745" stroke-width="3" stroke-linejoin="round"/>
    ${attempts.map((a, i) => `<circle cx="${x(i)}" cy="${y(a.pct)}" r="5" fill="#C4F56B" stroke="#2B1745" stroke-width="2"><title>${e(a.title)}: ${a.pct}%</title></circle>`).join('')}</svg>`;
  const avg = k => Math.round(attempts.reduce((s, a) => s + a[k], 0) / n);
  box.innerHTML = `<div class="tiles"><div class="card" style="text-align:center"><div style="font-size:26px">📈</div>Average score<b style="display:block;font:800 22px var(--head);color:var(--purple)">${avg('pct')}%</b></div>
    <div class="card" style="text-align:center"><div style="font-size:26px">🎯</div>Accuracy<b style="display:block;font:800 22px var(--head);color:var(--purple)">${avg('accuracy')}%</b></div>
    <div class="card" style="text-align:center"><div style="font-size:26px">⏱</div>Time per question<b style="display:block;font:800 22px var(--head);color:var(--purple)">${avg('secPerQ')}s</b></div></div>
    <div class="card"><b style="font-family:var(--head);color:var(--purple)">Score trend</b>${svg}</div>
    ${topics.length ? `<div class="card" style="margin-top:14px"><b style="font-family:var(--head);color:var(--purple)">Topic-wise accuracy</b>${topics.map(t => `<div style="margin-top:10px"><div style="display:flex;justify-content:space-between;gap:10px"><span>${e(t.topic)}</span><b>${t.acc}%</b></div><div class="prog"><i style="width:${t.acc}%;${t.acc < 50 ? 'background:var(--amber)' : ''}"></i></div></div>`).join('')}</div>` : ''}
    <h2>All attempts</h2><div class="card" style="padding:0;overflow:auto"><table><tr><th>Test</th><th>Date</th><th>Score</th><th>Accuracy</th><th></th></tr>${attempts.slice().reverse().map(a => `<tr><td>${e(a.title)}</td><td>${FC.date(a.submitted_at)}</td><td>${a.score} / ${a.max}</td><td>${a.accuracy}%</td><td><a class="btn small" href="/result?a=${a.id}">Result</a></td></tr>`).join('')}</table></div>`;
})().catch(e => FC.show(document.getElementById('msg'), e.message));
