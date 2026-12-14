// A course the student owns: its chapters, sub-chapters, books, classes and mocks in the order set by the admin.
// A chapter with nothing uploaded yet shows "Will be uploaded soon" once, for the whole chapter.
(async () => {
  await FC.requireLogin();
  const e = FC.esc;
  const d = await FC.api('/api/me/course/' + Number(FC.qs('c')));
  const ICON = { book: '📘', video: '🎬', test: '📝' }, KIND = { book: 'Book', video: 'Class', test: 'Mock test' }, ACT = { book: 'Read', video: 'Watch', test: 'Start' };
  const next = d.items.find(x => x.ready && !x.done);
  const pct = d.items.length ? Math.round(100 * d.done / d.items.length) : 0;
  const tree = d.tree || d.items.map((_, i) => ({ i }));
  document.title = d.course.title;

  // every item index inside a chapter (with its sub-chapters)
  const within = list => list.flatMap(n => n.section ? within(n.children) : [n.i]);
  const step = i => { const x = d.items[i]; return `<div class="lockrow">
      <span style="font:800 15px var(--head);color:var(--purple);width:28px;text-align:center">${i + 1}</span><span style="font-size:22px">${x.done ? '✅' : ICON[x.type]}</span>
      <div class="t"><b>${e(x.title)}</b><span class="small muted">${KIND[x.type]}${x.note ? ' · ' + e(x.note) : ''}</span></div>
      ${x.ready ? `<a class="btn small ${x.done ? 'ghost' : ''}" href="${e(x.url)}">${x.done ? 'Open again' : ACT[x.type]}</a>` : '<span class="pill">Coming soon</span>'}</div>`; };
  const soon = s => `<div class="chap-soon">⏳ Will be uploaded soon${s.note ? ' · ' + e(s.note) : ''}. It appears here by itself; you do not pay again.</div>`;
  const status = (s, idx) => {
    const ready = idx.filter(i => d.items[i].ready);
    if (!ready.length) return '<span class="pill locked">⏳ Uploaded soon</span>';
    const done = idx.filter(i => d.items[i].done).length;
    return done === idx.length ? '<span class="pill free">✓ Done</span>' : `<span class="small muted">${done} of ${idx.length} done</span>`;
  };
  const render = (list, depth) => list.map(n => {
    if (!n.section) return step(n.i);
    const s = n.section, idx = within(n.children), empty = !idx.some(i => d.items[i].ready);
    const body = empty ? soon(s) : render(n.children, depth + 1);
    const open = next ? idx.includes(d.items.indexOf(next)) : tree.filter(x => x.section).length === 1;   // the chapter / sub-chapter you are on
    if (depth) return `<details class="subchap" ${open ? 'open' : ''}><summary class="subchap-h"><b>${e(s.no)} ${e(s.title)}</b>${status(s, idx)}</summary>${body}</details>`;
    return `<details class="chap" ${open ? 'open' : ''}><summary><span class="chap-no">Chapter ${e(s.no)}</span><b>${e(s.title)}</b>${status(s, idx)}</summary><div class="chap-body">${body}</div></details>`;
  }).join('');
  // items that are not in any chapter sit in a plain card; chapters are cards of their own
  const blocks = []; let loose = [];
  for (const n of tree) { if (n.section) { if (loose.length) blocks.push(loose); loose = []; blocks.push(n); } else loose.push(n); }
  if (loose.length) blocks.push(loose);
  const planHtml = blocks.map(b => Array.isArray(b) ? `<div class="card" style="padding:4px 18px;margin-bottom:10px">${render(b, 0)}</div>` : render([b], 0)).join('');

  document.getElementById('course').innerHTML = `<h1 style="margin-bottom:4px">${e(d.course.title)}</h1>${d.course.tagline ? `<p class="muted" style="margin-top:0">${e(d.course.tagline)}</p>` : ''}
    ${d.items.length ? `<div class="card" style="margin:14px 0"><div style="display:flex;justify-content:space-between;margin-bottom:8px"><b style="font-family:var(--head);color:var(--purple)">Your progress</b><b>${d.done} of ${d.items.length} done</b></div>
      <div class="prog"><i style="width:${pct}%"></i></div>
      ${next ? `<div style="display:flex;gap:10px;align-items:center;margin-top:12px;flex-wrap:wrap"><div style="flex:1"><div class="small muted">Next step${next.chapter ? ' · ' + e(next.chapter) : ''}</div><b>${ICON[next.type]} ${e(next.title)}</b></div><a class="btn" href="${e(next.url)}">${ACT[next.type]} ▶</a></div>` : '<div class="small" style="margin-top:10px">🎉 You have finished every step that is ready. Revise with the mocks again before the exam.</div>'}</div>` : ''}
    ${tree.length ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><h2>Course plan</h2>
      ${tree.some(n => n.section) ? '<span><button type="button" class="btn small ghost" data-all="1">Open all</button> <button type="button" class="btn small ghost" data-all="0">Close all</button></span>' : ''}</div>${planHtml}`
    : '<div class="card muted">The course plan will appear here soon.</div>'}
    ${d.included.length ? `<h2>Also included</h2><div class="card" style="padding:4px 18px">${d.included.map(c => `<div class="lockrow"><span style="font-size:22px">📦</span><div class="t"><b>${e(c.title)}</b><span class="small muted">${c.items ? c.items + ' steps' : 'Open from the Library, Classes or Tests pages'}</span></div>
      <a class="btn small ghost" href="${c.items ? '/my-course?c=' + c.id : '/library'}">Open</a></div>`).join('')}</div>` : ''}`;
  document.querySelectorAll('[data-all]').forEach(b => { b.onclick = () => document.querySelectorAll('details.chap, details.subchap').forEach(x => { x.open = b.dataset.all === '1'; }); });
  // way back: the student's courses page (its name is set by the admin)
  const back = document.querySelector('.backbar a');
  if (back) { back.href = '/my-courses'; back.textContent = '← Back to ' + (d.label || 'My Courses'); }
})().catch(x => FC.show(document.getElementById('msg'), x.message));
