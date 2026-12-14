// CBT exam screen (TCS iON / NTA style). The server keeps the clock, the answers and the key.
(async () => {
  await FC.requireLogin();
  const aid = Number(FC.qs('a'));
  const $ = id => document.getElementById(id);
  let st;
  try { st = await FC.api(`/api/exam/attempts/${aid}/state`); }
  catch (e) { document.body.innerHTML = `<div class="wrap"><div class="msg err">${FC.esc(e.message)}</div><a class="btn" href="/tests">Back to tests</a></div>`; return; }
  if (st.attempt.submitted) { location.href = '/result?a=' + aid; return; }

  const pal = st.palette;                      // [{id, section_id, status}]
  const sections = st.sections;
  let cur = Math.max(0, pal.findIndex(p => p.status === 'nv' || p.status === 'na'));
  let selected = null, shownAt = Date.now(), finished = false;
  const offset = st.attempt.serverNow - Date.now();
  let endsAt = st.attempt.endsAt;

  $('ttl').textContent = st.test.title;
  $('cname').textContent = st.candidate.name;
  $('cid').textContent = 'Candidate ID: ' + st.candidate.id;
  $('av').textContent = (st.candidate.name || '?').trim().charAt(0).toUpperCase();
  $('qmarks').textContent = `Marks: +${st.test.marks_per_q}  |  Negative: −${st.test.neg_mark}`;
  FC.overlayWatermark(`${st.candidate.name} · ID ${st.candidate.id}`);

  // section tabs
  const secBar = $('secs');
  for (const s of sections) {
    const b = document.createElement('button'); b.className = 'sec-tab'; b.textContent = s.name; b.dataset.sid = s.id;
    b.onclick = () => go(pal.findIndex(p => p.section_id === s.id));
    secBar.insertBefore(b, $('timer'));
  }

  function secOf(i) { return pal[i] && pal[i].section_id; }
  function renderPalette() {
    const sid = secOf(cur);
    const idxs = pal.map((p, i) => i).filter(i => !sections.length || pal[i].section_id === sid);
    const sec = sections.find(s => s.id === sid);
    $('secname').textContent = sec ? sec.name : 'Questions';
    $('pal').innerHTML = idxs.map(i => `<button class="pq ${pal[i].status} ${i === cur ? 'cur' : ''}" data-i="${i}">${i + 1}</button>`).join('');
    $('pal').querySelectorAll('.pq').forEach(b => b.onclick = () => go(Number(b.dataset.i)));
    document.querySelectorAll('.sec-tab').forEach(b => b.classList.toggle('on', Number(b.dataset.sid) === sid));
    const counts = { ans: 0, na: 0, nv: 0, mr: 0, amr: 0 };
    pal.forEach(p => counts[p.status]++);
    document.querySelectorAll('.legend .pq').forEach(b => { const k = [...b.classList].find(c => counts[c] !== undefined); if (k) b.textContent = counts[k]; });
  }

  async function show(i) {
    cur = i; selected = null; shownAt = Date.now();
    $('qno').textContent = `Question ${i + 1} of ${pal.length}`;
    $('qtext').textContent = 'Loading…'; $('opts').innerHTML = '';
    renderPalette();
    try {
      const q = await FC.api(`/api/exam/attempts/${aid}/q/${pal[i].id}`);
      if (cur !== i) return;
      if (pal[i].status === 'nv') pal[i].status = 'na';
      selected = q.choice;
      $('qtext').textContent = q.text;
      $('opts').innerHTML = q.options.map(o => `<label class="opt ${q.choice === o.key ? 'sel' : ''}"><input type="radio" name="opt" value="${o.key}" ${q.choice === o.key ? 'checked' : ''}><span><b>(${o.key})</b> ${FC.esc(o.text)}</span></label>`).join('');
      $('opts').querySelectorAll('input').forEach(inp => inp.onchange = () => {
        selected = inp.value;
        $('opts').querySelectorAll('.opt').forEach(l => l.classList.toggle('sel', l.querySelector('input').checked));
      });
      renderPalette();
    } catch (e) {
      if (/submitted/i.test(e.message)) return toResult();
      $('qtext').textContent = 'Could not load the question (' + e.message + '). Check your internet and tap the question number again.';
    }
  }

  async function send(action, choice) {
    const body = { action, choice, time_ms: Date.now() - shownAt };
    shownAt = Date.now();
    for (let tryNo = 0; tryNo < 3; tryNo++) {
      try { return await FC.api(`/api/exam/attempts/${aid}/q/${pal[cur].id}`, { method: 'POST', body }); }
      catch (e) {
        if (/submitted|time is over/i.test(e.message)) { toResult(); throw e; }
        await new Promise(r => setTimeout(r, 1500));
      }
    }
    alert('Your answer could not be saved because the internet is down. Please reconnect and press the button again.');
    throw new Error('offline');
  }

  async function go(i) {
    if (i < 0 || i >= pal.length || i === cur) return;
    send('time').catch(() => {});
    show(i);
  }
  const nextIndex = () => (cur + 1 < pal.length ? cur + 1 : cur);

  $('saveNext').onclick = async () => {
    const r = await send('save', selected); pal[cur].status = r.status;
    cur + 1 < pal.length ? show(cur + 1) : renderPalette();
  };
  $('markNext').onclick = async () => {
    const r = await send('mark', selected); pal[cur].status = r.status;
    cur + 1 < pal.length ? show(nextIndex()) : renderPalette();
  };
  $('clear').onclick = async () => {
    const r = await send('clear', null); pal[cur].status = r.status; selected = null;
    $('opts').querySelectorAll('input').forEach(i => { i.checked = false; });
    $('opts').querySelectorAll('.opt').forEach(l => l.classList.remove('sel'));
    renderPalette();
  };
  $('back').onclick = () => go(cur - 1);

  // submit
  $('submit').onclick = () => {
    const c = { ans: 0, na: 0, nv: 0, mr: 0, amr: 0 }; pal.forEach(p => c[p.status]++);
    $('sumTable').innerHTML = `<tr><th>Total</th><th>Answered</th><th>Not answered</th><th>Marked for review</th><th>Answered &amp; marked</th><th>Not visited</th></tr>
      <tr><td>${pal.length}</td><td>${c.ans}</td><td>${c.na}</td><td>${c.mr}</td><td>${c.amr}</td><td>${c.nv}</td></tr>`;
    $('mSubmit').classList.add('on');
  };
  $('cancelSubmit').onclick = () => $('mSubmit').classList.remove('on');
  $('confirmSubmit').onclick = async () => {
    $('confirmSubmit').disabled = true;
    try { await send('time'); } catch (_) {}
    await FC.api(`/api/exam/attempts/${aid}/submit`, { method: 'POST', body: {} });
    toResult();
  };
  function toResult() {
    if (finished) return; finished = true;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    location.href = '/result?a=' + aid;
  }

  // timer (server time)
  function tick() {
    const left = Math.max(0, endsAt - (Date.now() + offset));
    const s = Math.floor(left / 1000);
    $('timer').textContent = `Time Left: ${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    $('timer').classList.toggle('low', s <= 300);
    if (left <= 0 && !finished) {
      FC.api(`/api/exam/attempts/${aid}/submit`, { method: 'POST', body: {} }).catch(() => {}).finally(toResult);
    }
  }
  setInterval(tick, 500); tick();
  setInterval(async () => { try { const s = await FC.api(`/api/exam/attempts/${aid}/state`); if (s.attempt.submitted) toResult(); endsAt = s.attempt.endsAt; } catch (_) {} }, 60000);

  // integrity: full screen, tab switches, screenshots
  FC.protect({ blurHide: false, onViolation: k => violation(k) });
  let lastV = 0;
  async function violation(kind) {
    if (finished || Date.now() - lastV < 2000) return;
    lastV = Date.now();
    try {
      const r = await FC.api(`/api/exam/attempts/${aid}/violation`, { method: 'POST', body: { kind } });
      if (r.submitted) { alert('Your test has been submitted automatically because you left the exam screen too many times.'); toResult(); return; }
      $('fsText').textContent = `Warning ${r.violations} of ${r.limit}: you left the exam screen (${kind.replace('_', ' ')}). At ${r.limit}, your test will be submitted automatically.`;
      $('mFs').classList.add('on');
    } catch (_) {}
  }
  // In the Android app the screen is already locked (immersive, screenshots blocked), so full-screen checks are skipped
  if (!FC.isApp) document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && !finished) violation('exit_fullscreen'); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) violation('tab_switch'); });
  window.addEventListener('blur', () => setTimeout(() => { if (!document.hasFocus()) violation('window_switch'); }, 300));
  $('goFs').onclick = async () => { try { await document.documentElement.requestFullscreen(); } catch (_) {} $('mFs').classList.remove('on'); };
  window.addEventListener('beforeunload', e => { if (!finished) { e.preventDefault(); e.returnValue = ''; } });

  if (!FC.isApp && !document.fullscreenElement) { $('fsText').textContent = 'This test runs in full-screen mode. Click the button to begin.'; $('mFs').classList.add('on'); }
  show(cur);
})();
