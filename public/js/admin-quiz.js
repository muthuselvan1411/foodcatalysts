// Admin → Free quiz challenge: one card per day of the 30-day Telegram quiz.
// After that day's live quiz ends, the card opens "Add materials": the day's MCQs (Excel / CSV / pasted text),
// the explanation video (upload / existing / YouTube) and a PDF. Students see them only after the live quiz.
window.FCAdminQuiz = function ({ tabs, P, ok, err }) {
  const e = FC.esc;
  const early = new Set();   // days opened before their live quiz ended ("Add early")
  let timer = null, poll = null;
  const when = ms => new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const vpill = s => s === 'ready' ? '<span class="pill free">Ready</span>' : s === 'processing' ? '<span class="pill">Processing…</span>' : '<span class="pill locked">Failed</span>';
  const api = (u, o) => FC.api('/api/admin' + u, o);
  const onTab = () => P.dataset.tab === 'quiz';

  tabs.quiz = async (msgText) => {
    clearTimeout(timer); clearTimeout(poll);
    const [{ days, quizTime, liveMinutes }, { videos }, { tests }] = await Promise.all([api('/quiz-days'), api('/videos'), api('/tests')]);
    P.dataset.tab = 'quiz';
    if (msgText) ok(msgText);
    const missing = d => [!d.test_id && 'MCQs', !d.video_id && !d.youtube_url && 'video', !d.pdf_file && 'PDF'].filter(Boolean);
    const waiting = days.filter(d => d.state === 'ended' && missing(d).length === 3);
    const usedV = new Set(days.map(d => d.video_id).filter(Boolean)), usedT = new Set(days.map(d => d.test_id).filter(Boolean));
    const nextDay = days.length ? Math.max(...days.map(d => d.day)) + 1 : 1;

    const statePill = d => d.state === 'ended' ? '<span class="pill free">✅ Live quiz over</span>'
      : d.state === 'live' ? `<span class="pill" style="background:#E8433A;color:#fff">🔴 Live now · ends ${e(when(d.live_end))}</span>`
      : `<span class="pill">Upcoming · live ${e(when(d.live_start))}</span>`;

    const mcqBox = d => `<div class="card qbox"><b>📝 Day's MCQs (free test)</b>
      ${d.test_id ? `<div style="margin:8px 0">${e(d.test_title || 'Test #' + d.test_id)} <span class="small muted">· ${d.test_questions} questions</span></div>
          <a class="btn small ghost" target="_blank" href="/instructions?t=${d.test_id}">Preview</a> <button class="btn small red" data-clear="test" data-day="${d.day}">Remove</button>`
        : `<form class="qmcq" data-day="${d.day}" style="margin-top:8px">
          <label class="small">Excel (.xlsx) or CSV file</label><input type="file" name="file" accept=".xlsx,.csv">
          <label class="small">…or paste the questions</label><textarea name="text" rows="5" style="font-family:monospace" placeholder="1. Question&#10;A. …&#10;B. …&#10;C. …&#10;D. …&#10;Answer: B&#10;Explanation: …"></textarea>
          <div class="filters" style="margin:6px 0 0"><div><label class="small">Minutes</label><input name="duration" inputmode="numeric" value="15"></div><div><label class="small">Marks each</label><input name="marks" value="1"></div><div><label class="small">Negative</label><input name="neg" value="0"></div></div>
          <button class="btn small green" style="margin-top:8px">Add MCQs</button>
          <div class="small muted" style="margin-top:4px">Templates: <a href="/api/admin/question-template.xlsx">Excel</a> · <a href="/api/admin/question-template.csv">CSV</a>. Saved as a free test named "Day ${d.day} Quiz: ${e(d.topic)}".</div></form>
          ${tests.filter(t => !usedT.has(t.id)).length ? `<label class="small" style="margin-top:8px">…or choose an existing test</label><select data-pick="test_id" data-day="${d.day}"><option value="">—</option>${tests.filter(t => !usedT.has(t.id)).map(t => `<option value="${t.id}">${e(t.title)}</option>`).join('')}</select>` : ''}`}</div>`;

    const videoBox = d => `<div class="card qbox"><b>🎬 Explanation video</b>
      ${d.video_id ? `<div style="margin:8px 0">${e(d.video_title || 'Video #' + d.video_id)} <span data-qv="${d.video_id}">${vpill(d.video_status)}</span></div>
          ${d.video_status === 'ready' ? `<a class="btn small ghost" target="_blank" href="/watch?v=${d.video_id}">Play</a> ` : ''}<button class="btn small red" data-clear="video" data-day="${d.day}">Remove</button>`
        : `<form class="qvid" data-day="${d.day}" style="margin-top:8px"><label class="small">Video file (MP4)</label><input type="file" name="video" accept="video/*">
          <button class="btn small green" style="margin-top:8px">Upload video</button> <span class="small muted qprog"></span></form>
          ${videos.filter(v => v.status === 'ready' && !usedV.has(v.id)).length ? `<label class="small" style="margin-top:8px">…or choose an uploaded video</label><select data-pick="video_id" data-day="${d.day}"><option value="">—</option>${videos.filter(v => v.status === 'ready' && !usedV.has(v.id)).map(v => `<option value="${v.id}">${e(v.title)}</option>`).join('')}</select>` : ''}`}
      <form class="qyt" data-day="${d.day}" style="margin-top:10px"><label class="small">YouTube link (optional, shown with the video)</label>
        <div style="display:flex;gap:6px"><input name="youtube_url" value="${e(d.youtube_url || '')}" placeholder="https://youtu.be/…"><button class="btn small" style="flex:none">Save</button></div>
        ${d.youtube_url ? `<button type="button" class="btn small ghost" style="margin-top:6px" data-clear="youtube" data-day="${d.day}">Remove YouTube link</button>` : ''}</form></div>`;

    const pdfBox = d => `<div class="card qbox"><b>📄 PDF</b>
      ${d.pdf_file ? `<div style="margin:8px 0">${e(d.pdf_name || 'PDF')}</div><a class="btn small ghost" target="_blank" href="/files/${e(d.pdf_file)}">Open</a> <button class="btn small red" data-clear="pdf" data-day="${d.day}">Remove</button>` : ''}
      <form class="qpdf" data-day="${d.day}" style="margin-top:8px"><label class="small">${d.pdf_file ? 'Replace with another PDF' : 'PDF file (questions with answers, notes…)'}</label><input type="file" name="pdf" accept="application/pdf" required>
        <button class="btn small green" style="margin-top:8px">Upload PDF</button></form>
      <div class="small muted" style="margin-top:6px">Students can download it from the quiz page.</div></div>`;

    const card = d => {
      const open = d.state === 'ended' || early.has(d.day), miss = missing(d);
      return `<div class="card qday" id="qday-${d.day}" style="margin-bottom:12px;${d.state === 'ended' && miss.length === 3 ? 'border-left:5px solid #F2A33A' : ''}">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b style="font-family:var(--head);color:var(--purple);font-size:17px">Day ${d.day}</b>
          <span class="small muted">${e(d.quiz_date)}</span><b style="flex:1;min-width:200px">${e(d.topic)}</b>${statePill(d)}</div>
        <div class="small" style="margin-top:6px">${['MCQs', 'video', 'PDF'].map(k => miss.includes(k) ? `<span class="muted">○ ${k}</span>` : `<span style="color:#1E9E6A">● ${k}</span>`).join(' · ')}</div>
        ${open ? `${d.state !== 'ended' ? `<div class="small" style="margin-top:8px;color:#9a5b00">Added early: students see these only after the live quiz ends (${e(when(d.live_end))}).</div>` : ''}
          <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-top:10px">${mcqBox(d)}${videoBox(d)}${pdfBox(d)}</div>`
        : `<div class="small muted" style="margin-top:8px">The "Add materials" box opens when the live quiz ends (${e(when(d.live_end))}).
            <button class="btn small ghost" data-early="${d.day}" style="margin-left:6px">Add early</button></div>`}
        <details style="margin-top:10px"><summary class="small">Change date or topic</summary>
          <form class="qedit" data-day="${d.day}" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-top:6px">
            <div><label class="small">Date</label><input type="date" name="quiz_date" value="${e(d.quiz_date)}"></div><div style="flex:1;min-width:220px"><label class="small">Topic</label><input name="topic" value="${e(d.topic)}"></div>
            <button class="btn small" style="flex:none">Save</button><button type="button" class="btn small red" style="flex:none" data-delday="${d.day}">Delete day</button></form></details></div>`;
    };

    P.innerHTML = `<p class="small muted">This drives the free <a href="/free-quiz" target="_blank">Telegram Quiz Materials &amp; Videos</a> page. The live quiz runs on Telegram at <b>${e(quizTime)}</b>;
        ${liveMinutes} minutes later the day's card opens <b>Add materials</b>: the MCQs as a free test, the explanation video and a PDF. Students see them on the quiz page only after the live quiz.</p>
      ${waiting.length ? `<div class="card" style="background:#FFF4E0;margin-bottom:12px">⏳ <b>${waiting.length} day${waiting.length === 1 ? '' : 's'} finished with nothing added yet:</b> ${waiting.map(d => `<a href="#qday-${d.day}">Day ${d.day}</a>`).join(', ')}</div>` : ''}
      ${days.map(card).join('') || '<p class="muted">No days yet. Add the first day below.</p>'}
      <h2>Add a day</h2><form class="card qedit" data-day="" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
        <div style="width:80px"><label class="small">Day</label><input name="day" value="${nextDay}" inputmode="numeric"></div>
        <div><label class="small">Date</label><input type="date" name="quiz_date" required></div><div style="flex:1;min-width:220px"><label class="small">Topic</label><input name="topic" required placeholder="FSS Act 2006: definitions"></div>
        <button class="btn" style="flex:none">Add day</button></form>`;

    const reload = m => tabs.quiz(m).catch(err);
    const dayOf = el => days.find(x => x.day === Number(el.dataset.day));
    P.querySelectorAll('[data-early]').forEach(b => { b.onclick = () => { early.add(Number(b.dataset.early)); reload(); }; });
    P.querySelectorAll('.qedit').forEach(f => { f.onsubmit = async ev => {
      ev.preventDefault();
      const body = Object.fromEntries(new FormData(f)); if (f.dataset.day) body.day = f.dataset.day;
      try { await api('/quiz-days', { method: 'POST', body }); reload(f.dataset.day ? `Day ${f.dataset.day} saved.` : 'Day added.'); } catch (x) { err(x); }
    }; });
    P.querySelectorAll('[data-delday]').forEach(b => { b.onclick = async () => {
      if (!confirm(`Delete Day ${b.dataset.delday} from the roadmap? (Its test and video stay in the Tests and Video tabs.)`)) return;
      try { await api('/quiz-days/' + b.dataset.delday, { method: 'DELETE' }); reload('Day deleted.'); } catch (x) { err(x); }
    }; });
    P.querySelectorAll('[data-clear]').forEach(b => { b.onclick = async () => {
      const what = { test: 'the MCQs test', video: 'the video', youtube: 'the YouTube link', pdf: 'the PDF' }[b.dataset.clear];
      if (!confirm(`Remove ${what} from Day ${b.dataset.day}?${b.dataset.clear === 'pdf' ? ' The PDF file is deleted.' : ' (It stays in the admin lists; only the link to this day is removed.)'}`)) return;
      try { await api(`/quiz-days/${b.dataset.day}/clear`, { method: 'POST', body: { what: b.dataset.clear } }); reload('Removed.'); } catch (x) { err(x); }
    }; });
    P.querySelectorAll('[data-pick]').forEach(s => { s.onchange = async () => {
      if (!s.value) return;
      try { await api(`/quiz-days/${s.dataset.day}/link`, { method: 'POST', body: { [s.dataset.pick]: Number(s.value) } }); reload(`Linked to Day ${s.dataset.day}. It is now free for everyone.`); } catch (x) { err(x); }
    }; });
    P.querySelectorAll('.qyt').forEach(f => { f.onsubmit = async ev => {
      ev.preventDefault();
      try { await api(`/quiz-days/${f.dataset.day}/link`, { method: 'POST', body: { youtube_url: f.youtube_url.value } }); reload('YouTube link saved.'); } catch (x) { err(x); }
    }; });
    P.querySelectorAll('.qmcq').forEach(f => { f.onsubmit = async ev => {
      ev.preventDefault();
      const d = dayOf(f), file = f.file.files[0];
      if (!file && !f.text.value.trim()) return err('Choose an Excel/CSV file or paste the questions.');
      const fd = new FormData(f);
      fd.set('title', `Day ${d.day} Quiz: ${d.topic}`); fd.set('kind', 'quiz'); fd.set('free', 'yes'); fd.set('published', 'yes'); fd.set('quizDay', d.day);
      const btn = f.querySelector('button'); btn.disabled = true; btn.textContent = 'Checking…';
      try { const r = await FC.api('/api/admin/tests/import', { method: 'POST', body: fd }); reload(`✅ Day ${d.day}: ${r.questions} MCQs added as a free test.`); }
      catch (x) { err(x); btn.disabled = false; btn.textContent = 'Add MCQs'; }
    }; });
    P.querySelectorAll('.qpdf').forEach(f => { f.onsubmit = async ev => {
      ev.preventDefault();
      const btn = f.querySelector('button'); btn.disabled = true; btn.textContent = 'Uploading…';
      try { const r = await FC.api(`/api/admin/quiz-days/${f.dataset.day}/pdf`, { method: 'POST', body: new FormData(f) }); reload(`📄 "${r.name}" added to Day ${f.dataset.day}.`); }
      catch (x) { err(x); btn.disabled = false; btn.textContent = 'Upload PDF'; }
    }; });
    P.querySelectorAll('.qvid').forEach(f => { f.onsubmit = ev => {
      ev.preventDefault();
      const d = dayOf(f), file = f.video.files[0];
      if (!file) return err('Choose a video file.');
      const fd = new FormData(); fd.set('title', `Day ${d.day} explanation: ${d.topic}`); fd.set('free', '1'); fd.set('quiz_day', d.day); fd.set('video', file);
      const btn = f.querySelector('button'), prog = f.querySelector('.qprog'); btn.disabled = true;
      const x = new XMLHttpRequest(); x.open('POST', '/api/admin/videos');
      x.upload.onprogress = p => { if (p.lengthComputable) prog.textContent = `Uploading ${Math.round(100 * p.loaded / p.total)}%`; };
      x.onload = () => { btn.disabled = false; let r = {}; try { r = JSON.parse(x.responseText); } catch (_) {}
        if (x.status === 200) reload(`Video uploaded to Day ${d.day}. Processing has started; it shows "Ready" by itself when done.`); else err(r.error || 'Upload failed'); };
      x.onerror = () => { btn.disabled = false; err('Upload failed. Check your internet connection.'); };
      x.send(fd);
    }; });

    // open the box by itself when a live quiz ends (if the page is left open), and update "Processing…" videos
    const soon = days.map(d => d.state === 'live' ? d.live_end : d.state === 'upcoming' ? d.live_start : 0).filter(t => t && t - Date.now() < 6 * 3600000);
    if (soon.length) timer = setTimeout(() => { if (onTab()) reload(); }, Math.max(1000, Math.min(...soon) - Date.now() + 1500));
    const watchVideos = () => {
      if (![...P.querySelectorAll('[data-qv]')].some(x => x.textContent.startsWith('Processing'))) return;
      poll = setTimeout(async () => {
        if (!onTab()) return;
        try { const { videos: vs } = await api('/videos'); for (const v of vs) { const el = P.querySelector(`[data-qv="${v.id}"]`); if (el) el.innerHTML = vpill(v.status); } } catch (_) {}
        watchVideos();
      }, 5000);
    };
    watchVideos();
  };
};
