// My mock tests: only the mocks this student can take (bought or free), shown two ways:
//   By chapter (the pathway): Chapter 1 → topic / section-wise mocks → chapter-wise mock, Chapter 2 …,
//                             then Full portion mocks, then PYQ mocks
//   By mock type:             Topic / section-wise (by chapter) · Chapter-wise · Full portion · PYQ · Other
(async () => {
  await FC.requireLogin();
  await FC.topbar('/tests');
  const d = await FC.api('/api/exam/tests');
  const all = d.tests.filter(t => t.access);
  const $ = id => document.getElementById(id), e = FC.esc;
  const chName = n => { const c = d.chapters.find(x => x.n === n); return c ? `${c.unit}: ${c.title}` : `Chapter ${n}`; };
  const TYPES = { topic: ['📌', 'Topic / section-wise mocks'], chapter: ['📚', 'Chapter-wise mocks'], full: ['🏁', 'Full portion mocks'], pyq: ['📗', 'PYQ mocks'], other: ['📝', 'Other tests and free quizzes'] };
  const typeOf = t => (['topic', 'chapter', 'full', 'pyq'].includes(t.series) ? t.series : 'other');
  const done = t => t.last && t.last.done;
  let view = localStorage.getItem('fc-tests-view') || 'chapter';

  const row = t => {
    const action = t.last && !t.last.done ? `<a class="btn small green" href="/exam?a=${t.last.id}">Resume</a>`
      : `${t.last ? `<a class="btn small ghost" href="/result?a=${t.last.id}">Result</a> ` : ''}<a class="btn small" href="/instructions?t=${t.id}">${t.last ? 'Reattempt' : 'Start'}</a>`;
    const st = done(t) ? '<span class="pill free">✔ Taken</span>' : t.last ? '<span class="pill">In progress</span>' : t.free ? '<span class="pill free">FREE</span>' : '';
    return `<div class="test-row"><div class="meta"><b>${e(t.title)}</b><div class="small muted">${t.questions} questions · ${t.max_marks || t.questions} marks · ${t.duration_min} min</div></div>${st}${action}</div>`;
  };
  // a sub-group (a chapter inside a mock type, or a mock type inside a chapter) is its own dropdown;
  // it opens by itself when it holds the next mock to take (or while searching)
  let subOpened = false;
  const sub = (title, list) => {
    if (!list.length) return '';
    const n = list.filter(done).length, open = $('q').value.trim() || (!subOpened && list.some(t => !done(t)));
    if (open) subOpened = true;
    return `<details class="subchap"${open ? ' open' : ''}><summary class="subchap-h"><b>${e(title)}</b><span class="small muted">${n} of ${list.length} taken</span></summary>${list.map(row).join('')}</details>`;
  };
  // one dropdown: icon/number, title, "x of y taken", opened when it holds the next mock to take
  const group = (no, title, list, body, open) => {
    const n = list.filter(done).length;
    return `<details class="chap"${open ? ' open' : ''}><summary><span class="chap-no">${no}</span><b>${e(title)}</b>
      <span class="small muted">${n} of ${list.length} taken</span></summary><div class="chap-body">${body}</div></details>`;
  };

  function render() {
    const q = $('q').value.trim().toLowerCase(), s = $('status').value;
    const list = all.filter(t => (!q || t.title.toLowerCase().includes(q)) && (!s || (s === 'done' ? done(t) : !done(t))));
    document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('ghost', b.dataset.view !== view));
    $('count').innerHTML = `<span>${list.length} mock${list.length === 1 ? '' : 's'}</span>${list.length ? '<span><button type="button" class="btn small ghost" data-all="1">Open all</button> <button type="button" class="btn small ghost" data-all="0">Close all</button></span>' : ''}`;
    if (!list.length) {
      $('list').innerHTML = all.length ? '<div class="card muted">No mocks match your search.</div>'
        : '<div class="card"><b>No mock tests yet.</b><p class="muted" style="margin:6px 0 12px">Mocks you buy appear here, chapter by chapter.</p><a class="btn small" href="/mock-tests">See the mock test series</a> <a class="btn small ghost" href="/papers">Free previous papers</a></div>';
      return;
    }
    const units = [...new Set(list.filter(t => ['topic', 'chapter'].includes(typeOf(t)) && t.unit_no).map(t => t.unit_no))].sort((a, b) => a - b);
    const inUnit = (n, ty) => list.filter(t => t.unit_no === n && typeOf(t) === ty);
    const ofType = ty => list.filter(t => typeOf(t) === ty && !(['topic', 'chapter'].includes(ty) && t.unit_no));
    const out = [];
    let opened = false;
    subOpened = false;
    const openNext = l => { if (opened || !l.some(t => !done(t))) return false; opened = true; return true; };
    if (view === 'chapter') {
      for (const n of units) {
        const tp = inUnit(n, 'topic'), ch = inUnit(n, 'chapter'), l = [...tp, ...ch];
        out.push(group(n, chName(n), l, sub('📌 Topic / section-wise mocks', tp) + sub('📚 Chapter-wise mock', ch), q || openNext(l)));
      }
      // topic / chapter mocks not yet given a chapter
      for (const ty of ['topic', 'chapter', 'full', 'pyq', 'other']) {
        const l = ofType(ty);
        if (l.length) out.push(group(TYPES[ty][0], TYPES[ty][1], l, l.map(row).join(''), q || openNext(l)));
      }
    } else {
      for (const ty of ['topic', 'chapter', 'full', 'pyq', 'other']) {
        const l = list.filter(t => typeOf(t) === ty);
        if (!l.length) continue;
        const body = ['topic', 'chapter'].includes(ty)
          ? units.map(n => sub(chName(n), inUnit(n, ty))).join('') + sub('No chapter', ofType(ty))
          : l.map(row).join('');
        out.push(group(TYPES[ty][0], TYPES[ty][1], l, body, q || openNext(l)));
      }
    }
    $('list').innerHTML = out.join('');
    document.querySelectorAll('[data-all]').forEach(b => { b.onclick = () => $('list').querySelectorAll('details.chap, details.subchap').forEach(x => { x.open = b.dataset.all === '1'; }); });
  }
  document.querySelectorAll('[data-view]').forEach(b => { b.onclick = () => { view = b.dataset.view; localStorage.setItem('fc-tests-view', view); render(); }; });
  ['q', 'status'].forEach(id => $(id).addEventListener('input', render));
  render();
})().catch(err => FC.show(document.getElementById('list'), err.message));
