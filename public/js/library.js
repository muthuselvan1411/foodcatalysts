// My Books: books not tied to a chapter (PYQ books, explanations …) on the shelf, then "Chapter-wise notes":
// one dropdown per syllabus chapter with every volume and PDF mapped to it (Admin → Books "Unlocked by").
(async () => {
  await FC.requireLogin();
  const d = await FC.api('/api/account/library');
  const e = FC.esc, box = document.getElementById('books');
  if (d.appOnly) FC.show(document.getElementById('msg'), 'Books open only in the Food Catalysts Android app. Install the app from the link shared in your course group.', 'ok');
  const shelf = d.books.filter(b => !b.inChapter);
  let html = '';
  if (shelf.length) html += `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(230px,1fr))">${shelf.map(b => `<div class="pcard lift" style="--c:#2F6FB3"><a href="/viewer?b=${b.id}" style="padding:16px 16px 0;display:block;text-decoration:none">
      <div class="bookcover" style="--c:${/explanation|pyq/i.test(b.title) ? '#2F6FB3' : '#1E9E6A'}"><div class="ch">${/explanation|pyq/i.test(b.title) ? 'PYQ series' : 'Food Catalysts'}</div><div class="t">${e(b.title)}</div><div class="fc"><img src="/fc_logo.png" alt="">FOOD CATALYSTS</div></div></a>
      <div class="bd"><div class="small muted">${b.pages} pages</div><a class="btn" href="/viewer?b=${b.id}">📖 Read</a></div></div>`).join('')}</div>`;
  if (d.pending.length) html += `<h2>Coming soon</h2><div class="card" style="padding:4px 18px">${d.pending.map(p => `<div class="lockrow"><span style="font-size:22px">⏳</span><div class="t"><b>${e(p.title)}</b><span class="small muted">You own this book. It appears here as soon as it is uploaded.</span></div></div>`).join('')}</div>`;

  // chapter-wise notes
  const pyq = d.pyq || [];
  const readOf = vols => vols.reduce((m, v) => m + v.books.filter(b => b.canRead).length, 0);
  const readable = d.chapters.reduce((n, c) => n + readOf(c.vols), 0) + readOf(pyq);
  const showChapters = (d.chapters.length || pyq.length) && (d.isAdmin || d.owns || readable);
  if (!shelf.length && !d.pending.length && !readable) html += d.isAdmin
    ? `<div class="card"><h3 style="margin-top:0">No book PDFs uploaded yet</h3><p>Upload them in <b>Admin → Books</b> and choose which product unlocks each one. You see every uploaded book here as admin.</p><a class="btn" href="/admin">Open Admin</a></div>`
    : `<div class="card"><h3 style="margin-top:0">You don't have any books yet</h3><p class="muted">Books you buy appear here, ready to read.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn buy" href="/materials">Study materials</a><a class="btn ghost" href="/materials#pyq">PYQ books</a></div></div>`;
  box.innerHTML = html;
  if (!showChapters && !(d.testBatch || []).length) return;

  const bookRow = (b, v) => `<div class="lockrow"><span style="font-size:20px">${b.canRead ? '📘' : '🔒'}</span>
    <div class="t"><b>${e(b.title)}</b><span class="small muted">${b.pages} pages</span></div>
    ${b.canRead ? `<a class="btn small" href="/viewer?b=${b.id}">📖 Read</a>` : `<a class="btn small gold" href="${e(v.url)}">Unlock</a>`}</div>`;
  const volHtml = (v, many) => `${many ? `<div class="subchap-h" style="margin-top:6px"><b>${e(v.title)}</b>${v.books.length ? `<span class="small muted">${v.books.length} PDF${v.books.length > 1 ? 's' : ''}</span>` : ''}</div>` : ''}
    ${v.books.length ? v.books.map(b => bookRow(b, v)).join('') : `<div class="chap-soon">⏳ ${v.owned ? 'You own this. It appears here as soon as it is uploaded.' : 'Being prepared.'}</div>`}`;
  const chap = c => {
    const all = c.vols.flatMap(v => v.books), open = all.filter(b => b.canRead).length;
    const status = !all.length ? `<span class="pill locked">⏳ Uploaded soon${c.expected ? ' · ' + e(c.expected) : ''}</span>`
      : open ? `<span class="small muted">${open} of ${all.length} PDF${all.length > 1 ? 's' : ''} yours</span>` : `<span class="small muted">${all.length} PDF${all.length > 1 ? 's' : ''} · 🔒</span>`;
    const body = c.vols.length ? c.vols.map(v => volHtml(v, c.vols.length > 1)).join('') : `<div class="chap-soon">⏳ Will be uploaded soon${c.expected ? ' · ' + e(c.expected) : ''}.</div>`;
    return `<details class="chap"${open ? ' open' : ''}><summary><span class="chap-no">${e(c.unit)}</span><b>${e(c.title)}</b>${status}</summary><div class="chap-body">${body}</div></details>`;
  };
  // PYQ notes: one dropdown with PYQ Book (+ Corrigendum) and Explanation Vol 1, 2, 3
  const pyqHtml = !pyq.length ? '' : `<h2>PYQ notes</h2>${chap({ unit: 'PYQ', title: 'PYQ Book, Corrigendum and Explanation Vol 1–3', vols: pyq })}`;
  const h = document.createElement('div');
  h.innerHTML = `${pyqHtml}<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><h2>Chapter-wise notes</h2>
    <span><button type="button" class="btn small ghost" data-all="1">Open all</button> <button type="button" class="btn small ghost" data-all="0">Close all</button></span></div>
    ${d.chapters.map(chap).join('')}
    ${(d.testBatch || []).length ? `<h2>Test batch PDFs</h2><details class="chap"><summary><span class="chap-no">TB</span><b>Telegram test batches</b><span class="small muted">${d.testBatch.length} PDFs</span></summary><div class="chap-body">${d.testBatch.map(b => `<div class="lockrow"><div class="t"><b>${e(b.title)}</b><span class="small muted">${b.pages} pages</span></div><a class="btn small" href="/viewer?b=${b.id}">View</a></div>`).join('')}</div></details>` : ''}`;
  box.after(h);
  h.querySelectorAll('[data-all]').forEach(b => { b.onclick = () => h.querySelectorAll('details.chap').forEach(x => { x.open = b.dataset.all === '1'; }); });
})().catch(err => FC.show(document.getElementById('msg'), err.message));
