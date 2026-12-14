// "My Courses" (the name is a setting): every course the student has, with progress, chapters and the next step.
(async () => {
  await FC.requireLogin();
  const e = FC.esc;
  const d = await FC.api('/api/me/courses');
  const ICON = { book: '📘', video: '🎬', test: '📝' }, ACT = { book: 'Read', video: 'Watch', test: 'Start' };
  const day = ts => new Date(ts).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const label = d.label || 'My Courses';
  document.title = label + ' | Food Catalysts';
  const what = c => [c.chapters ? `${c.chapters} chapter${c.chapters === 1 ? '' : 's'}` : '', c.counts.video ? `🎬 ${c.counts.video} class${c.counts.video === 1 ? '' : 'es'}` : '',
    c.counts.book ? `📘 ${c.counts.book} book${c.counts.book === 1 ? '' : 's'}` : '', c.counts.test ? `📝 ${c.counts.test} mock${c.counts.test === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
  const card = c => {
    const pct = c.total ? Math.round(100 * c.done / c.total) : 0;
    return `<div class="card course-card" style="border-top:5px solid ${e(/^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#2B1745')}">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:start;flex-wrap:wrap"><div style="flex:1;min-width:200px">
        <b style="font:700 18px var(--head);color:var(--purple)">${e(c.title)}</b>${c.isNew ? '<span class="newb">NEW</span>' : ''}
        ${c.tagline ? `<div class="small muted">${e(c.tagline)}</div>` : ''}
        <div class="small" style="margin-top:4px">${what(c) || '<span class="muted">Contents are being added.</span>'}</div></div>
        <span class="small muted">${c.validTill ? 'Valid till ' + day(c.validTill) : 'No expiry'}</span></div>
      ${c.total ? `<div style="display:flex;justify-content:space-between;margin:10px 0 6px" class="small"><span>Your progress</span><b>${c.done} of ${c.total} done</b></div><div class="prog"><i style="width:${pct}%"></i></div>` : ''}
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:12px">
        ${c.next ? `<div style="flex:1;min-width:200px"><div class="small muted">Study next</div><b>${ICON[c.next.type]} ${e(c.next.title)}</b>${c.next.chapter ? `<div class="small muted">${e(c.next.chapter)}</div>` : ''}</div><a class="btn" href="${e(c.next.url)}">${ACT[c.next.type]} ▶</a>` : '<div style="flex:1"></div>'}
        <a class="btn ${c.next ? 'ghost' : ''}" href="${e(c.url)}">Open course</a></div>
      ${c.included.length ? `<details style="margin-top:12px"><summary class="small"><b>Also included (${c.included.length})</b></summary><div style="margin-top:6px">${c.included.map(x => `<div class="lockrow"><span style="font-size:20px">📦</span>
        <div class="t"><b>${e(x.title)}</b><span class="small muted">${x.total ? `${x.done} of ${x.total} done` : x.chapters ? `${x.chapters} chapters` : 'Open from the Library, Classes or Tests pages'}</span></div><a class="btn small ghost" href="${e(x.url)}">Open</a></div>`).join('')}</div></details>` : ''}</div>`;
  };
  document.getElementById('courses').innerHTML = `<h1 style="margin-bottom:4px">${e(label)}</h1><p class="muted" style="margin-top:0">Everything you have joined. Open a course to study it chapter by chapter, in order.</p>
    ${d.courses.length ? `<div style="display:grid;gap:14px">${d.courses.map(card).join('')}</div>`
    : `<div class="card"><p style="margin-top:0">You have not joined a course yet.</p><a class="btn buy" href="/catalyst-batch-1">See Catalyst Batch 1</a> <a class="btn ghost" href="/free">Free resources</a></div>`}`;
})().catch(x => FC.show(document.getElementById('msg'), x.message));
