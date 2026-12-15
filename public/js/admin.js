(async () => {
  await FC.requireLogin();
  const me = await FC.topbar('/admin');
  if (me.user.role !== 'admin') { document.querySelector('.admin-shell').innerHTML = '<main class="admin-main"><div class="msg err" style="display:block">Admins only.</div></main>'; return; }
  const P = document.getElementById('panel'), msg = document.getElementById('msg');
  const ok = t => FC.show(msg, t, 'ok'), err = e => FC.show(msg, e.message || e);
  const tabs = {};

  tabs.ov = async () => {
    const o = await FC.api('/api/admin/overview');
    const steps = [
      [o.books > 0, 'Upload your book PDFs', 'The Explanation Book volumes or chapter notes. Students only ever see watermarked pages.', 'books'],
      [o.chapters > 0 && o.chaptersReady > 0, 'Attach notes to course chapters', `${o.chaptersReady} of ${o.chapters} chapters have notes; the rest show "Will be uploaded soon".`, 'chapters'],
      [o.tests > 0, 'Add a quiz or mock test', 'Upload Excel or CSV, or simply paste the questions as text.', 'tests'],
      [o.quizDaysReady > 0, 'Fill the free Telegram quiz days', `${o.quizDaysReady} of ${o.quizDays} days have MCQs or a video.`, 'quiz'],
      [o.videos > 0, 'Upload a video class', 'Recorded classes, demo classes and daily quiz explanation videos.', 'videos'],
      [o.products > 0, 'Set your prices', 'Store → Products & prices: change MRP and offer prices for every product in one list.', 'store'],
      [!o.demo, 'Switch off demo mode before launch', 'Demo payments stop automatically once live Razorpay keys are set.', 'settings'],
      [o.pages > 0, 'Publish the syllabus page', 'Helps students find you on Google.', 'pages'],
      [o.payments, 'Connect Razorpay', 'Add your Razorpay keys in the .env file on the server (see DEPLOY.md, step 5).', null],
      [o.seo, 'Connect Google Search Console', 'Add the verification code in .env (see PROMOTION.md).', null],
    ];
    const done = steps.filter(x => x[0]).length;
    P.innerHTML = `<div class="grid">${[['Students', o.users], ['Paid students', o.paid], ['Revenue', '₹' + o.revenue.toLocaleString('en-IN')], ['Test attempts', o.attempts], ['Security alerts (24 h)', o.alerts24h]]
      .map(([k, v]) => `<div class="card stat"><b>${v}</b><span class="muted small">${k}</span></div>`).join('')}</div>
      <details class="card admin-overview-details"><summary>Setup progress <span class="muted small">${done} of ${steps.length} complete</span></summary><div>${steps.map(([ok_, t, d, tab], i) => `<div class="test-row">
        <div style="width:64px"><span class="pill ${ok_ ? 'free' : 'locked'}">${ok_ ? 'Done' : 'To do'}</span></div><div class="meta"><b>${i + 1}. ${t}</b><div class="small muted">${d}</div></div>
        ${tab ? `<button class="btn small ${ok_ ? 'ghost' : ''}" data-go="${tab}">${ok_ ? 'Open' : 'Do it'}</button>` : ''}</div>`).join('')}</div></details>`;
    P.querySelectorAll('[data-go]').forEach(b => b.onclick = () => document.querySelector(`[data-tab="${b.dataset.go}"]`).click());
    try {
      const sys = await FC.api('/api/admin/system');
      const gb = n => (n / 1e9).toFixed(1) + ' GB';
      const usage = document.createElement('section');
      usage.innerHTML = `<details class="card admin-overview-details"><summary>Server usage</summary><div class="grid" style="margin-top:14px">${[
        ['Disk free', gb(sys.diskFreeBytes) + ' of ' + gb(sys.diskTotalBytes)],
        ['Video storage', gb(sys.videoStorageBytes)],
        ['Video sent this month', gb(sys.videoTrafficThisMonthBytes)],
        ['Video jobs waiting/processing', sys.pendingVideoJobs],
        ['App memory', Math.round(sys.memoryBytes / 1e6) + ' MB'],
        ['Server RAM free', gb(sys.systemFreeBytes)],
      ].map(([label, value]) => `<div class="card stat"><b>${FC.esc(value)}</b><span class="muted small">${label}</span></div>`).join('')}</div>
      <p class="small muted">Video traffic is an estimate from protected video segments served by this app. Check your VPS dashboard for actual total bandwidth.</p></details>`;
      P.appendChild(usage);
    } catch (_) { /* System details are optional in the local admin overview. */ }
    // launch check: what must be fixed before real students pay
    const lc = await FC.api('/api/admin/launch-check');
    const must = lc.findings.filter(x => x.level === 'block'), warn = lc.findings.filter(x => x.level === 'warn');
    const row = x => `<div class="test-row"><div style="width:76px"><span class="pill ${x.level === 'block' ? 'red' : 'locked'}">${x.level === 'block' ? 'Required' : 'Review'}</span></div>
      <div class="meta"><b>${FC.esc(x.area)}: ${FC.esc(x.text)}</b>${x.fix ? `<div class="small muted">${FC.esc(x.fix)}</div>` : ''}</div>
      ${x.tab && document.querySelector(`[data-tab="${x.tab}"]`) ? `<button class="btn small" data-go="${x.tab}">Fix</button>` : ''}</div>`;
    const box = document.createElement('div');
    box.innerHTML = `<h2 id="launch">Launch check ${must.length ? `<span class="pill locked">${must.length} must fix</span>` : '<span class="pill free">Ready to launch</span>'} ${warn.length ? `<span class="pill">${warn.length} to check</span>` : ''}</h2>
      <div class="small muted" style="margin:-6px 0 8px">Checked now, from the real settings and data. ${lc.live ? 'This is the live site.' : 'This copy is not the live site yet (LIVE_SITE is off), so the server items always show here; check again on the server.'}</div>
      <details class="card" style="padding:0"><summary style="padding:15px 18px;cursor:pointer;font-weight:700">Review launch checks</summary>${[...must, ...warn].map(row).join('') || '<div class="test-row"><div class="meta"><b>Everything checked is fine.</b></div></div>'}</details>
      <div class="card" style="margin-top:12px;display:flex;gap:12px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:220px"><b>Database backups</b>
        <div class="small muted">Saved every day in data/backups (last 14 kept). ${lc.backups.length ? `Latest: ${FC.esc(lc.backups[0].file)} (${FC.date(lc.backups[0].at)})` : 'None yet.'}</div></div>
        <button class="btn small" id="bkup">Back up now</button></div>`;
    P.querySelector('.grid').after(box);
    box.querySelectorAll('[data-go]').forEach(b => b.onclick = () => document.querySelector(`[data-tab="${b.dataset.go}"]`).click());
    box.querySelector('#bkup').onclick = async () => { try { const r = await FC.api('/api/admin/backup', { method: 'POST' }); ok(r.message); tabs.ov(); } catch (x) { err(x); } };
  };

  tabs.books = async () => {
    const { books, products } = await FC.api('/api/admin/books');
    const opts = sel => `<option value="">— not sold yet —</option>${products.map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${FC.esc(p.title)}</option>`).join('')}`;
    P.innerHTML = `<div class="card"><h2 style="margin-top:0">Upload a book (PDF)</h2><form id="bf"><label>Title</label><input name="title" placeholder="Chapter 5: Food Microbiology">
      <label>PDF file</label><input type="file" name="pdf" accept="application/pdf" required><label>Library section</label><select name="library_group"><option value="">Regular book or notes</option><option value="test_batch">Test batch PDFs (Telegram)</option></select>
      <label>Which product unlocks this book?</label><select name="product_id">${opts()}</select><div class="small muted">Choose the chapter's volume (e.g. "Chapter 1 · Vol 1"): the PDF then shows under that chapter in students' <b>My Books → Chapter-wise notes</b>, and every course that includes that volume (Material set, Book Module, Catalyst Batch 1) unlocks it. Several PDFs can go into the same volume. PYQ PDFs go to "PYQ Book" (the Corrigendum too) or "PYQ Explanation Book – Vol 1/2/3": they show in students' <b>My Books → PYQ notes</b>. Leave it on "not sold yet" to let the site guess from the title (e.g. "Chapter 5" → the Chapter 5 book).</div>
      <div style="margin-top:12px"><button class="btn">Upload</button></div></form>
      <p class="small muted">The PDF stays on the server. Students only ever receive watermarked page images.</p></div>
      <h2>Books</h2><div class="card" style="padding:0;overflow:auto"><table><tr><th>ID</th><th>Title</th><th>Pages</th><th>Unlocked by</th><th>Library section</th><th></th></tr>
      ${books.map(b => `<tr><td>${b.id}</td><td>${FC.esc(b.title)}</td><td>${b.pages}</td><td><select data-link="${b.id}" style="min-height:34px;padding:4px">${opts((b.products.find(p => products.some(x => x.id === p.id)) || {}).id)}</select>
        ${b.products.filter(p => !products.some(x => x.id === p.id)).length ? `<div class="small muted">Also in: ${b.products.filter(p => !products.some(x => x.id === p.id)).map(p => FC.esc(p.title)).join(', ')}</div>` : ''}</td><td><select data-group="${b.id}"><option value="" ${!b.library_group ? 'selected' : ''}>Regular</option><option value="test_batch" ${b.library_group === 'test_batch' ? 'selected' : ''}>Test batch PDFs</option></select></td>
        <td><a class="btn small ghost" href="/viewer?b=${b.id}">Open</a> <button class="btn small red" data-del="${b.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No books uploaded yet.</td></tr>'}</table></div>`;
    P.querySelector('#bf').onsubmit = async e => {
      e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true; b.textContent = 'Uploading…';
      try { const r = await FC.api('/api/admin/books', { method: 'POST', body: new FormData(e.target) }); ok(`Uploaded "${r.title}" (${r.pages} pages).${r.product ? ' Unlocked by: ' + r.product + '.' : ' Choose which product unlocks it in the table below.'}`); tabs.books(); }
      catch (x) { err(x); b.disabled = false; b.textContent = 'Upload'; }
    };
    P.querySelectorAll('[data-group]').forEach(s => s.onchange = async () => { await FC.api(`/api/admin/books/${s.dataset.group}/group`, { method: 'POST', body: { group: s.value } }); ok('Library section saved.'); });
    P.querySelectorAll('[data-link]').forEach(s => s.onchange = async () => { await FC.api(`/api/admin/books/${s.dataset.link}/link`, { method: 'POST', body: { product_id: s.value } }); ok('Saved. Buyers of that product (and of bundles containing it) can now read this book.'); });
    P.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (confirm('Delete this book permanently?')) { await FC.api('/api/admin/books/' + b.dataset.del, { method: 'DELETE' }); tabs.books(); } });
  };

  tabs.tests = async () => {
    const [{ tests }, { days }] = await Promise.all([FC.api('/api/admin/tests'), FC.api('/api/admin/quiz-days')]);
    const sample = `Section: Food Laws
1. Which section of the FSS Act, 2006 deals with the powers of the Food Safety Officer?
A. Section 29
B. Section 30
C. Section 38
D. Section 42
Answer: C
Explanation: Sec 38 lists the powers of the FSO. Sec 37 covers the appointment.

2. Water activity of pure water is
A. 0
B. 0.5
C. 1
D. 100
Answer: C`;
    P.innerHTML = `<div class="card"><h2 style="margin-top:0">Add a quiz or test</h2>
      <div class="filters" style="flex:none"><button type="button" class="btn small" data-m="paste">✍ Paste questions</button><button type="button" class="btn small ghost" data-m="excel">📊 Excel / CSV file</button></div>
      <form id="tf">
        <div class="filters"><div><label>Test name</label><input name="title" placeholder="Day 4 Quiz: FSSAI composition, CEO & scientific panels"></div>
          <div><label>Type</label><select name="kind"><option value="quiz">Daily quiz (free)</option><option value="mock">Full mock test</option><option value="pyq">Previous year paper</option><option value="sectional">Sectional test</option><option value="subject">Subject test</option></select></div></div>
        <div class="filters">${FC.mockTypeFields ? FC.mockTypeFields() : ''}</div>
        <div class="filters"><div><label>Exam</label><input name="exam" placeholder="TN FSO / FSSAI CFSO"></div><div><label>Year</label><input name="year" inputmode="numeric" placeholder="2027"></div>
          <div><label>Time (minutes)</label><input name="duration" inputmode="numeric" value="15"></div><div><label>Marks each</label><input name="marks" value="1"></div><div><label>Negative mark</label><input name="neg" value="0"></div></div>
        <div class="filters"><div><label>Free for everyone?</label><select name="free"><option value="yes">Yes, free</option><option value="no">No, paid students only</option></select></div>
          <div><label>Show to students now?</label><select name="published"><option value="yes">Yes, publish</option><option value="no">No, save as draft</option></select></div>
          <div><label>Link to free quiz day (optional)</label><select name="quizDay"><option value="">—</option>${days.map(d => `<option value="${d.day}">Day ${d.day} · ${FC.esc(d.topic)}</option>`).join('')}</select></div></div>
        <div id="m-paste"><label>Paste the questions</label><div class="small muted">Write them the way you do for Telegram: number, options A–D, an <b>Answer:</b> line, and an optional <b>Explanation:</b>. You can add <b>Section: name</b> lines to create sections.</div>
          <textarea name="text" rows="14" style="font-family:monospace" placeholder="${FC.esc(sample)}"></textarea></div>
        <div id="m-excel" style="display:none"><label>Excel (.xlsx) or CSV file</label><input type="file" name="file" accept=".xlsx,.csv">
          <div class="small muted">Use the <a href="/api/admin/question-template.xlsx">Excel template</a> or the <a href="/api/admin/question-template.csv">CSV template</a>. Columns: Section (or Unit), Topic, Question, Option A–E, Answer, Marks, Negative, Explanation, Source, Difficulty. In Excel you can also fill the settings in the "Test" sheet; anything you type above overrides it.</div></div>
        <div style="margin-top:12px;display:flex;gap:8px;align-items:center"><button class="btn green">Check &amp; add test</button><span class="small muted" id="tcount"></span></div>
      </form></div>
      <h2>Tests</h2><div class="card" style="padding:0;overflow:auto"><table><tr><th>ID</th><th>Title</th><th>Qs</th><th>Min</th><th>Neg</th><th>Free</th><th>Published</th><th>Mock type · chapter</th><th>Attempts</th><th></th></tr>
      ${tests.map(t => `<tr><td>${t.id}</td><td>${FC.esc(t.title)}<div class="small muted">${FC.esc(t.exam || '')} ${t.year || ''} · ${t.kind}</div></td><td>${t.questions}</td><td>${t.duration_min}</td><td>${t.neg_mark}</td>
        <td><input type="checkbox" data-free="${t.id}" ${t.free ? 'checked' : ''} style="width:auto"></td><td><input type="checkbox" data-pub="${t.id}" ${t.published ? 'checked' : ''} style="width:auto"></td>
        <td><select data-series="${t.id}" style="width:auto;min-height:32px;padding:3px">${[['', '— not a mock'], ['topic', 'Topic / section-wise'], ['chapter', 'Chapter-wise'], ['full', 'Full portion'], ['pyq', 'PYQ mock']].map(([v, l]) => `<option value="${v}" ${(t.series || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <input data-unit="${t.id}" value="${t.unit_no ?? ''}" placeholder="ch. no" title="Chapter (unit) number: needed for topic and chapter-wise mocks" style="width:56px;min-height:32px;padding:3px"></td>
        <td>${t.attempts}</td><td><a class="btn small ghost" href="/instructions?t=${t.id}">Preview</a> <button class="btn small red" data-del="${t.id}">Delete</button></td></tr>`).join('')}</table></div>`;
    const f = P.querySelector('#tf');
    P.querySelectorAll('[data-m]').forEach(b => b.onclick = () => {
      P.querySelectorAll('[data-m]').forEach(x => x.classList.add('ghost')); b.classList.remove('ghost');
      P.querySelector('#m-paste').style.display = b.dataset.m === 'paste' ? '' : 'none'; P.querySelector('#m-excel').style.display = b.dataset.m === 'excel' ? '' : 'none';
      if (b.dataset.m === 'excel') f.text.value = ''; else f.file.value = '';
    });
    f.text.oninput = () => { const n = (f.text.value.match(/^\s*(?:q\.?\s*)?\d{1,3}\s*[.)\]:]/gim) || []).length; P.querySelector('#tcount').textContent = n ? `${n} questions detected` : ''; };
    f.onsubmit = async e => {
      e.preventDefault();
      if (!f.title.value.trim() && !f.file.value) return err('Give the test a name.');
      try { const r = await FC.api('/api/admin/tests/import', { method: 'POST', body: new FormData(f) }); ok(`✅ Added "${f.title.value || 'test'}": ${r.questions} questions${r.sections ? ', ' + r.sections + ' sections' : ''}${f.quizDay.value ? '' : FC.mockTypeNote(r)}. Click Preview to try it.`); tabs.tests(); }
      catch (x) { err(x); }
    };
    P.querySelectorAll('[data-free]').forEach(c => c.onchange = () => FC.api('/api/admin/tests/' + c.dataset.free, { method: 'POST', body: { free: c.checked } }).then(() => ok('Saved.')).catch(err));
    P.querySelectorAll('[data-pub]').forEach(c => c.onchange = () => FC.api('/api/admin/tests/' + c.dataset.pub, { method: 'POST', body: { published: c.checked } }).then(() => ok('Saved.')).catch(err));
    const saveMeta = id => FC.api('/api/admin/store/test-meta', { method: 'POST', body: { id, series: P.querySelector(`[data-series="${id}"]`).value, unit_no: P.querySelector(`[data-unit="${id}"]`).value } }).then(() => ok('Saved: the test is now part of that mock series.')).catch(err);
    P.querySelectorAll('[data-series],[data-unit]').forEach(el => el.onchange = () => saveMeta(el.dataset.series || el.dataset.unit));
    P.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      try { const r = await FC.deleteTest(b.dataset.del); if (r) { ok(r.message); tabs.tests(); } } catch (x) { err(x); }
    });
  };

  tabs.products = async () => {
    const [{ products }, { books }, { tests }] = await Promise.all([FC.api('/api/admin/products'), FC.api('/api/admin/books'), FC.api('/api/admin/tests')]);
    const form = (p = {}) => {
      const has = (t, id) => (p.items || []).some(i => i.item_type === t && Number(i.item_id) === Number(id));
      return `<form class="card pf" style="margin-bottom:14px"><input type="hidden" name="id" value="${p.id || ''}">
        <div class="filters"><div><label>Title</label><input name="title" value="${FC.esc(p.title || '')}" required></div><div><label>Price (₹)</label><input name="price_rupees" value="${p.price_paise !== undefined ? p.price_paise / 100 : ''}" required></div>
        <div><label>Validity (days, blank = lifetime)</label><input name="validity_days" value="${p.validity_days || ''}"></div><div><label>Active</label><select name="active"><option value="1">Yes</option><option value="0" ${p.active === 0 ? 'selected' : ''}>No</option></select></div></div>
        <label>Description</label><input name="description" value="${FC.esc(p.description || '')}">
        <label>Partner credit (shown only on this course's page)</label><input name="partner" value="${FC.esc(p.partner || '')}" placeholder="In association with Food Feeds">
        <label>Partner logo (PNG/JPG, course page only)</label><input type="file" name="partner_logo" accept="image/png,image/jpeg">${p.partner_logo ? '<div class="small muted">Logo uploaded; choose a file only to replace it.</div>' : ''}
        <label>Course handler and guest lecturers (Markdown: "## Course handler", "## Guest lecturers", one "- **Name**, details" line each)</label><textarea name="faculty_md" rows="8">${FC.esc(p.faculty_md || '')}</textarea>
        <label>Results / achievements (shown on the course page; Markdown)</label><textarea name="highlights_md" rows="5">${FC.esc(p.highlights_md || '')}</textarea>
        <label>Results poster image (PNG/JPG, optional)</label><input type="file" name="image" accept="image/png,image/jpeg">${p.image ? '<div class="small muted">A poster is already uploaded; choose a file only to replace it.</div>' : ''}
        <label>Includes</label><div class="small">${books.map(b => `<label style="font-weight:400;display:inline-flex;gap:6px;margin-right:14px"><input type="checkbox" style="width:auto" data-t="book" value="${b.id}" ${has('book', b.id) ? 'checked' : ''}>📘 ${FC.esc(b.title)}</label>`).join('')}
        <label style="font-weight:400;display:inline-flex;gap:6px;margin-right:14px"><input type="checkbox" style="width:auto" data-t="all_books" value="0" ${has('all_books', 0) ? 'checked' : ''}>📚 All books &amp; chapter notes (incl. future)</label>
        <label style="font-weight:400;display:inline-flex;gap:6px;margin-right:14px"><input type="checkbox" style="width:auto" data-t="all_videos" value="0" ${has('all_videos', 0) ? 'checked' : ''}>🎬 All video classes (incl. future)</label>
        <label style="font-weight:400;display:inline-flex;gap:6px;margin-right:14px"><input type="checkbox" style="width:auto" data-t="all_tests" value="0" ${has('all_tests', 0) ? 'checked' : ''}>📝 All tests</label>
        ${tests.map(t => `<label style="font-weight:400;display:inline-flex;gap:6px;margin-right:14px"><input type="checkbox" style="width:auto" data-t="test" value="${t.id}" ${has('test', t.id) ? 'checked' : ''}>${FC.esc(t.title)}</label>`).join('')}</div>
        <div style="margin-top:10px"><button class="btn green">${p.id ? 'Save course' : 'Create course'}</button> ${p.id ? '<a class="btn ghost" href="/#plans" target="_blank">See it on the website</a>' : ''}</div></form>`;
    };
    P.innerHTML = '<p class="small muted">A course is what students pay for. Tick everything it includes. Choosing "All books" or "All video classes" means future uploads are included automatically.</p><h2>Create a course</h2>' + form() + '<h2>Your courses</h2>' + products.map(form).join('');
    P.querySelectorAll('.pf').forEach(f => f.onsubmit = async e => {
      e.preventDefault();
      const d = new FormData(f);
      d.set('items', JSON.stringify([...f.querySelectorAll('input[data-t]:checked')].map(c => ({ item_type: c.dataset.t, item_id: Number(c.value) }))));
      try { await FC.api('/api/admin/products', { method: 'POST', body: d }); ok('Course saved. It now appears on the home page with a Buy button.'); tabs.products(); } catch (x) { err(x); }
    });
  };

  tabs.users = async (q = '') => {
    const [{ users }, { products }] = await Promise.all([FC.api('/api/admin/users?q=' + encodeURIComponent(q)), FC.api('/api/admin/products')]);
    P.innerHTML = `<div class="filters"><input id="uq" placeholder="Search name, email or ID" value="${FC.esc(q)}"><button class="btn" id="us" style="flex:0">Search</button></div>
      <div class="card" style="padding:0;overflow:auto"><table><tr><th>ID</th><th>Student</th><th>Products</th><th>Devices</th><th>Alerts</th><th>Actions</th></tr>
      ${users.map(u => `<tr><td>${u.id}</td><td><b>${FC.esc(u.name)}</b> ${u.blocked ? '<span class="pill locked">BLOCKED</span>' : ''}<div class="small muted">${FC.esc(u.email)} · ${FC.esc(u.phone)}</div></td>
        <td class="small">${FC.esc(u.products || '—')}</td><td>${u.devices}</td><td>${u.alerts ? `<b style="color:var(--red)">${u.alerts}</b>` : 0}</td>
        <td><select data-grant="${u.id}" style="width:auto"><option value="">Give a course…</option>${products.map(p => `<option value="${p.id}">${FC.esc(p.title)}</option>`).join('')}</select>
          <button class="btn small ghost" data-detail="${u.id}">Details</button> <button class="btn small ghost" data-reset="${u.id}">Reset devices</button>
          ${u.role === 'admin' ? (u.blocked ? `<button class="btn small green" data-block="${u.id}" data-b="0">Unblock</button>` : '<span class="pill">Admin</span>')
            : `<button class="btn small ghost" data-password="${u.id}" title="Set a password for a former OTP account">Set password</button> <button class="btn small ${u.blocked ? 'green' : 'red'}" data-block="${u.id}" data-b="${u.blocked ? 0 : 1}" data-name="${FC.esc(u.name)}">${u.blocked ? 'Unblock' : 'Block'}</button>
          <button class="btn small red" data-deluser="${u.id}" data-name="${FC.esc(u.name)}" title="Delete this student">🗑 Delete</button>`}</td></tr>`).join('')}</table></div><div id="ud"></div>`;
    P.querySelector('#us').onclick = () => tabs.users(P.querySelector('#uq').value);
    P.querySelectorAll('[data-grant]').forEach(s => s.onchange = async () => { if (!s.value) return; await FC.api(`/api/admin/users/${s.dataset.grant}/grant`, { method: 'POST', body: { productId: Number(s.value) } }); ok('Access given.'); tabs.users(q); });
    P.querySelectorAll('[data-reset]').forEach(b => b.onclick = async () => { await FC.api(`/api/admin/users/${b.dataset.reset}/reset-devices`, { method: 'POST', body: {} }); ok('Devices reset. The student can log in on a new device.'); tabs.users(q); });
    P.querySelectorAll('[data-password]').forEach(b => b.onclick = async () => { const password = prompt('Set a temporary password of at least 8 characters for this student. Ask them to change it in Profile.'); if (password === null) return; try { await FC.api(`/api/admin/users/${b.dataset.password}/password`, { method: 'POST', body: { password } }); ok('Password set. Give it to the student privately and ask them to change it.'); } catch (x) { err(x); } });
    P.querySelectorAll('[data-block]').forEach(b => b.onclick = async () => {
      const on = b.dataset.b === '1';
      if (on && !confirm(`Block ${b.dataset.name || 'this student'}?\n\nThey are logged out at once and cannot log in until you click Unblock. Their purchases and progress are kept.`)) return;
      try { await FC.api(`/api/admin/users/${b.dataset.block}/block`, { method: 'POST', body: { blocked: on } }); ok(on ? 'Blocked. Click Unblock any time to undo.' : 'Unblocked. They can log in again.'); tabs.users(q); } catch (x) { err(x); }
    });
    P.querySelectorAll('[data-deluser]').forEach(b => b.onclick = async () => {
      if (!confirm(`Delete ${b.dataset.name} (ID ${b.dataset.deluser}) for good?\n\nTheir login, courses, progress and test results are removed. This cannot be undone.\nIf they paid for anything, the payment records stay (needed for accounts and refunds) under "Deleted user #${b.dataset.deluser}".\n\nTo stop them for now and keep everything, use Block instead.`)) return;
      try { const r = await FC.api(`/api/admin/users/${b.dataset.deluser}/delete`, { method: 'POST', body: {} });
        ok(r.kept_orders ? `Deleted. ${r.kept_orders} paid order(s) are kept as "Deleted user #${b.dataset.deluser}".` : 'Deleted for good.'); tabs.users(q); } catch (x) { err(x); }
    });
    P.querySelectorAll('[data-detail]').forEach(b => b.onclick = async () => {
      const d = await FC.api('/api/admin/users/' + b.dataset.detail);
      P.querySelector('#ud').innerHTML = `<h2>${FC.esc(d.user.name)} (ID ${d.user.id})</h2><div class="grid"><div class="card"><b>Devices</b>${d.devices.map(x => `<div class="small">${FC.esc(x.label)} · ${FC.date(x.first_seen)}</div>`).join('') || '<div class="small muted">None</div>'}
        <div class="small" style="margin-top:6px">Pages read in last 24 h: ${d.pagesToday}</div></div>
        <div class="card"><b>Access</b>${d.entitlements.map(x => `<div class="small">${FC.esc(x.title)} · ${x.source} · ${FC.date(x.created_at)} ${x.revoked ? '(revoked)' : `<button class="btn small red" data-rev="${x.id}">Revoke</button>`}</div>`).join('') || '<div class="small muted">None</div>'}</div></div>
        <h2>Activity</h2><div class="card" style="padding:0;max-height:360px;overflow:auto"><table>${d.events.map(x => `<tr><td class="small">${FC.date(x.ts)}</td><td><b>${x.kind}</b></td><td class="small">${FC.esc(x.detail || '')}</td><td class="small">${x.ip || ''}</td></tr>`).join('')}</table></div>`;
      P.querySelectorAll('[data-rev]').forEach(r => r.onclick = async () => { await FC.api(`/api/admin/entitlements/${r.dataset.rev}/revoke`, { method: 'POST', body: {} }); ok('Access revoked.'); b.click(); });
    });
  };

  tabs.alerts = async () => {
    const { events } = await FC.api('/api/admin/events');
    const label = { rate_limited: 'Reading too fast (possible scraping)', device_limit: 'Tried a new device beyond the old limit', login_blocked_active_device: 'Tried to log in before logging out on another device', session_replaced: 'Logged in elsewhere (old session closed)', print_attempt: 'Tried to print',
      save_attempt: 'Tried to save page', screenshot_key: 'Pressed the screenshot key', devtools: 'Opened developer tools', copy_attempt: 'Tried to copy', exam_violation: 'Left the exam screen', payment_bad_signature: 'Fake payment attempt' };
    P.innerHTML = `<div class="card" style="padding:0;overflow:auto"><table><tr><th>Time</th><th>Student</th><th>What happened</th><th>Detail</th><th>IP</th></tr>
      ${events.map(e => `<tr><td class="small">${FC.date(e.ts)}</td><td>${e.user_id ? `${FC.esc(e.name || '')} <span class="small muted">(ID ${e.user_id}, ${FC.esc(e.phone || '')})</span>` : '—'}</td>
        <td>${label[e.kind] || e.kind}</td><td class="small">${FC.esc(e.detail || '')}</td><td class="small">${e.ip || ''}</td></tr>`).join('')}</table></div>`;
  };

  tabs.trace = async () => {
    const { books } = await FC.api('/api/admin/books');
    P.innerHTML = `<div class="card"><h2 style="margin-top:0">Find who leaked a page</h2><p class="small">Every page carries the reader's name, masked phone number and ID. If the watermark has been cropped or blurred, choose the book and page to see everyone who opened that page.</p>
      <div class="filters"><select id="tb">${books.map(b => `<option value="${b.id}">${FC.esc(b.title)}</option>`).join('')}</select><input id="tp" placeholder="Page number" inputmode="numeric"><button class="btn" id="tg" style="flex:0">Search</button></div><div id="tr"></div></div>`;
    P.querySelector('#tg').onclick = async () => {
      const { views } = await FC.api(`/api/admin/trace?book=${P.querySelector('#tb').value}&page=${P.querySelector('#tp').value}`);
      P.querySelector('#tr').innerHTML = `<table><tr><th>Student</th><th>Times opened</th><th>Last opened</th></tr>${views.map(v => `<tr><td>${FC.esc(v.name)} (ID ${v.user_id}) · ${FC.esc(v.phone)} · ${FC.esc(v.email)}</td><td>${v.times}</td><td>${FC.date(v.last)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Nobody has opened this page.</td></tr>'}</table>`;
    };
  };


  const field = (label, name, val = '', extra = '') => `<label>${label}</label><input name="${name}" value="${FC.esc(val ?? '')}" ${extra}>`;

  tabs.chapters = async () => {
    const { chapters } = await FC.api('/api/admin/chapters');
    const form = (c = {}) => `<form class="card cf" style="margin-bottom:12px"><input type="hidden" name="id" value="${c.id || ''}">
      <div class="filters">${field('Course', 'course', c.course || 'FSO Complete Course')}${field('Unit / chapter no.', 'unit', c.unit, 'placeholder="Unit 5" required')}${field('Order', 'ord', c.ord ?? chapters.length + 1, 'inputmode="numeric"')}</div>
      ${field('Title', 'title', c.title, 'required placeholder="Food Microbiology and General Principles of Food Hygiene"')}
      <label>Topics (one per line; shown publicly and helps Google)</label><textarea name="topics" rows="4">${FC.esc(c.topics || '')}</textarea>
      ${c.id ? `<label>Notes in this chapter (what students see)</label><div class="small" style="background:#FFFDF6;border:1px solid var(--line);border-radius:10px;padding:8px 12px">${(c.vols || []).length
        ? c.vols.map(v => `<div style="margin:3px 0"><b>${FC.esc(v.title)}</b>${v.active ? '' : ' <span class="muted">(hidden)</span>'}: ${v.books.length ? v.books.map(b => `📘 ${FC.esc(b.title)}`).join(' · ') : '<span class="muted">no PDF yet → students see "uploaded soon"</span>'}</div>`).join('')
        : '<span class="muted">No book product for this unit number.</span>'}
        <div class="muted" style="margin-top:4px">To add or move a PDF: <b>Books</b> tab → "Unlocked by" → choose the chapter's volume (e.g. "Chapter ${FC.esc(String(c.unit).replace(/\D+/g, '') || 'N')} · Vol 1").</div></div>` : ''}
      <div class="filters">${field('Expected (optional, shown while it has no PDF, e.g. "January 2027")', 'expected', c.expected)}</div>
      <div style="margin-top:10px;display:flex;gap:8px"><button class="btn">${c.id ? 'Save' : 'Add chapter'}</button>${c.id ? `<button type="button" class="btn red" data-del="${c.id}">Delete</button>` : ''}</div></form>`;
    P.innerHTML = `<p class="small muted">These are the syllabus chapters (units). Students see each one in <b>My Books → Chapter-wise notes</b> as a dropdown with every PDF of that chapter.
      Which PDFs belong to a chapter is set in ONE place: the <b>Books</b> tab ("Unlocked by" → the chapter's volume, e.g. "Chapter 1 · Vol 1"). A chapter with no PDF shows "Will be uploaded soon".</p>
      <h2>Add a chapter</h2>${form()}<h2>Chapters</h2>${chapters.map(form).join('')}`;
    P.querySelectorAll('.cf').forEach(f => f.onsubmit = async e => { e.preventDefault(); try { await FC.api('/api/admin/chapters', { method: 'POST', body: Object.fromEntries(new FormData(f)) }); ok('Saved.'); tabs.chapters(); } catch (x) { err(x); } });
    P.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (confirm('Delete this chapter?')) { await FC.api('/api/admin/chapters/' + b.dataset.del, { method: 'DELETE' }); tabs.chapters(); } });
  };

  tabs.videos = async () => {
    const [{ videos }, { chapters }, uploadConfig] = await Promise.all([FC.api('/api/admin/videos'), FC.api('/api/admin/chapters'), FC.api('/api/admin/video-uploads/config')]);
    const chOpts = sel => `<option value="">— no chapter —</option>` + chapters.map(c => `<option value="${c.id}" ${sel === c.id ? 'selected' : ''}>${FC.esc(c.unit)}: ${FC.esc(c.title)}</option>`).join('');
    P.innerHTML = `<div class="card"><h2 style="margin-top:0">Upload a recorded class</h2><form id="vf">${field('Title', 'title', '', 'required')}
      <div class="filters"><div><label>Chapter</label><select name="chapter_id">${chOpts()}</select></div>${field('Order in chapter', 'ord', '0')}<div><label>Free demo class?</label><select name="free"><option value="0">No</option><option value="1">Yes</option></select></div></div>
      <label>Video file (MP4, up to 4 GB)</label><input type="file" name="video" accept="video/*">
      <details style="margin-top:8px"><summary class="small">Using VdoCipher DRM instead? Enter its video ID (no file needed)</summary>${field('VdoCipher video ID', 'vdo_id', '')}</details>
      <div style="margin-top:12px"><button class="btn">Upload</button> <button type="button" class="btn ghost" id="vcancel" hidden>Cancel upload</button> <span class="small muted" id="vprog"></span></div></form>
      <p class="small muted">After upload, the server creates encrypted 360p, 480p and 720p streams when the source supports them. Processing runs one video at a time; the source file is retained until a separate backup and retention decision.</p></div>
      <div class="video-library-head"><div><h2>Video library</h2><p class="muted small">Upload status, student access and chapter placement in one place.</p></div><span class="pill">${videos.length} videos</span></div>
      <div class="video-admin-list">${videos.length ? videos.map(v => {
        const processing = v.status === 'processing';
        const progress = Math.min(100, Math.max(0, Number(v.progress_pct) || 0));
        const status = v.status === 'ready' ? '<span class="video-status ready">Ready</span>' : processing
          ? `<span class="video-status processing">${FC.esc(v.job_state || 'Processing')} ${progress}%</span>`
          : '<span class="video-status failed">Needs attention</span>';
        return `<article class="video-admin-item">
          <div class="video-admin-top"><div><div class="video-admin-kicker">Video ${v.id}</div><h3>${FC.esc(v.title)}</h3></div>${status}</div>
          <div class="video-admin-meta"><span>${v.source === 'vdocipher' ? 'VdoCipher DRM' : 'Encrypted video'}</span>${v.duration_s ? `<span>${Math.round(v.duration_s / 60)} min</span>` : ''}<span>${v.source === 'vdocipher' ? 'Hosted by VdoCipher' : v.storage === 'r2' ? 'Stored in private R2' : 'Stored locally'}</span></div>
          ${processing ? `<div class="video-admin-progress"><div class="video-admin-progress-track" role="progressbar" aria-label="Processing ${FC.esc(v.title)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}"><span style="width:${progress}%"></span></div><p>Processing your upload. This list updates automatically.</p></div>` : ''}
          ${v.status === 'failed' && (v.error || v.job_error) ? `<p class="video-admin-error">${FC.esc(v.error || v.job_error)}</p>` : ''}
          <div class="video-admin-bottom"><div class="video-admin-placement"><label for="video-ch-${v.id}">Chapter</label><select id="video-ch-${v.id}" data-ch="${v.id}">${chOpts(v.chapter_id)}</select></div>
          <label class="video-admin-free"><input type="checkbox" data-free="${v.id}" ${v.free ? 'checked' : ''}><span>Free preview</span></label>
          <div class="video-admin-actions">${v.status === 'ready' ? `<a class="btn small" href="/watch?v=${v.id}">Play video</a>` : processing ? `<button class="btn small ghost" data-cancel="${v.id}">Cancel processing</button>` : ''}<button class="btn small ghost video-delete" data-del="${v.id}">Delete</button></div></div>
        </article>`;
      }).join('') : '<div class="card"><p class="muted">No videos yet. Upload your first MP4 above.</p></div>'}</div>`;
    const activeXhrs = new Set(); let cancelled = false, activeSession = null;
    const putPart = (url, blob, progress) => new Promise((resolve, reject) => {
      const x = new XMLHttpRequest(); activeXhrs.add(x); x.open('PUT', url);
      x.upload.onprogress = ev => { if (ev.lengthComputable) progress(ev.loaded); };
      x.onload = () => { activeXhrs.delete(x); x.status >= 200 && x.status < 300 ? resolve() : reject(new Error('R2 upload failed (' + x.status + ').')); };
      x.onerror = () => { activeXhrs.delete(x); reject(new Error('R2 connection failed.')); };
      x.onabort = () => { activeXhrs.delete(x); reject(new Error('Upload cancelled.')); };
      x.send(blob);
    });
    async function directUpload(form, file, prog) {
      const key = `fc-upload:${file.name}:${file.size}:${file.lastModified}`;
      let sessionId = localStorage.getItem(key), session;
      if (sessionId) { try { session = await FC.api('/api/admin/video-uploads/' + sessionId); } catch (_) { sessionId = null; localStorage.removeItem(key); } }
      if (session?.state === 'completed') { localStorage.removeItem(key); return { id: session.videoId, status: 'processing' }; }
      if (!sessionId || session?.state !== 'uploading') {
        const body = Object.fromEntries(new FormData(form)); delete body.video;
        session = await FC.api('/api/admin/video-uploads', { method: 'POST', body: { ...body, filename: file.name, type: file.type, size: file.size } });
        sessionId = session.id; localStorage.setItem(key, sessionId);
      }
      activeSession = sessionId; cancelled = false;
      P.querySelector('#vcancel').hidden = false;
      const partSize = session.partSize || uploadConfig.partSize, count = Math.ceil(file.size / partSize);
      const prior = session.parts || (await FC.api('/api/admin/video-uploads/' + sessionId)).parts || [];
      const done = new Set(prior.map(p => p.number)), active = new Map();
      let next = 1;
      const display = () => { const complete = [...done].reduce((total, n) => total + Math.min(partSize, file.size - (n - 1) * partSize), 0);
        const bytes = Math.min(file.size, complete + [...active.values()].reduce((a, b) => a + b, 0));
        prog.textContent = `Uploading ${Math.round(bytes / file.size * 100)}% (${(bytes / 1048576).toFixed(1)} / ${(file.size / 1048576).toFixed(1)} MB)`; };
      display();
      async function worker() {
        while (next <= count && !cancelled) {
          const n = next++; if (done.has(n)) continue;
          const start = (n - 1) * partSize, blob = file.slice(start, Math.min(file.size, start + partSize));
          let success = false;
          for (let attempt = 0; attempt < 3 && !success && !cancelled; attempt++) {
            const signed = await FC.api('/api/admin/video-uploads/' + sessionId + '/part', { method: 'POST', body: { number: n } });
            try { await putPart(signed.url, blob, loaded => { active.set(n, loaded); display(); }); success = true; }
            catch (e) { if (attempt === 2) throw e; await new Promise(r => setTimeout(r, 800 * 2 ** attempt)); }
          }
          active.delete(n); if (success) done.add(n); display();
        }
      }
      await Promise.all([worker(), worker()]);
      if (cancelled) throw new Error('Upload cancelled.');
      prog.textContent = 'Verifying upload and starting video processing…';
      const result = await FC.api('/api/admin/video-uploads/' + sessionId + '/complete', { method: 'POST', body: {} });
      localStorage.removeItem(key); activeSession = null; return result;
    }
    P.querySelector('#vcancel').onclick = async () => {
      cancelled = true; for (const x of activeXhrs) x.abort();
      if (activeSession) await FC.api('/api/admin/video-uploads/' + activeSession, { method: 'DELETE' }).catch(() => {});
      P.querySelector('#vcancel').hidden = true;
    };
    P.querySelector('#vf').onsubmit = e => {
      e.preventDefault();
      const fd = new FormData(e.target), prog = P.querySelector('#vprog'), btn = e.target.querySelector('button');
      const file = fd.get('video');
      if (uploadConfig.directR2 && file instanceof File && file.size && !fd.get('vdo_id')) {
        btn.disabled = true; directUpload(e.target, file, prog).then(d => { ok('Uploaded. Processing has started.'); tabs.videos(); })
          .catch(error => err(error.message)).finally(() => { btn.disabled = false; P.querySelector('#vcancel').hidden = true; });
        return;
      }
      btn.disabled = true;
      const x = new XMLHttpRequest();   // XHR shows upload progress for big files
      x.open('POST', '/api/admin/videos');
      x.upload.onprogress = ev => { if (ev.lengthComputable) prog.textContent = `Uploading ${Math.round(100 * ev.loaded / ev.total)}%`; };
      x.onload = () => { btn.disabled = false; let d = {}; try { d = JSON.parse(x.responseText); } catch (_) {}
        if (x.status === 200) { ok(d.status === 'processing' ? 'Uploaded. Processing has started; refresh this tab to see when it is ready.' : 'Class added.'); tabs.videos(); } else err(d.error || 'Upload failed'); };
      x.onerror = () => { btn.disabled = false; err('Upload failed. Check your internet connection.'); };
      x.send(fd);
    };
    if (videos.some(v => v.status === 'processing')) setTimeout(() => { if (P.dataset.tab === 'videos') tabs.videos().catch(err); }, 5000);
    P.querySelectorAll('[data-ch]').forEach(s => s.onchange = () => FC.api('/api/admin/videos/' + s.dataset.ch, { method: 'POST', body: { chapter_id: s.value || null } }).then(() => ok('Saved.')).catch(err));
    P.querySelectorAll('[data-free]').forEach(c => c.onchange = () => FC.api('/api/admin/videos/' + c.dataset.free, { method: 'POST', body: { free: c.checked } }).then(() => ok('Saved.')).catch(err));
    P.querySelectorAll('[data-cancel]').forEach(b => b.onclick = async () => { if (confirm('Cancel processing this class?')) { await FC.api('/api/admin/videos/' + b.dataset.cancel + '/cancel', { method: 'POST', body: {} }); tabs.videos(); } });
    P.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (confirm('Delete this class permanently?')) { await FC.api('/api/admin/videos/' + b.dataset.del, { method: 'DELETE' }); tabs.videos(); } });
  };

  tabs.live = async () => {
    const [{ sessions }, { products }, { videos }] = await Promise.all([FC.api('/api/admin/live'), FC.api('/api/admin/products'), FC.api('/api/admin/videos')]);
    const local = ts => { const d = new Date(ts - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
    const form = (s = {}) => `<form class="card lf" style="margin-bottom:12px"><input type="hidden" name="id" value="${s.id || ''}">
      ${field('Title', 'title', s.title, 'required placeholder="Doubt session: FSS Regulations"')}
      <div class="filters"><div><label>Starts at</label><input type="datetime-local" name="starts" value="${s.starts_at ? local(s.starts_at) : ''}" required></div>${field('Duration (min)', 'duration_min', s.duration_min || 60)}
      <div><label>Platform</label><select name="platform">${['Google Meet', 'Zoom', 'Microsoft Teams', 'YouTube Live (unlisted)'].map(p => `<option ${s.platform === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div></div>
      ${field('Meeting link (shown only to paid students, 15 min before start)', 'link', s.link, 'required placeholder="https://meet.google.com/abc-defg-hij"')}
      <div class="filters"><div><label>Who can join</label><select name="product_id"><option value="">Every paid student</option>${products.map(p => `<option value="${p.id}" ${s.product_id === p.id ? 'selected' : ''}>Only buyers of: ${FC.esc(p.title)}</option>`).join('')}</select></div>
      <div><label>Recording (after the class)</label><select name="recording_video_id"><option value="">—</option>${videos.filter(v => v.status === 'ready').map(v => `<option value="${v.id}" ${s.recording_video_id === v.id ? 'selected' : ''}>${FC.esc(v.title)}</option>`).join('')}</select></div></div>
      <div style="margin-top:10px;display:flex;gap:8px"><button class="btn">${s.id ? 'Save' : 'Schedule'}</button>${s.id ? `<button type="button" class="btn red" data-del="${s.id}">Delete</button>` : ''}</div></form>`;
    P.innerHTML = `<p class="small muted">Tip: in Google Meet, turn on <b>Host controls → Quick access OFF</b>, so people outside your list must ask to join. Then only admit names that match your students.</p><h2>Schedule a session</h2>${form()}<h2>Sessions</h2>${sessions.map(form).join('')}`;
    P.querySelectorAll('.lf').forEach(f => f.onsubmit = async e => {
      e.preventDefault(); const d = Object.fromEntries(new FormData(f)); d.starts_at = new Date(d.starts).getTime(); delete d.starts;
      try { await FC.api('/api/admin/live', { method: 'POST', body: d }); ok('Saved.'); tabs.live(); } catch (x) { err(x); }
    });
    P.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (confirm('Delete this session?')) { await FC.api('/api/admin/live/' + b.dataset.del, { method: 'DELETE' }); tabs.live(); } });
  };

  tabs.pages = async (editId) => {
    const { pages } = await FC.api('/api/admin/pages');
    const p = editId ? (await FC.api('/api/admin/pages/' + editId)).page : {};
    P.innerHTML = `<div class="card"><h2 style="margin-top:0">${p.id ? 'Edit page' : 'New syllabus or article page'}</h2><form id="pf"><input type="hidden" name="id" value="${p.id || ''}">
      <div class="filters"><div><label>Type</label><select name="kind"><option value="syllabus" ${p.kind === 'syllabus' ? 'selected' : ''}>Syllabus</option><option value="article" ${p.kind === 'article' ? 'selected' : ''}>Article / exam update</option></select></div>
      <div><label>Published</label><select name="published"><option value="1" ${p.published ? 'selected' : ''}>Yes, visible to everyone</option><option value="0" ${p.id && !p.published ? 'selected' : ''}>No, draft</option></select></div></div>
      ${field('Page title (H1)', 'title', p.title, 'required placeholder="TN MRB Food Safety Officer Syllabus 2026"')}
      ${field('Web address (slug, optional)', 'slug', p.slug, 'placeholder="tn-mrb-fso-syllabus"')}
      ${field('Google title (optional, under 60 characters)', 'seo_title', p.seo_title, 'maxlength="70" placeholder="TN MRB FSO Syllabus 2026 PDF: Unit-wise Topics"')}
      ${field('Google description (140–160 characters)', 'description', p.description, 'maxlength="300" placeholder="Unit-wise TN MRB Food Safety Officer syllabus 2026 with exam pattern, marks and the official PDF."')}
      ${field('Keywords (comma separated)', 'keywords', p.keywords, 'placeholder="tn fso syllabus, tn mrb fso syllabus pdf, food safety officer syllabus"')}
      <label>Content (Markdown: ## Heading, - bullet, **bold**, tables with | )</label><textarea name="body_md" rows="16" style="font-family:monospace">${FC.esc(p.body_md || '')}</textarea>
      <div class="filters"><div><label>PDF 1 (e.g. English syllabus, public download)</label><input type="file" name="file" accept="application/pdf">${p.file_name ? `<div class="small muted">Current: ${FC.esc(p.file_name)}</div>` : ''}</div>
      <div><label>PDF 2 (e.g. Tamil syllabus)</label><input type="file" name="file2" accept="application/pdf">${p.file2_name ? `<div class="small muted">Current: ${FC.esc(p.file2_name)}</div>` : ''}</div></div>
      <div style="margin-top:12px;display:flex;gap:8px"><button class="btn">Save</button>${p.id ? '<button type="button" class="btn ghost" id="newp">New page</button>' : ''}</div></form></div>
      <h2>Pages</h2><div class="card" style="padding:0"><table><tr><th>Title</th><th>Type</th><th>Status</th><th></th></tr>${pages.map(x => `<tr><td>${FC.esc(x.title)}<div class="small muted">/${x.kind === 'syllabus' ? 'syllabus' : 'articles'}/${FC.esc(x.slug)}</div></td><td>${x.kind}</td>
        <td>${x.published ? '<span class="pill free">Live</span>' : '<span class="pill">Draft</span>'}</td><td><a class="btn small ghost" target="_blank" href="/${x.kind === 'syllabus' ? 'syllabus' : 'articles'}/${x.slug}">View</a> <button class="btn small" data-edit="${x.id}">Edit</button> <button class="btn small red" data-del="${x.id}">Delete</button></td></tr>`).join('')}</table></div>`;
    P.querySelector('#pf').onsubmit = async e => { e.preventDefault(); try { const r = await FC.api('/api/admin/pages', { method: 'POST', body: new FormData(e.target) }); ok('Saved: ' + r.url); tabs.pages(); } catch (x) { err(x); } };
    const np = P.querySelector('#newp'); if (np) np.onclick = () => tabs.pages();
    P.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => tabs.pages(b.dataset.edit));
    P.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (confirm('Delete this page?')) { await FC.api('/api/admin/pages/' + b.dataset.del, { method: 'DELETE' }); tabs.pages(); } });
  };

  // tabs.quiz (Free quiz challenge) lives in admin-quiz.js

  tabs.links = async () => {
    const { links } = await FC.api('/api/admin/links');
    const form = (l = {}) => `<form class="card lkf" style="margin-bottom:10px"><input type="hidden" name="id" value="${l.id || ''}">
      <div class="filters"><div><label>Show on</label><select name="category"><option value="demo" ${l.category === 'demo' ? 'selected' : ''}>Demo classes page</option><option value="series" ${l.category === 'series' ? 'selected' : ''}>YouTube classes page (series / playlist)</option></select></div>
      ${field('Order', 'ord', l.ord || 0)}</div>${field('Title', 'title', l.title, 'required placeholder="FSS Act 2006: complete series"')}
      ${field('YouTube link (video or playlist)', 'url', l.url, 'required placeholder="https://www.youtube.com/playlist?list=..."')}${field('Short note (optional)', 'note', l.note)}
      <div style="margin-top:10px;display:flex;gap:8px"><button class="btn">${l.id ? 'Save' : 'Add'}</button>${l.id ? `<button type="button" class="btn red" data-del="${l.id}">Delete</button>` : ''}</div></form>`;
    P.innerHTML = `<p class="small muted">Videos and playlists are embedded from YouTube, so they cost you no server bandwidth and add views to your channel. Free videos uploaded here with the <b>Free</b> tick also appear on the Demo classes page.</p><h2>Add a link</h2>${form()}<h2>Links</h2>${links.map(form).join('')}`;
    P.querySelectorAll('.lkf').forEach(f => f.onsubmit = async e => { e.preventDefault(); try { await FC.api('/api/admin/links', { method: 'POST', body: Object.fromEntries(new FormData(f)) }); ok('Saved.'); tabs.links(); } catch (x) { err(x); } });
    P.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (confirm('Delete?')) { await FC.api('/api/admin/links/' + b.dataset.del, { method: 'DELETE' }); tabs.links(); } });
  };

  if (window.FCAdminStore) window.FCAdminStore({ tabs, P, ok, err });
  if (window.FCAdminCourses) window.FCAdminCourses({ tabs, P, ok, err });
  if (window.FCAdminBuyers) window.FCAdminBuyers({ tabs, P, ok, err });
  if (window.FCAdminQuiz) window.FCAdminQuiz({ tabs, P, ok, err });
  const menuButton = document.getElementById('admin-menu-toggle'), backdrop = document.getElementById('admin-backdrop');
  const setMenu = open => { document.body.classList.toggle('admin-menu-open', open); backdrop.hidden = !open; menuButton.setAttribute('aria-expanded', String(open)); };
  menuButton.onclick = () => setMenu(!document.body.classList.contains('admin-menu-open'));
  backdrop.onclick = () => setMenu(false);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') setMenu(false); });
  const subtitles = { ov: 'Site activity and launch readiness.', orders: 'Track payments, invoices and refunds.', buyers: 'See who bought each course and their access.', reports: 'Sales and course performance.', courses: 'Manage products and their learning paths.', videos: 'Upload and organise video classes.', books: 'Upload and assign PDF material.', tests: 'Create and manage mock tests.' };
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
    document.querySelectorAll('[data-tab]').forEach(x => { x.classList.remove('active'); x.removeAttribute('aria-current'); });
    b.classList.add('active'); b.setAttribute('aria-current', 'page');
    document.getElementById('admin-section-title').textContent = b.textContent.trim();
    document.getElementById('admin-section-subtitle').textContent = subtitles[b.dataset.tab] || 'Manage this section of the website.';
    setMenu(false);
    P.dataset.tab = b.dataset.tab;   // lets a tab's timers stop when another tab is opened
    msg.className = 'msg'; history.replaceState(null, '', '/admin#' + b.dataset.tab); tabs[b.dataset.tab]().catch(err); window.scrollTo(0, 0);
  });
  // /admin#course-5 opens that course's manager (used by "Close" in the book reader)
  const m = location.hash.match(/^#course-(\d+)$/);
  const selected = !m && location.hash.slice(1);
  if (selected && tabs[selected]) document.querySelector(`[data-tab="${selected}"]`).click();
  else if (m) { document.querySelector('[data-tab="courses"]').classList.add('active'); document.getElementById('admin-section-title').textContent = 'Courses'; tabs.courses(Number(m[1])).catch(err); }
  else document.querySelector('[data-tab="ov"]').click();
})();
