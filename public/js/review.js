// Solutions are shown one question at a time inside the site only (no PDF, no copy).
(async () => {
  await FC.requireLogin();
  await FC.topbar('/tests');
  const aid = Number(FC.qs('a'));
  let n = Number(FC.qs('n')) || 1, total = 1;
  const $ = id => document.getElementById(id);
  $('toResult').href = '/result?a=' + aid;
  FC.protect();
  let wm = false;
  // safe mini-renderer: 'a | b | c' lines become a table; everything is escaped first
  function render(txt) {
    const out = []; let rows = [];
    const flush = () => { if (rows.length) { out.push('<table style="margin:8px 0">' + rows.map((r, i) => '<tr>' + r.map(c => i === 0 ? `<th>${c}</th>` : `<td>${c}</td>`).join('') + '</tr>').join('') + '</table>'); rows = []; } };
    for (const ln of FC.esc(txt).split('\n')) {
      if (ln.includes(' | ')) { rows.push(ln.split(' | ')); continue; }
      flush(); out.push(ln === '' ? '<div style="height:8px"></div>' : `<div>${ln}</div>`);
    }
    flush();
    return out.join('');
  }
  async function load() {
    try {
      const q = await FC.api(`/api/exam/attempts/${aid}/review/${n}`);
      total = q.total;
      if (!wm) { FC.overlayWatermark(`${q.viewer.name} · ID ${q.viewer.id}`); wm = true; }
      const verdict = q.answer === 'X' ? 'Question deleted (marks given to all)' : !q.yourChoice ? 'Not attempted' : q.answer.includes(q.yourChoice) ? '✔ Correct' : '✘ Wrong';
      $('qh').textContent = `Question ${q.n} of ${q.total} · ${verdict} · ${q.time_s}s`;
      $('qtext').textContent = q.text;
      $('opts').innerHTML = q.options.map(o => {
        const right = q.answer.includes(o.key), yours = q.yourChoice === o.key;
        return `<div class="rv-opt ${right ? 'right' : ''} ${yours ? 'yours' : ''} ${yours && !right ? 'wrongpick' : ''}"><b>(${o.key})</b> ${FC.esc(o.text)} ${right ? ' — <b>Correct answer</b>' : ''}${yours ? ' — <i>Your answer</i>' : ''}</div>`;
      }).join('');
      $('expl').innerHTML = q.explanation ? render(q.explanation) : 'Explanation will be added soon.';
      history.replaceState(null, '', `/review?a=${aid}&n=${n}`);
      $('prev').disabled = n <= 1; $('next').disabled = n >= total;
      window.scrollTo(0, 0);
    } catch (e) { FC.show($('msg'), e.message); }
  }
  $('prev').onclick = () => { if (n > 1) { n--; load(); } };
  $('next').onclick = () => { if (n < total) { n++; load(); } };
  load();
})();
