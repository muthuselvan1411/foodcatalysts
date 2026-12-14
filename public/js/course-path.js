// The course path, shown on the class (video), test instructions and test result pages when they were opened
// from a course: "← Back to <course>", the course steps at the side (ticks, "you are here", click any step),
// and a "Next step" card. Used by watch.js, instructions.js and result.js.
FC.coursePath = async ({ cid, type, id, nowLabel, markDone, back, side, next, wrap }) => {
  const e = FC.esc, ICON = { book: '📘', video: '🎬', test: '📝' }, ACT = { book: 'Read', video: 'Watch', test: 'Start' };
  const d = await FC.api('/api/me/course/' + cid);
  const here = d.items.findIndex(x => x.type === type && x.id === id);
  if (here >= 0 && markDone) d.items[here].done = true;
  const done = d.items.filter(x => x.done).length;
  const nxt = d.items.slice(here + 1).find(x => x.ready) || d.items.find((x, i) => i !== here && x.ready && !x.done);
  const prev = d.items.slice(0, here).reverse().find(x => x.ready) || null;
  if (back) { back.href = '/my-course?c=' + cid; back.textContent = '← Back to ' + d.course.title; back.hidden = false; }
  if (side) {
    side.innerHTML = `<div class="card" style="padding:14px 14px 8px"><b style="font-family:var(--head);color:var(--purple)">${e(d.course.title)}</b>
      <div class="small muted" style="margin:4px 0 6px">${done} of ${d.items.length} done${here >= 0 ? ` · you are on step ${here + 1}` : ''}</div>
      <div class="prog"><i style="width:${d.items.length ? Math.round(100 * done / d.items.length) : 0}%"></i></div>
      <ol class="steps">${d.items.map((x, i) => `${x.chapter && x.chapter !== (d.items[i - 1] || {}).chapter ? `<li class="chap-h">${e(x.chapter)}</li>` : ''}<li class="${i === here ? 'now' : ''}">${x.ready && i !== here ? `<a href="${e(x.url)}">` : '<span>'}
        <span class="n">${x.done ? '✅' : i + 1}</span><span class="t">${ICON[x.type]} ${e(x.title)}${i === here ? `<em>${e(nowLabel)}</em>` : ''}</span>${x.ready && i !== here ? '</a>' : '</span>'}</li>`).join('')}</ol></div>`;
    side.hidden = false;
    if (wrap) wrap.classList.add('with-side');
  }
  let card = null;
  if (next) {
    next.innerHTML = nxt
      ? `<div class="card next-card"><div style="flex:1;min-width:0"><div class="small muted">Next step</div><b>${ICON[nxt.type]} ${e(nxt.title)}</b></div><a class="btn" href="${e(nxt.url)}">${ACT[nxt.type]} ▶</a></div>`
      : `<div class="card next-card"><div style="flex:1">🎉 This is the last step of the course.</div><a class="btn ghost" href="/my-course?c=${cid}">Back to course</a></div>`;
    card = next.querySelector('.next-card');
  }
  return { course: d.course, previous: prev, next: nxt, card };
};
