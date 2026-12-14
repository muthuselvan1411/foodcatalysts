// Admin → Courses: every course as a card, and a course manager page per course
// (details, books, videos, mock tests, club courses, test as a student).

// "Mock type" + "Chapter" boxes for the test import forms (here and in the Tests tab). Auto = guessed from the
// test name ("Unit 1 Mock 3 – Sec 4 to 16" → topic / section-wise, chapter 1). Decides where students find the
// mock (My Mock Tests → by chapter / by type) and which mock series unlocks it.
FC.mockTypeFields = () => `<div><label>Mock type</label><select name="series"><option value="auto">Auto (from the test name)</option>
  <option value="topic">Topic / section-wise mock</option><option value="chapter">Chapter-wise mock</option><option value="full">Full portion mock</option>
  <option value="pyq">PYQ mock</option><option value="none">Not a mock (quiz / other)</option></select></div>
  <div><label>Chapter no. (topic &amp; chapter mocks)</label><input name="unit_no" inputmode="numeric" placeholder="auto, e.g. 1"></div>`;

FC.mockTypeNote = r => {
  const L = { topic: 'Topic / section-wise mock', chapter: 'Chapter-wise mock', full: 'Full portion mock', pyq: 'PYQ mock' };
  return r.series ? ` · ${L[r.series]}${r.unit_no ? ', chapter ' + r.unit_no : ''}` : ' · not a mock (change in the Tests tab if needed)';
};

// Delete a test (used here and in the Tests tab). Asks a second time if students have already taken it.
// Returns the server's answer, or null if the admin cancelled.
FC.deleteTest = async (id, title) => {
  if (!confirm(`Delete the test${title ? ` "${title}"` : ''} for good?\n\nIt is also taken out of every course that has it. This cannot be undone.`)) return null;
  const go = force => FC.api(`/api/admin/tests/${id}/delete`, { method: 'POST', body: { force } });
  try { return await go(false); }
  catch (x) {
    if (!(x.data && x.data.needForce)) throw x;
    if (!confirm(`${x.message}\n\nDelete the test and their scores anyway?\n(To keep the scores, press Cancel and untick "Published" in the Tests tab: students then no longer see the test.)`)) return null;
    return go(true);
  }
};

window.FCAdminCourses = function ({ tabs, P, ok, err }) {
  const e = FC.esc, R = p => '₹' + Math.round((p || 0) / 100).toLocaleString('en-IN'), rs = p => (p || p === 0 ? Math.round(p / 100) : '');
  const api = (u, o) => FC.api('/api/admin/store' + u, o);
  const KL = { batch: 'Complete course (Batch page)', unit: 'Unit class pack', materials: 'Study materials / course', chapter_set: 'Chapter set', book: 'Single book', pyq: 'PYQ book', pyq_combo: 'PYQ combo', mock: 'Mock series', test_series: 'Test series' };
  const WIDE = { all_books: 'All books', all_tests: 'All tests', all_videos: 'All videos', test_series: 'Mock series', unit_tests: 'Unit mocks', unit_videos: 'Unit classes' };
  const chk = 'style="width:18px;min-height:0;flex:none"';
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  // the address bar remembers the open course (/admin#course-5), so Close in the book reader comes back here
  const setHash = h => history.replaceState(null, '', location.pathname + (h ? '#' + h : ''));
  const into = {};   // per course: the chapter chosen in "Put into" (kept while the admin works on the course)

  // ---------------- all courses as cards
  tabs.courses = async (id) => {
    if (id) return manage(id);
    setHash('');
    const { courses } = await api('/courses');
    const main = courses.find(c => c.slug === 'catalyst-batch-1');
    P.innerHTML = `${main && !main.active ? `<div class="card" style="border:2px solid var(--red);background:#fde4e2;margin-bottom:14px"><b>⚠ Your main course "${e(main.title)}" is hidden (not on sale).</b>
        <div class="small" style="margin:4px 0 8px">Visitors cannot buy it, and the Compare, Video Classes and home pages leave out its Enrol buttons and the "You save" box.</div>
        <button class="btn small buy" data-m="${main.id}">Open it → tick "On sale" → Save</button></div>` : ''}
      <div class="card" style="margin-bottom:14px;display:flex;gap:10px;flex-wrap:wrap;align-items:end">
        <form id="newc" style="display:flex;gap:8px;flex:1;min-width:260px;align-items:end"><div style="flex:1"><label>New course title</label><input name="title" placeholder="FSO Complete Notes 2027" required></div><button class="btn green" style="flex:none">+ Create course</button></form>
        <div class="small muted" style="flex-basis:100%">A new course starts hidden (not on sale). Add books, videos and tests, set the price, then tick "On sale".</div></div>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(260px,1fr))">${courses.map(c => `<div class="card" style="border-top:5px solid ${e(c.color || '#2B1745')};display:flex;flex-direction:column;gap:6px">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:start"><b style="font-family:var(--head)">${e(c.title)}</b>${c.active ? '<span class="pill free">On sale</span>' : '<span class="pill">Hidden</span>'}</div>
        <div class="small muted">${e(KL[c.kind] || c.kind || '')}${c.badge ? ' · ' + e(c.badge) : ''}</div>
        <div>${c.mrp_paise > c.price_paise ? `<s class="muted small">${R(c.mrp_paise)}</s> ` : ''}<b>${R(c.price_paise)}</b></div>
        <div class="small">📘 ${plural(c.books, 'book')} · 🎬 ${plural(c.videos, 'video')} · 📝 ${plural(c.tests, 'test')} · 📦 ${plural(c.courses, 'included course')}</div>
        ${c.wide.length ? `<div class="small muted">Also: ${c.wide.map(w => WIDE[w] || w).join(', ')}</div>` : ''}
        <div class="small muted">${plural(c.students, 'student')} with access</div>
        <div style="display:flex;gap:6px;margin-top:auto"><button class="btn small" data-m="${c.id}">Manage</button><a class="btn small ghost" target="_blank" href="${e(c.url)}">View page</a></div></div>`).join('')}</div>`;
    P.querySelector('#newc').onsubmit = async ev => {
      ev.preventDefault();
      try { const r = await api('/courses', { method: 'POST', body: { title: ev.target.title.value } }); ok('Course created. Fill in the details and add its contents.'); manage(r.id); } catch (x) { err(x); }
    };
    P.querySelectorAll('[data-m]').forEach(b => { b.onclick = () => manage(Number(b.dataset.m)); });
  };

  // ---------------- one course
  async function manage(id) {
    const d = await api('/courses/' + id);
    setHash('course-' + id);
    const back = encodeURIComponent('/admin#course-' + id);
    const ICON = { book: '📘', video: '🎬', test: '📝' }, KIND = { book: 'Book', video: 'Class', test: 'Mock test' };
    const planNote = x => x.type === 'book' ? `${x.pages} pages` : x.type === 'video' ? (x.status === 'ready' ? 'ready' : x.status) : `${x.questions} questions${x.published ? '' : ' · draft'}`;
    const c = d.course;
    const mine = list => list.filter(x => x.in), rest = list => list.filter(x => !x.in);
    // one upload can sit in many courses: add what is already on the site instead of uploading it again
    const addList = (list, type, label) => rest(list).length ? `<details style="margin-top:10px"><summary class="small"><b>Add existing ${label} (${rest(list).length}): already uploaded, no need to upload again</b></summary>
      <input type="search" data-find placeholder="Search ${label}…" style="margin-top:6px">
      <div style="max-height:300px;overflow:auto;margin-top:6px">${rest(list).map(x => `<label data-row style="font-weight:400;display:flex;gap:8px;margin:4px 0;align-items:baseline"><input type="checkbox" data-add="${type}" value="${x.id}" ${chk}>
        <span>${e(x.title)} <span class="small muted">#${x.id}${x.used && x.used.length ? ` · in ${x.used.slice(0, 3).map(e).join(', ')}${x.used.length > 3 ? ` +${x.used.length - 3} more` : ''}` : ' · not in any course yet'}</span></span></label>`).join('')}</div></details>` : '';
    const demoBox = `<label style="font-weight:400;display:flex;gap:8px;align-items:center;flex:none;margin-top:18px"><input type="checkbox" name="demo_flag" ${chk}>Free demo</label>`;
    const row = (cells, acts) => `<tr>${cells.map(x => `<td>${x}</td>`).join('')}<td style="white-space:nowrap">${acts}</td></tr>`;
    const pill = s => s === 'ready' ? '<span class="pill free">Ready</span>' : s === 'processing' ? '<span class="pill">Processing…</span>' : '<span class="pill locked">Failed</span>';
    const status = v => `<span data-vstat="${v.id}">${pill(v.status)}</span>`;
    const students = d.students;
    const myBooks = mine(d.books);

    // ---- chapters: the plan as a tree (chapter → sub-chapter → books / classes / tests)
    const tree = d.tree || d.plan.map(x => ({ kind: 'item', ...x }));
    const secs = d.sections || [];
    const secLabel = s => `${s.depth ? 'Sub-chapter' : 'Chapter'} ${s.no}: ${s.title}`;
    const chapterOf = new Map(d.plan.map(x => [x.type + ':' + x.id, x.chapter]));   // "1.2 Sampling" or ''
    const inChap = (type, id) => { const c = chapterOf.get(type + ':' + id); return c ? ` <span class="small muted">· in ${e(c)}</span>` : ''; };
    // "Put into" list for uploads and "add existing" (the course top, or a chapter / sub-chapter)
    const putInto = `<div style="flex:2"><label>Put into</label><select name="section_id"><option value="">Course (not in a chapter)</option>${secs.map(s => `<option value="${s.id}">${s.depth ? '   ↳ ' : ''}${e(secLabel(s))}</option>`).join('')}</select></div>`;
    const countIn = list => list.reduce((n, x) => n + (x.kind === 'section' ? countIn(x.children) : 1), 0);
    const moveOpts = (forSection, self) => `<option value="">Move to…</option><option value="top">${forSection ? 'Make it a main chapter' : 'Course (not in a chapter)'}</option>${secs
      .filter(s => (forSection ? !s.depth && s.id !== self : true)).map(s => `<option value="${s.id}">${s.depth ? '↳ ' : ''}${e(secLabel(s))}</option>`).join('')}`;
    let stepNo = 0;
    const nodes = (list, depth) => list.map(x => x.kind === 'section'
      ? `<div class="pnode psec" draggable="true" data-sec="${x.id}" data-title="${e(x.title)}" data-note="${e(x.note || '')}" data-n="${countIn(x.children)}" data-subs="${x.children.filter(c => c.kind === 'section').length}">
          <div class="phead"><span class="grip" title="Drag to move">⠿</span><span class="chap-no">${depth ? 'Sub-chapter' : 'Chapter'} <span class="sno">${e(x.no)}</span></span>
            <b class="stitle">${e(x.title)}</b><span class="small muted scount"></span>${x.note ? `<span class="small muted">· note: ${e(x.note)}</span>` : ''}
            <span class="pacts">${depth ? '' : '<button type="button" class="btn small ghost" data-addsub>+ Sub-chapter</button>'}
              <button type="button" class="btn small ghost" data-addhere>+ Add content here</button><button type="button" class="btn small ghost" data-ren>✏ Rename</button>
              ${x.children.some(c => c.kind === 'section') ? '' : `<select data-move="section">${moveOpts(true, x.id)}</select>`}
              <button type="button" class="btn small ghost" data-up title="Move up">▲</button><button type="button" class="btn small ghost" data-down title="Move down">▼</button>
              <button type="button" class="btn small red" data-delsec title="Delete this ${depth ? 'sub-chapter' : 'chapter'}">🗑</button></span></div>
          <div class="pbox"></div>
          <div class="plist">${nodes(x.children, depth + 1)}</div><div class="pempty">Empty: drop items here, or use "+ Add content here". Students see "Will be uploaded soon".</div></div>`
      : `<div class="pnode pitem" draggable="true" data-type="${x.type}" data-id="${x.id}">
          <span class="grip" title="Drag to move">⠿</span><span class="pno">${++stepNo}</span><span style="font-size:20px">${ICON[x.type]}</span>
          <div class="t"><b>${e(x.title)}</b><span class="small muted">${KIND[x.type]} · ${e(planNote(x))}</span></div>
          <span class="pacts"><select data-move="item">${moveOpts(false)}</select>
            <button type="button" class="btn small ghost" data-up title="Move up">▲</button><button type="button" class="btn small ghost" data-down title="Move down">▼</button>
            <button type="button" class="btn small ${x.demo ? 'green' : 'ghost'}" data-demo="${x.type}" data-id="${x.id}" data-on="${x.demo ? 1 : 0}" title="A free demo opens for anyone who logs in (free sign-up) and is shown on the course's buying page">${x.demo ? '★ Free demo' : '☆ Make free demo'}</button>
            <button type="button" class="btn small ghost" data-rm="${x.type}" data-id="${x.id}" title="Take it out of this course (not deleted)">Remove</button></span></div>`).join('');

    P.innerHTML = `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button class="btn small ghost" id="back">← All courses</button>
        <a class="btn small ghost" target="_blank" href="${e(c.url)}">View public course page</a><button class="btn small ghost" id="upsell">Upsell rules &amp; sample pages</button>
        <button class="btn small red" id="delc" style="margin-left:auto">🗑 Delete course</button></div>
      <h1 style="margin:14px 0 4px">${e(c.title)}</h1><div class="small muted">${c.active ? 'On sale' : 'Hidden (not on sale)'} · ${R(c.price_paise)} · web address ${e(c.url)}</div>

      <form class="card" id="det" style="margin-top:14px"><h2 style="margin-top:0">1. Details</h2>
        <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:0 16px">
          <div style="grid-column:1/-1"><label>Title</label><input name="title" value="${e(c.title)}" required></div>
          <div><label>Type (which shop page lists it)</label><select name="kind">${d.kinds.map(k => `<option value="${k}" ${k === c.kind ? 'selected' : ''}>${e(KL[k] || k)}</option>`).join('')}</select></div>
          <div><label>Web address (slug)</label><input name="slug" value="${e(c.slug)}"></div>
          <div><label>MRP ₹</label><input name="mrp" inputmode="numeric" value="${rs(c.mrp_paise)}" placeholder="2999"></div>
          <div><label>Offer price ₹</label><input name="price" inputmode="numeric" value="${rs(c.price_paise)}" required></div>
          <div><label>Validity (days, empty = no expiry)</label><input name="validity_days" inputmode="numeric" value="${c.validity_days ?? ''}" placeholder="365"></div>
          <div><label>…or valid until (date)</label><input type="date" name="valid_until" value="${e(c.valid_until || '')}"></div>
          <div><label>Badge (optional)</label><input name="badge" value="${e(c.badge || '')}" placeholder="Best value"></div>
          <div><label>Card colour</label><input type="color" name="color" value="${e(c.color || '#2B1745')}" style="height:44px;padding:4px"></div>
        </div>
        <label>Short description (one line)</label><input name="tagline" value="${e(c.tagline || '')}" maxlength="300">
        <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:0 16px">
          <div><label>What you get (one point per line)</label><textarea name="features_md" rows="6">${e(c.features_md || '')}</textarea></div>
          <div><label>Long description (Markdown: ## heading, - point, **bold**)</label><textarea name="body_md" rows="6">${e(c.body_md || '')}</textarea></div></div>
        <label style="font-weight:600;display:flex;gap:8px;margin-top:12px"><input type="checkbox" name="active" ${c.active ? 'checked' : ''} ${chk}>On sale (shown on the website with a Buy button)</label>
        <div style="margin-top:12px"><button class="btn green">💾 Save details</button></div></form>

      <div class="card" style="margin-top:14px"><h2 style="margin-top:0">Selling cover image</h2><p class="small muted">Shown on the selling card and product page for study materials, mock tests, video classes and Catalyst Batch 1. JPG, PNG or WebP, up to 5 MB.</p>
        ${c.cover_image ? `<img class="product-cover" src="/media/c/${e(c.cover_image)}" alt="${e(c.title)} cover" style="max-width:180px;margin-bottom:12px">` : ''}
        <form id="coverform" class="filters" style="align-items:end"><div><label>Cover image</label><input type="file" name="cover" accept="image/jpeg,image/png,image/webp" required></div><button class="btn" style="flex:none">Upload cover</button></form></div>
      <div class="card" style="margin-top:14px"><h2 style="margin-top:0">2. Course plan: chapters and order</h2>
        <div class="small muted">Make chapters (e.g. "Chapter 1: FSS Act") and sub-chapters inside them. Books, classes and mock tests can sit in any chapter or
          sub-chapter, or outside chapters. Students follow this order from top to bottom. Drag a row by ⠿, or use ▲ ▼ and "Move to". Changes are saved at once.
          A chapter with nothing ready yet shows students <b>"Will be uploaded soon"</b> for the whole chapter.</div>
        <form id="newsec" class="filters" style="align-items:end;margin-top:10px"><div style="flex:2"><label>New chapter</label><input name="title" placeholder="Chapter 1: Food Safety and Standards Act, 2006" required maxlength="160"></div>
          <button class="btn green" style="flex:none">+ Add chapter</button></form>
        ${tree.length ? `<div id="plan" class="plist" style="margin-top:10px">${nodes(tree, 0)}</div>
          <div class="small muted" style="margin-top:8px">Students open this as <b>Dashboard → My purchases → Open</b>.</div>`
        : '<p class="muted small">Nothing yet. Add chapters here, then upload or add books, videos and mock tests below (choose the chapter in "Put into").</p>'}</div>

      <div class="card" style="margin-top:14px"><h2 style="margin-top:0">3. Books (PDF) <span class="small muted">${myBooks.length} in this course</span></h2>
        <form id="bk" class="filters" style="align-items:end"><div style="flex:2"><label>Book title</label><input name="title" placeholder="Unit 5: Food Microbiology"></div>
          <div style="flex:2"><label>PDF file</label><input type="file" name="pdf" accept="application/pdf" required></div>${putInto}${demoBox}<button class="btn" style="flex:none">Upload into this course</button></form>
        <div class="small muted">The PDF stays on the server. Students only see page images with their name, email and ID burnt in.</div>
        ${myBooks.length ? `<table style="margin-top:10px"><tr><th>Book</th><th>Pages</th><th></th></tr>${myBooks.map(b => row([`${e(b.title)} <span class="small muted">#${b.id}</span>${inChap('book', b.id)}`, b.pages],
          `<a class="btn small ghost" href="/viewer?b=${b.id}&back=${back}">Open (as admin)</a> <button class="btn small ghost" data-wm="${b.id}">Watermark check</button> <button class="btn small ghost" data-rm="book" data-id="${b.id}" title="Take it out of this course only">Remove</button> <button class="btn small red" data-delfile="book" data-id="${b.id}" data-title="${e(b.title)}" title="Delete the book everywhere">Delete</button>`)).join('')}</table>` : '<p class="muted small">No books in this course yet.</p>'}
        ${addList(d.books, 'book', 'books')}</div>

      <div class="card" style="margin-top:14px" id="sample-box"><h2 style="margin-top:0">📄 Sample material ("Look inside" on the course page)</h2>
        <div class="small muted" style="margin-bottom:8px">Choose a PDF and the pages visitors may see before buying (up to 12, e.g. <b>3-5, 12, 40</b>). They are shown as pictures with a red "SAMPLE · FOOD CATALYSTS" watermark; the PDF itself is never sent.
          A course without its own sample shows the samples of the courses clubbed inside it.</div>
        <form id="smp" class="filters" style="align-items:end"><div style="flex:3"><label>PDF</label><select name="book_id"><option value="">— no sample of its own —</option>
          ${myBooks.length ? `<optgroup label="Books in this course">${myBooks.map(b => `<option value="${b.id}" ${d.sample.book_id === b.id ? 'selected' : ''}>${e(b.title)} (${b.pages} pages)</option>`).join('')}</optgroup>` : ''}
          <optgroup label="Other books">${d.books.filter(b => !b.in).map(b => `<option value="${b.id}" ${d.sample.book_id === b.id ? 'selected' : ''}>${e(b.title)} (${b.pages} pages)</option>`).join('')}</optgroup></select></div>
          <div style="flex:2"><label>Pages</label><input name="pages" value="${e(d.sample.pages)}" placeholder="1-6"></div><button class="btn" style="flex:none">Save sample</button></form>
        ${d.sample.shown.length ? `<div class="small" style="margin:10px 0 6px"><b>Visitors see now (${d.sample.shown.length} page${d.sample.shown.length > 1 ? 's' : ''})</b>${d.sample.shown.some(s => s.inherited) ? ' <span class="muted">· from the courses clubbed inside</span>' : ''} · <a href="${e(d.course.url)}#look" target="_blank">open the course page ↗</a></div>
          <div style="display:flex;gap:8px;overflow:auto;padding-bottom:6px">${d.sample.shown.map(s => `<a href="${s.img}" target="_blank" title="${e(s.book)} · page ${s.page}" style="flex:none"><img src="${s.img}" alt="" loading="lazy" style="height:150px;border:1px solid var(--line);border-radius:8px"></a>`).join('')}</div>`
        : '<p class="small" style="color:var(--red);margin:8px 0 0">No sample yet: visitors see no "Look inside" for this course.</p>'}</div>

      <div class="card" style="margin-top:14px"><h2 style="margin-top:0">4. Videos <span class="small muted">${mine(d.videos).length} in this course</span></h2>
        <form id="vd" class="filters" style="align-items:end"><div style="flex:2"><label>Video title</label><input name="title" required placeholder="Class 12: FSS Act, Sections 36–45"></div>
          <div style="flex:2"><label>Video file (MP4, up to 4 GB)</label><input type="file" name="video" accept="video/*"></div>
          <div style="flex:none"><label>Free preview?</label><select name="free"><option value="0">No</option><option value="1">Yes</option></select></div>
          ${putInto}${demoBox}<button class="btn" style="flex:none">Upload into this course</button></form>
        <div class="small muted">After upload the server makes encrypted 720p pieces; this takes about half the video's length. <span id="vprog"></span></div>
        ${mine(d.videos).length ? `<table style="margin-top:10px"><tr><th>Video</th><th>Status</th><th></th></tr>${mine(d.videos).map(v => row([`${e(v.title)} <span class="small muted">#${v.id}${v.free ? ' · free' : ''}</span>${inChap('video', v.id)}`, status(v)],
          `${v.status === 'ready' ? `<a class="btn small ghost" target="_blank" href="/watch?v=${v.id}">Play</a> ` : ''}<button class="btn small ghost" data-rm="video" data-id="${v.id}" title="Take it out of this course only">Remove</button> <button class="btn small red" data-delfile="video" data-id="${v.id}" data-title="${e(v.title)}" title="Delete the video everywhere">Delete</button>`)).join('')}</table>` : '<p class="muted small">No videos in this course yet.</p>'}
        ${addList(d.videos, 'video', 'videos')}</div>

      <div class="card" style="margin-top:14px"><h2 style="margin-top:0">5. Mock tests &amp; question banks <span class="small muted">${mine(d.tests).length} in this course</span></h2>
        <div class="small" style="margin-bottom:8px">Templates: <a href="/api/admin/question-template.xlsx">📊 Excel template</a> · <a href="/api/admin/question-template.csv">📄 CSV template</a>
          <span class="muted">Columns: Section (or Unit), Topic, Question, Option A–E, Answer, Marks, Negative, Explanation, Source, Difficulty.</span></div>
        <div class="filters" style="flex:none"><button type="button" class="btn small" data-mode="file">📊 Excel / CSV file</button><button type="button" class="btn small ghost" data-mode="paste">✍ Paste questions</button></div>
        <form id="ts">
          <div class="filters"><div style="flex:2"><label>Test name</label><input name="title" placeholder="Unit 5 Mock Test 1 (Excel: may be left empty)"></div>${putInto}</div>
          <div class="filters">${FC.mockTypeFields()}
            <div><label>Type</label><select name="kind"><option value="mock">Mock test</option><option value="subject">Question bank / subject test</option><option value="sectional">Sectional test</option><option value="pyq">Previous year paper</option><option value="quiz">Quiz</option></select></div></div>
          <div class="filters"><div><label>Time (min)</label><input name="duration" inputmode="numeric" placeholder="120"></div><div><label>Marks each</label><input name="marks" placeholder="0.5"></div><div><label>Negative mark</label><input name="neg" placeholder="0"></div>
            <div><label>Show to students now?</label><select name="published"><option value="yes">Yes, publish</option><option value="no">No, draft</option></select></div>${demoBox}</div>
          <div class="small muted">Empty boxes use the Excel "Test" sheet, or else the TN MRB pattern: 120 min, ½ mark each, no negative marking.</div>
          <div id="m-file"><label>Excel (.xlsx) or CSV file</label><input type="file" name="file" accept=".xlsx,.csv"></div>
          <div id="m-paste" style="display:none"><label>Paste the questions</label><textarea name="text" rows="10" style="font-family:monospace" placeholder="Section: Food Laws&#10;1. Which section of the FSS Act, 2006 deals with the powers of the Food Safety Officer?&#10;A. Section 29&#10;B. Section 30&#10;C. Section 38&#10;D. Section 42&#10;Answer: C&#10;Topic: FSS Act officers&#10;Explanation: Sec 38 lists the powers of the FSO."></textarea></div>
          <div style="margin-top:10px"><button class="btn green">Check &amp; add to this course</button></div></form>
        ${mine(d.tests).length ? `<table style="margin-top:10px"><tr><th>Test</th><th>Qs</th><th>Pattern</th><th>Status</th><th></th></tr>${mine(d.tests).map(t => row([`${e(t.title)} <span class="small muted">#${t.id} · ${e(t.kind)}</span>${inChap('test', t.id)}`, t.questions,
          `<span class="small">${t.duration_min} min · ${t.marks_per_q}/q · −${t.neg_mark}</span>`, t.published ? '<span class="pill free">Published</span>' : '<span class="pill">Draft</span>'],
          `<a class="btn small ghost" target="_blank" href="/instructions?t=${t.id}">Preview</a> <button class="btn small ghost" data-rm="test" data-id="${t.id}" title="Take it out of this course only">Remove</button> <button class="btn small red" data-deltest="${t.id}" data-title="${e(t.title)}" title="Delete the test everywhere">Delete</button>`)).join('')}</table>` : '<p class="muted small">No tests in this course yet.</p>'}
        ${addList(d.tests, 'test', 'tests')}</div>

      <div class="card" style="margin-top:14px"><h2 style="margin-top:0">6. Club courses</h2>
        <div class="small muted">Tick the courses this course includes (for example: Complete course = Video classes + Mock course + PDF books course). Buyers get everything inside them,
          also the courses clubbed inside those. Anyone who already paid for a ticked course pays only the difference. Nothing is uploaded twice: the same PDF, video or test can sit in many courses ("Add existing").</div>
        <div class="card" style="margin-top:8px;background:#FFFDF6"><b>A buyer of this course gets in total:</b> 📘 ${plural(d.totals.books, 'book')} · 🎬 ${plural(d.totals.videos, 'video')} · 📝 ${plural(d.totals.tests, 'test')}${d.totals.courses ? ` (this course + ${plural(d.totals.courses, 'clubbed course')})` : ''}${d.totals.wide.length ? ` · also: ${d.totals.wide.map(w => WIDE[w] || w).join(', ')}` : ''}</div>
        ${d.wide.length ? `<div class="small" style="margin-top:6px">This course also unlocks: <b>${d.wide.map(w => (WIDE[w.item_type] || w.item_type) + (w.item_id ? ' ' + w.item_id : '')).join(', ')}</b> (change in "Upsell rules").</div>` : ''}
        <div style="columns:2;margin-top:10px">${d.courses.map(x => `<label style="font-weight:400;display:flex;gap:8px;margin:4px 0;break-inside:avoid${x.blocked ? ';opacity:.5' : ''}" ${x.blocked ? 'title="This course already contains the one you are editing"' : ''}>
          <input type="checkbox" data-inc="${x.id}" ${x.in ? 'checked' : ''} ${x.blocked ? 'disabled' : ''} ${chk}>${e(x.title)} <span class="small muted">${R(x.price_paise)}${x.active ? '' : ' · hidden'}</span></label>`).join('')}</div></div>

      <div class="card" style="margin-top:14px"><h2 style="margin-top:0">7. Test as a student</h2>
        <div class="small muted">The student signs up with an email code first. Give the course to that email to test their access.</div>
        <form id="gr" class="filters" style="align-items:end"><div><label>Student email</label><input name="email" type="email" placeholder="student@example.com" required></div><button class="btn" style="flex:none">Give this course</button></form>
        <ol class="small" style="margin:8px 0 0 18px"><li>Ask the student to verify that email address with a code and create an account.</li><li>Give the course to their email above, then log in as the student.</li><li>Open My Books and check the student watermark on each page.</li></ol>
        ${students.length ? `<table style="margin-top:10px"><tr><th>Student</th><th>How</th><th>Since</th><th></th></tr>${students.map(s => row([`${e(s.name)} <span class="small muted">ID ${s.id} · ${/^\d{10}$/.test(s.phone || '') ? e(s.phone) : e(s.email || '')}</span>`, e(s.source), FC.date(s.created_at)],
          `<button class="btn small red" data-rev="${s.eid}">Remove access</button>`)).join('')}</table>` : '<p class="small muted">Nobody has this course yet.</p>'}
        <div id="wmbox" style="margin-top:12px">${myBooks.length && students.length ? `<div class="filters" style="align-items:end"><div><label>Watermark check: book</label><select id="wmb">${myBooks.map(b => `<option value="${b.id}">${e(b.title)}</option>`).join('')}</select></div>
          <div><label>as student</label><select id="wmu">${students.map(s => `<option value="${s.id}">${e(s.name)} (ID ${s.id})</option>`).join('')}</select></div><div style="flex:0"><label>Page</label><input id="wmp" value="1" inputmode="numeric" style="width:70px"></div>
          <button class="btn small" id="wmgo" style="flex:none">Show page</button></div><div id="wmimg"></div>` : '<div class="small muted">Add a book and give the course to a student to see a watermark preview here.</div>'}</div></div>`;

    P.querySelector('#back').onclick = () => tabs.courses();
    P.querySelector('#upsell').onclick = () => tabs.store(c.id);
    P.querySelector('#delc').onclick = async () => {
      if (!confirm(`Delete the course "${c.title}"?\n\n• If anyone has bought it or was given it, it is only HIDDEN: it goes off the website and cannot be bought, but those students keep their access.\n• Otherwise it is deleted for good.\n\nThe books, videos and tests inside are NOT deleted.`)) return;
      try { const r = await api(`/courses/${id}/delete`, { method: 'POST', body: {} }); ok(r.message); tabs.courses(); } catch (x) { err(x); }
    };
    P.querySelectorAll('[data-deltest]').forEach(b => { b.onclick = async () => {
      try { const r = await FC.deleteTest(b.dataset.deltest, b.dataset.title); if (r) reload(r.message); } catch (x) { err(x); }
    }; });
    // reload the course manager where the admin was (same scroll place)
    const reload = async msg => { const y = scrollY; await manage(id); scrollTo(0, y); if (msg) ok(msg); };

    // while a video is being processed, check every 5 s and update only its status (forms keep what was typed)
    clearTimeout(manage.poll);
    const watch = () => {
      if (!P.querySelector('[data-vstat]') || ![...P.querySelectorAll('[data-vstat]')].some(x => x.textContent.startsWith('Processing'))) return;
      manage.poll = setTimeout(async () => {
        if (location.hash !== '#course-' + id) return;
        try {
          const now = await api('/courses/' + id);
          for (const v of now.videos) { const el = P.querySelector(`[data-vstat="${v.id}"]`); if (el) el.innerHTML = pill(v.status); }
        } catch (_) {}
        watch();
      }, 5000);
    };
    watch();

    // "Put into": the same chapter stays chosen after an upload (until changed), in all three upload boxes
    if (into[id] && !secs.some(s => String(s.id) === String(into[id]))) delete into[id];
    P.querySelectorAll('select[name=section_id]').forEach(s => {
      if (into[id]) { s.value = into[id]; s.style.boxShadow = '0 0 0 3px #C4F56B'; }
      s.onchange = () => { into[id] = s.value; P.querySelectorAll('select[name=section_id]').forEach(o => { o.value = s.value; o.style.boxShadow = s.value ? '0 0 0 3px #C4F56B' : ''; }); };
    });

    // ---- course plan: chapters, sub-chapters and items
    P.querySelector('#newsec').onsubmit = async ev => {
      ev.preventDefault();
      try { await api(`/courses/${id}/sections`, { method: 'POST', body: { title: ev.target.title.value } }); reload('Chapter added at the end. Add content into it with "+ Add content here", or drag items into it.'); } catch (x) { err(x); }
    };
    const plan = P.querySelector('#plan');
    if (plan) {
      const kids = list => [...list.children].filter(n => n.classList.contains('pnode'));
      const listOf = sec => sec.querySelector(':scope>.plist');
      const depthOf = list => { let n = 0, s = list.closest('.psec'); while (s) { n++; s = s.parentElement.closest('.psec'); } return n; };
      // a chapter may go at the top (depth 0) or into a chapter (depth 1, then it is a sub-chapter), but a chapter
      // that has sub-chapters stays at the top, and nothing deeper than sub-chapters
      const fits = (node, list) => !node.classList.contains('psec') || (depthOf(list) <= (listOf(node).querySelector('.psec') ? 0 : 1));
      const serial = list => kids(list).map(n => n.classList.contains('psec') ? { kind: 'section', id: Number(n.dataset.sec), children: serial(listOf(n)) } : { type: n.dataset.type, id: Number(n.dataset.id) });
      // numbers, labels and "empty" boxes after a move (no reload, so the admin keeps the place)
      const renumber = () => {
        let step = 0;
        const walk = (list, prefix) => {
          let c = 0;
          for (const n of kids(list)) {
            if (n.classList.contains('pitem')) { n.querySelector('.pno').textContent = ++step; continue; }
            const no = prefix ? `${prefix}.${++c}` : String(++c);
            n.querySelector('.sno').textContent = no;
            n.querySelector('.chap-no').firstChild.textContent = prefix ? 'Sub-chapter ' : 'Chapter ';
            const sub = n.querySelector(':scope>.phead [data-addsub]'); if (sub) sub.style.display = prefix ? 'none' : '';
            const l = listOf(n), cnt = l.querySelectorAll('.pitem').length;
            n.querySelector(':scope>.phead .scount').textContent = cnt ? `· ${cnt} item${cnt === 1 ? '' : 's'}` : '';
            n.querySelector(':scope>.pempty').hidden = kids(l).length > 0;
            walk(l, no);
          }
        };
        walk(plan, '');
      };
      renumber();
      const save = async (andReload) => {
        renumber();
        try { await api(`/courses/${id}/plan`, { method: 'POST', body: { tree: serial(plan) } });
          if (andReload) reload('Moved. Students see the new order now.'); else ok('Order saved. Students see the new order now.'); }
        catch (x) { err(x); reload(); }
      };
      // ▲ ▼ inside the same chapter
      plan.querySelectorAll('[data-up]').forEach(b => { b.onclick = () => { const r = b.closest('.pnode'), p = r.previousElementSibling; if (p) { r.parentElement.insertBefore(r, p); save(); } }; });
      plan.querySelectorAll('[data-down]').forEach(b => { b.onclick = () => { const r = b.closest('.pnode'), n = r.nextElementSibling; if (n) { r.parentElement.insertBefore(n, r); save(); } }; });
      // "Move to…": to the end of a chapter / sub-chapter, or to the course top
      plan.querySelectorAll('[data-move]').forEach(s => { s.onchange = () => {
        if (!s.value) return;
        const node = s.closest('.pnode'), to = s.value === 'top' ? plan : listOf(plan.querySelector(`.psec[data-sec="${s.value}"]`));
        if (!to || node.contains(to) || !fits(node, to)) { s.value = ''; return err('It cannot go there (a sub-chapter cannot hold another sub-chapter).'); }
        to.append(node); save(true);
      }; });
      // drag and drop (rows are dragged by ⠿ or anywhere on the row except buttons, boxes and lists)
      plan.addEventListener('mousedown', ev => { const busy = ev.target.closest('input,select,textarea,button,a,.pbox'); plan.querySelectorAll('.pnode').forEach(n => { n.draggable = !busy; }); });
      let dragged = null;
      plan.addEventListener('dragstart', ev => { dragged = ev.target.closest && ev.target.closest('.pnode'); if (dragged) { dragged.style.opacity = '.4'; ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', ''); } });
      plan.addEventListener('dragover', ev => {
        if (!dragged) return;
        let list, before = null;
        const empty = ev.target.closest('.pempty'), over = ev.target.closest('.pnode');
        if (empty) list = empty.previousElementSibling;   // the chapter's (empty) list
        else if (over && over !== dragged && !dragged.contains(over)) {
          list = over.parentElement;
          const box = (over.classList.contains('psec') ? over.querySelector('.phead') : over).getBoundingClientRect();
          before = ev.clientY > box.top + box.height / 2 ? over.nextElementSibling : over;   // lower half of a chapter's name = after the whole chapter
        } else return;
        if (!list || dragged.contains(list) || !fits(dragged, list)) return;
        ev.preventDefault();
        if (dragged.parentElement !== list || (before !== dragged && dragged.nextElementSibling !== before)) { list.insertBefore(dragged, before); renumber(); }
      });
      plan.addEventListener('drop', ev => ev.preventDefault());
      plan.addEventListener('dragend', () => { if (dragged) { dragged.style.opacity = ''; dragged = null; save(); } });

      // chapter buttons: small boxes open under the chapter name
      const box = (sec, html) => { const b = sec.querySelector(':scope>.pbox'); b.innerHTML = html; b.querySelector('[data-cancel]').onclick = () => { b.innerHTML = ''; }; return b; };
      plan.querySelectorAll('[data-addsub]').forEach(b => { b.onclick = () => {
        const sec = b.closest('.psec');
        const f = box(sec, `<form class="filters" style="align-items:end"><div style="flex:2"><label>New sub-chapter in "${e(sec.dataset.title)}"</label><input name="title" required maxlength="160" placeholder="1.1 Definitions"></div>
          <button class="btn small green" style="flex:none">Add</button><button type="button" class="btn small ghost" data-cancel style="flex:none">Cancel</button></form>`);
        f.querySelector('input').focus();
        f.querySelector('form').onsubmit = async ev => { ev.preventDefault();
          try { await api(`/courses/${id}/sections`, { method: 'POST', body: { title: ev.target.title.value, parent_id: Number(sec.dataset.sec) } }); reload('Sub-chapter added.'); } catch (x) { err(x); } };
      }; });
      plan.querySelectorAll('[data-ren]').forEach(b => { b.onclick = () => {
        const sec = b.closest('.psec');
        const f = box(sec, `<form class="filters" style="align-items:end"><div style="flex:2"><label>Name</label><input name="title" required maxlength="160" value="${e(sec.dataset.title)}"></div>
          <div style="flex:2"><label>Note for students while it is empty (optional)</label><input name="note" maxlength="160" value="${e(sec.dataset.note)}" placeholder="Expected in January 2027"></div>
          <button class="btn small green" style="flex:none">Save</button><button type="button" class="btn small ghost" data-cancel style="flex:none">Cancel</button></form>`);
        f.querySelector('input').focus();
        f.querySelector('form').onsubmit = async ev => { ev.preventDefault();
          try { await api(`/courses/${id}/sections/${sec.dataset.sec}`, { method: 'POST', body: { title: ev.target.title.value, note: ev.target.note.value } }); reload('Saved.'); } catch (x) { err(x); } };
      }; });
      plan.querySelectorAll('[data-delsec]').forEach(b => { b.onclick = async () => {
        const sec = b.closest('.psec'), n = Number(sec.dataset.n), subs = Number(sec.dataset.subs), what = sec.closest('.plist') === plan ? 'chapter' : 'sub-chapter';
        const del = async keep => { try { const r = await api(`/courses/${id}/sections/${sec.dataset.sec}/delete`, { method: 'POST', body: { keep_items: keep } }); reload(r.message); } catch (x) { err(x); } };
        if (!n) { if (confirm(`Delete the ${what} "${sec.dataset.title}"${subs ? ` and its ${subs} empty sub-chapter${subs === 1 ? '' : 's'}` : ''}?`)) del(false); return; }
        const f = box(sec, `<div class="card" style="border:2px solid var(--red);background:#fde4e2;margin:0 12px 10px"><b>Delete the ${what} "${e(sec.dataset.title)}"?</b>
          <div class="small" style="margin:4px 0 10px">It has ${n} item${n === 1 ? '' : 's'}${subs ? ` in it and ${subs} sub-chapter${subs === 1 ? '' : 's'}` : ''}. Books, videos and tests are never deleted from the library here.</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn small" data-keep>Delete ${what}, keep its ${n} item${n === 1 ? '' : 's'} in the course</button>
          <button type="button" class="btn small red" data-drop>Delete ${what} and take its items out of this course</button><button type="button" class="btn small ghost" data-cancel>Cancel</button></div></div>`);
        f.querySelector('[data-keep]').onclick = () => del(true);
        f.querySelector('[data-drop]').onclick = () => { if (confirm(`Students of this course lose access to these ${n} item${n === 1 ? '' : 's'} (unless another course they have includes them). Continue?`)) del(false); };
      }; });
      // "+ Add content here": the upload forms and "add existing" lists below put things into this chapter
      plan.querySelectorAll('[data-addhere]').forEach(b => { b.onclick = () => {
        const sid = b.closest('.psec').dataset.sec;
        into[id] = sid;
        P.querySelectorAll('select[name=section_id]').forEach(s => { s.value = sid; s.style.boxShadow = '0 0 0 3px #C4F56B'; });
        P.querySelector('#bk').closest('.card').scrollIntoView({ behavior: 'smooth' });
        ok(`Uploads and "Add existing" below now go into ${secLabel(secs.find(s => String(s.id) === sid))}. Change it in the "Put into" box.`);
      }; });
    }
    // delete a book or video everywhere (from every course and the library)
    P.querySelectorAll('[data-delfile]').forEach(b => { b.onclick = async () => {
      const what = b.dataset.delfile === 'book' ? 'book' : 'video';
      if (!confirm(`Delete the ${what} "${b.dataset.title}" for good?\n\nIt is removed from EVERY course that has it and its file is deleted from the server. This cannot be undone.\n(To take it out of this course only, use Remove.)`)) return;
      try { await FC.api(`/api/admin/${what}s/${b.dataset.id}`, { method: 'DELETE' }); reload(`Deleted the ${what} "${b.dataset.title}".`); } catch (x) { err(x); }
    }; });

    // details
    P.querySelector('#det').onsubmit = async ev => {
      ev.preventDefault();
      const o = Object.fromEntries(new FormData(ev.target)); o.active = ev.target.active.checked;
      // taking a course off sale hides its page (links to it go elsewhere): make sure that is meant
      if (c.active && !o.active && !confirm(`"On sale" is not ticked. Saving will HIDE "${c.title}": its page and Buy button disappear from the website (students who have it keep access). Hide it?`)) return;
      try { await api('/courses/' + id, { method: 'POST', body: o }); reload('Details saved. The website shows them now.'); }
      catch (x) {
        if (!(x.data && x.data.needFreeOk)) return err(x);
        // on sale at ₹0: anyone could take it free. Only when the admin really means it.
        if (!confirm(`${x.message}\n\nPress OK only if this course should be FREE for everyone.`)) return;
        try { await api('/courses/' + id, { method: 'POST', body: { ...o, free_ok: true } }); reload('Saved as a FREE course.'); } catch (y) { err(y); }
      }
    };
    // add / remove books, videos, tests
    P.querySelectorAll('[data-add]').forEach(x => { x.onchange = async () => {
      const into = x.closest('.card').querySelector('select[name=section_id]'), sid = into ? Number(into.value) || null : null;
      try { await api(`/courses/${id}/item`, { method: 'POST', body: { item_type: x.dataset.add, item_id: Number(x.value), on: true, section_id: sid } });
        reload(sid ? `Added to ${secLabel(secs.find(s => s.id === sid))}.` : 'Added to this course.'); } catch (y) { err(y); } }; });
    P.querySelectorAll('[data-rm]').forEach(b => { b.onclick = async () => {
      if (!confirm('Remove it from this course? (It is not deleted; students of this course lose access to it.)')) return;
      try { await api(`/courses/${id}/item`, { method: 'POST', body: { item_type: b.dataset.rm, item_id: Number(b.dataset.id), on: false } }); reload('Removed from this course.'); } catch (y) { err(y); }
    }; });
    // club courses
    P.querySelectorAll('[data-inc]').forEach(x => { x.onchange = async () => {
      try { await api(`/courses/${id}/include`, { method: 'POST', body: { child_id: Number(x.dataset.inc), on: x.checked } }); ok(x.checked ? 'Included.' : 'No longer included.'); } catch (y) { err(y); x.checked = !x.checked; }
    }; });
    // "Free demo" ticked on an upload form: mark the new item as this course's free demo
    const asDemo = async (form, type, itemId) => {
      if (!form.demo_flag || !form.demo_flag.checked || !itemId) return '';
      try { await api(`/courses/${id}/demo`, { method: 'POST', body: { item_type: type, item_id: itemId, on: true } }); return ' as a FREE DEMO'; } catch (x) { err(x); return ''; }
    };
    P.querySelectorAll('[data-demo]').forEach(b => { b.onclick = async () => {
      const on = b.dataset.on !== '1';
      try { await api(`/courses/${id}/demo`, { method: 'POST', body: { item_type: b.dataset.demo, item_id: Number(b.dataset.id), on } });
        reload(on ? 'Marked as a free demo. Anyone who logs in can open it, and the course page shows it under "Try a free demo".' : 'No longer a free demo.'); } catch (x) { err(x); }
    }; });
    // search inside "Add existing"
    P.querySelectorAll('[data-find]').forEach(s => { s.oninput = () => { const q = s.value.trim().toLowerCase();
      s.parentElement.querySelectorAll('[data-row]').forEach(r => { r.style.display = !q || r.textContent.toLowerCase().includes(q) ? '' : 'none'; }); }; });
    // sample material
    P.querySelector('#smp').onsubmit = async ev => {
      ev.preventDefault();
      try { const r = await FC.api(`/api/admin/store/courses/${id}/sample`, { method: 'POST', body: Object.fromEntries(new FormData(ev.target)) });
        reload(r.pages.length ? `Sample saved: pages ${r.pages.join(', ')} are shown under "Look inside" on the course page.` : 'This course has no sample of its own now.'); }
      catch (x) { err(x); }
    };
    P.querySelector('#coverform').onsubmit = async ev => {
      ev.preventDefault(); const btn = ev.target.querySelector('button'); btn.disabled = true;
      try { await FC.api(`/api/admin/store/courses/${id}/cover`, { method: 'POST', body: new FormData(ev.target) }); reload('Selling cover uploaded.'); }
      catch (x) { err(x); btn.disabled = false; }
    };
    // upload a book
    P.querySelector('#bk').onsubmit = async ev => {
      ev.preventDefault(); const btn = ev.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Uploading…';
      const f = new FormData(ev.target); f.set('product_id', id);
      try { const r = await FC.api('/api/admin/books', { method: 'POST', body: f }); const dm = await asDemo(ev.target, 'book', r.id); reload(`Uploaded "${r.title}" (${r.pages} pages) into this course${dm}.`); }
      catch (x) { err(x); btn.disabled = false; btn.textContent = 'Upload into this course'; }
    };
    // upload a video (XHR shows progress for big files)
    P.querySelector('#vd').onsubmit = ev => {
      ev.preventDefault();
      const f = new FormData(ev.target), prog = P.querySelector('#vprog'), btn = ev.target.querySelector('button');
      if (!ev.target.video.files.length) return err('Choose a video file.');
      f.set('course_id', id); btn.disabled = true;
      const x = new XMLHttpRequest();
      x.open('POST', '/api/admin/videos');
      x.upload.onprogress = p => { if (p.lengthComputable) prog.textContent = `Uploading ${Math.round(100 * p.loaded / p.total)}%`; };
      x.onload = () => { btn.disabled = false; let r = {}; try { r = JSON.parse(x.responseText); } catch (_) {}
        if (x.status === 200) asDemo(ev.target, 'video', r.id).then(dm => reload(`Uploaded into this course${dm}. Processing has started; the status changes to "Ready" by itself when it is done.`)); else err(r.error || 'Upload failed'); };
      x.onerror = () => { btn.disabled = false; err('Upload failed. Check your internet connection.'); };
      x.send(f);
    };
    // import a test
    const tf = P.querySelector('#ts');
    P.querySelectorAll('[data-mode]').forEach(b => { b.onclick = () => {
      P.querySelectorAll('[data-mode]').forEach(x => x.classList.add('ghost')); b.classList.remove('ghost');
      P.querySelector('#m-file').style.display = b.dataset.mode === 'file' ? '' : 'none'; P.querySelector('#m-paste').style.display = b.dataset.mode === 'paste' ? '' : 'none';
      if (b.dataset.mode === 'file') tf.text.value = ''; else tf.file.value = '';
    }; });
    tf.onsubmit = async ev => {
      ev.preventDefault();
      const file = tf.file.files[0], isXlsx = file && /\.xlsx$/i.test(file.name);
      if (!file && !tf.text.value.trim()) return err('Choose an Excel/CSV file or paste the questions.');
      if (!isXlsx && !tf.title.value.trim()) return err('Give the test a name.');
      const f = new FormData(tf);
      // CSV and pasted text have no "Test" sheet: empty boxes get the TN MRB pattern
      if (!isXlsx) for (const [k, v] of [['duration', '120'], ['marks', '0.5'], ['neg', '0']]) if (!String(f.get(k) || '').trim()) f.set(k, v);
      if (!isXlsx) f.set('free', 'no');
      f.set('course_id', id);
      const btn = tf.querySelector('button.green'); btn.disabled = true;
      try { const r = await FC.api('/api/admin/tests/import', { method: 'POST', body: f }); const dm = await asDemo(tf, 'test', r.testId); reload(`✅ Added${dm}:${r.questions} questions${r.sections ? ' in ' + r.sections + ' sections' : ''}${FC.mockTypeNote(r)}. Click Preview to try it.`); }
      catch (x) { err(x); btn.disabled = false; }
    };
    // students
    P.querySelector('#gr').onsubmit = async ev => {
      ev.preventDefault();
      try { const r = await api(`/courses/${id}/grant`, { method: 'POST', body: Object.fromEntries(new FormData(ev.target)) });
        reload(`Given to ${r.user.name} (ID ${r.user.id}, ${r.user.email}).`); } catch (x) { err(x); }
    };
    P.querySelectorAll('[data-rev]').forEach(b => { b.onclick = async () => { if (confirm('Remove this student\'s access to this course?')) { try { await api(`/courses/${id}/revoke`, { method: 'POST', body: { eid: Number(b.dataset.rev) } }); reload('Access removed.'); } catch (x) { err(x); } } }; });
    // watermark preview
    const showWm = () => {
      const img = new Image(); img.alt = 'Watermarked page'; img.style.cssText = 'max-width:100%;border:1px solid #ddd;margin-top:8px';
      img.src = `/api/admin/store/books/${P.querySelector('#wmb').value}/preview?user=${P.querySelector('#wmu').value}&page=${encodeURIComponent(P.querySelector('#wmp').value)}&t=${Date.now()}`;
      img.onerror = () => err('Could not draw that page.');
      const box = P.querySelector('#wmimg'); box.innerHTML = '<div class="small muted">Drawing the page… (the first time can take a few seconds)</div>'; img.onload = () => { box.innerHTML = ''; box.append(img); };
    };
    const wg = P.querySelector('#wmgo'); if (wg) wg.onclick = showWm;
    P.querySelectorAll('[data-wm]').forEach(b => { b.onclick = () => {
      if (!P.querySelector('#wmb')) return err('First give this course to a student (section 7).');
      P.querySelector('#wmb').value = b.dataset.wm; showWm(); P.querySelector('#wmbox').scrollIntoView({ behavior: 'smooth' });
    }; });
  }
};
