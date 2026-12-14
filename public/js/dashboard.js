(async () => {
  await FC.requireLogin();
  const d = await FC.api('/api/me/dashboard');
  const e = FC.esc, R = FC.rupees;
  const day = ts => new Date(ts).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const first = d.user.name.split(' ')[0];
  const main = d.products.length ? (d.products.find(p => p.kind === 'batch') || d.products[0]) : null;
  const left = `<div>
    <div class="welcome"><h1>Welcome, ${e(first)} 👋</h1>
      ${main ? `<div>${e(main.title)}${main.validTill ? ` · valid till ${day(main.validTill)}` : ''}${main.isNew ? '<span class="newb">NEW</span>' : ''}</div>` : '<div>You have not bought anything yet. Start with the free resources or Catalyst Batch 1.</div>'}
      ${d.resume ? `<div class="resume"><div style="flex:1"><div class="small" style="opacity:.8">Continue where you stopped</div><b>${e(d.resume.title)}</b><div class="small" style="opacity:.8">${e(d.resume.note)}</div></div><a class="btn lime" href="${e(d.resume.url)}">▶ Resume</a></div>` : ''}
    </div>
    ${(d.paths || []).map(c => {
      const ICON = { book: '📘', video: '🎬', test: '📝' }, ACT = { book: 'Read', video: 'Watch', test: 'Start' };
      const pct = c.total ? Math.round(100 * c.done / c.total) : 0;
      return `<div class="card path-card" style="margin-top:16px"><div style="display:flex;justify-content:space-between;gap:10px;align-items:baseline;flex-wrap:wrap">
        <b style="font-family:var(--head);color:var(--purple)">📍 Your course path: ${e(c.title)}</b><span class="small muted">${c.done} of ${c.total} steps done</span></div>
        <div class="prog" style="margin:8px 0"><i style="width:${pct}%"></i></div>
        ${c.next ? `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:0"><div class="small muted">Study next</div><b>${ICON[c.next.type]} ${e(c.next.title)}</b></div>
          <a class="btn" href="${e(c.next.url)}">${ACT[c.next.type]} ▶</a><a class="btn ghost" href="/my-course?c=${c.id}">See full plan</a></div>`
        : `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><div style="flex:1">🎉 You have finished every step of this course.</div><a class="btn ghost" href="/my-course?c=${c.id}">See full plan</a></div>`}</div>`;
    }).join('')}
    ${d.totalItems ? `<div class="card" style="margin-top:16px"><div style="display:flex;justify-content:space-between;margin-bottom:8px"><b style="font-family:var(--head);color:var(--purple)">Course progress</b><b>${d.progress}%</b></div><div class="prog"><i style="width:${d.progress}%"></i></div><div class="small muted" style="margin-top:6px">Started ${d.started} of ${d.totalItems} classes, books and mocks</div></div>` : ''}
    <div class="tiles"><a href="/classes"><i>🎬</i>Classes<b>${d.counts.classes.done}/${d.counts.classes.total}</b></a><a href="/library"><i>📘</i>Books<b>${d.counts.books.owned}</b><span class="small muted">${d.counts.books.uploaded} ready to read</span></a><a href="/tests"><i>📝</i>Mocks<b>${d.counts.mocks.done}/${d.counts.mocks.total}</b></a></div>
    ${d.nextMock ? `<div class="card" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><div style="flex:1"><div class="small muted">Next mock</div><b style="font-family:var(--head);color:var(--purple)">${e(d.nextMock.title)}</b>${d.nextMock.isNew ? '<span class="newb">NEW</span>' : ''}</div><a class="btn" href="${e(d.nextMock.url || '/instructions?t=' + d.nextMock.id)}">Take mock</a></div>` : ''}
    ${d.weak.length ? `<div class="card" style="margin-top:14px"><b style="font-family:var(--head);color:var(--purple)">Weak areas</b><div class="small muted">From your recent mocks</div>${d.weak.map(w => `<div style="margin-top:10px"><div style="display:flex;justify-content:space-between"><span>${e(w.topic)}</span><b>${w.acc}%</b></div><div class="prog"><i style="width:${w.acc}%;background:var(--amber)"></i></div></div>`).join('')}<a class="small" href="/performance" style="display:inline-block;margin-top:10px">Full performance →</a></div>` : ''}
    <div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap"><h2>My purchases</h2>${d.products.length ? `<a href="/my-courses">Open ${e(d.coursesLabel || 'My Courses')} →</a>` : ''}</div><div class="card" style="padding:4px 18px">${d.products.length ? d.products.map(p => `<div class="lockrow"><span style="font-size:22px">✅</span><div class="t"><b>${e(p.title)}${p.isNew ? '<span class="newb">NEW</span>' : ''}</b><span class="small muted">${p.validTill ? 'Valid till ' + day(p.validTill) : 'No expiry'}</span></div><a class="btn small ghost" href="${p.hasPlan ? '/my-course?c=' + p.id : p.kind === 'book' || p.kind === 'pyq' || p.kind === 'materials' || p.kind === 'chapter_set' || p.kind === 'pyq_combo' ? '/library' : p.kind === 'mock' || p.kind === 'test_series' ? '/tests' : '/classes'}">Open</a></div>`).join('') : `<div style="padding:14px 0"><a class="btn buy" href="/catalyst-batch-1">See Catalyst Batch 1</a> <a class="btn ghost" href="/free">Free resources</a></div>`}</div>
  </div>`;
  const right = `<aside>
    ${d.live.length ? `<div class="card" style="margin-bottom:14px"><b style="font-family:var(--head);color:var(--purple)">📢 Live doubt sessions</b>${d.live.map(l => `<div style="margin-top:8px"><b>${e(l.title)}</b><div class="small muted">${FC.date(l.starts_at)} · ${e(l.platform)}</div></div>`).join('')}<a class="btn small" href="/classes" style="margin-top:10px">Open classes</a></div>` : ''}
    <div class="card" style="margin-bottom:14px"><b style="font-family:var(--head);color:var(--purple)">Announcements</b><div style="margin-top:10px">${d.announcements.map(a => `<div class="ann"><b>${e(a.title)}</b>${a.body ? `<div class="small">${e(a.body)}</div>` : ''}${a.link ? `<a class="small" href="${e(a.link)}">Open →</a>` : ''}</div>`).join('') || '<div class="small muted">No announcements yet.</div>'}</div>
      <a class="btn small" style="background:#229ED9;margin-top:4px" href="https://t.me/FSSAIFSO" target="_blank" rel="noopener"><img class="telegram-icon" src="/icons/telegram.svg?v=2" alt="" width="20" height="20" loading="lazy"> Telegram channel</a></div>
    ${d.locked.length ? `<div class="card"><b style="font-family:var(--head);color:var(--purple)">Unlock more</b>${d.locked.map(p => `<div class="lockrow"><span style="font-size:20px">🔒</span><div class="t"><b>${e(p.title)}</b><span class="small muted">${p.credit ? `Pay only ${R(p.pay)} more (you already paid ${R(p.credit)})` : `Unlock for ${R(p.pay)}`}</span></div><button class="btn small buy" data-buy="${e(p.slug)}">Unlock</button></div>`).join('')}</div>` : ''}
    <div class="card" style="margin-top:14px"><b style="font-family:var(--head);color:var(--purple)">Need help?</b><p class="small" style="margin:6px 0">Ask a doubt in the Telegram group, or contact support.</p><a class="btn small ghost" href="/contact">Help / raise a doubt</a></div>
  </aside>`;
  document.getElementById('dash').innerHTML = left + right;
})().catch(e => FC.show(document.getElementById('msg'), e.message));
