(async () => {
  await FC.requireLogin();
  await FC.topbar('/classes');
  const msg = document.getElementById('msg');
  try {
    const [{ videos, chapters }, live] = await Promise.all([FC.api('/api/video/list'), FC.api('/api/video/live/list')]);
    const off = live.serverNow - Date.now();
    const L = document.getElementById('live');
    const upcoming = live.sessions.filter(s => s.endsAt + 30 * 60000 > live.serverNow);
    const past = live.sessions.filter(s => s.endsAt + 30 * 60000 <= live.serverNow && s.recording_video_id);
    function renderLive() {
      const t = Date.now() + off;
      L.innerHTML = (upcoming.map(s => {
        const open = t >= s.joinOpensAt && t <= s.endsAt + 30 * 60000;
        return `<div class="test-row"><div class="meta"><b>${FC.esc(s.title)}</b><div class="small muted">${FC.date(s.starts_at)} · ${s.duration_min} min · ${FC.esc(s.platform)}</div></div>
          ${open ? `<button class="btn small green" data-join="${s.id}">Join now</button>` : `<span class="pill">Join link opens 15 min before</span>`}</div>`;
      }).join('') + past.map(s => `<div class="test-row"><div class="meta"><b>${FC.esc(s.title)}</b><div class="small muted">${FC.date(s.starts_at)} · recording available</div></div><a class="btn small" href="/watch?v=${s.recording_video_id}">Watch recording</a></div>`).join(''))
        || '<div style="padding:14px" class="muted">No live sessions scheduled. Watch the Telegram channel for announcements.</div>';
      L.querySelectorAll('[data-join]').forEach(b => b.onclick = async () => {
        try { const r = await FC.api(`/api/video/live/${b.dataset.join}/join`); window.open(r.link, '_blank', 'noopener'); } catch (e) { FC.show(msg, e.message); }
      });
    }
    renderLive(); setInterval(renderLive, 30000);
    // only the classes this student can watch (bought or free); other courses' classes are not listed here
    const V = document.getElementById('vids');
    const mineVids = videos.filter(v => v.access);
    const groups = [...chapters.map(c => ({ key: c.id, name: `${c.unit}: ${c.title}`, mine: c.mine })), { key: null, name: chapters.length ? 'Other classes' : 'Classes' }];
    const fmt = s => !s ? '' : s < 60 ? 'under 1 min' : `${Math.round(s / 60)} min`;
    V.innerHTML = groups.map(g => {
      const list = mineVids.filter(v => (v.chapter_id || null) === g.key);
      if (!list.length) return g.key && g.mine ? `<div class="card" style="margin-bottom:10px"><b>${FC.esc(g.name)}</b> <span class="pill locked">⏳ Classes will be uploaded soon</span></div>` : '';
      return `<div class="card" style="margin-bottom:10px;padding:0"><div style="padding:12px 16px"><b style="color:var(--navy)">${FC.esc(g.name)}</b></div>${list.map(v => `<div class="test-row"><div class="meta">▶ ${FC.esc(v.title)} <span class="small muted">${fmt(v.duration_s)}</span></div>
        ${v.free ? '<span class="pill free">FREE</span>' : ''}<a class="btn small" href="/watch?v=${v.id}">Watch</a></div>`).join('')}</div>`;
    }).join('') || `<div class="card"><b>No classes yet.</b><p class="muted" style="margin:6px 0 12px">Classes you buy appear here. You can also watch the free demo classes.</p>
      <a class="btn small" href="/catalyst-batch-1">See courses</a> <a class="btn small ghost" href="/demo-classes">Free demo classes</a></div>`;
  } catch (e) { FC.show(msg, e.message); }
})();
