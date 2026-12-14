// Secure reader: pages arrive one at a time as watermarked images and are painted on a canvas.
// No PDF, no <img> element to save, nothing cached by the browser.
(async () => {
  // Close goes to a fixed page (no history tricks, so it also works in a new tab and in the app):
  // 1. the "back" address in the link (e.g. /my-course?c=5 or /admin#course-5), 2. the page of this site we came from, 3. My Library.
  const sameSite = u => typeof u === 'string' && u.startsWith('/') && !u.startsWith('//') && !u.startsWith('/viewer') && !u.startsWith('/login');
  let back = FC.qs('back');
  if (!sameSite(back)) {
    back = '/library';
    try { const r = new URL(document.referrer); if (r.origin === location.origin && sameSite(r.pathname)) back = r.pathname + r.search; } catch (_) {}
  }
  const closeBtn = document.getElementById('close');
  closeBtn.href = back;
  document.addEventListener('keydown', e => { if (e.key === 'Escape') location.href = back; });
  await FC.requireLogin();
  await FC.topbar('/library');
  const msg = document.getElementById('msg');
  const id = Number(FC.qs('b'));
  let info;
  try { info = await FC.api('/api/book/' + id); }
  catch (e) { FC.show(msg, e.message); return; }
  FC.protect();
  FC.overlayWatermark(`${info.user.name} · ID ${info.user.id}`);
  const canvas = document.getElementById('page'), ctx = canvas.getContext('2d');
  const pno = document.getElementById('pno');
  document.getElementById('pcount').textContent = info.book.pages;
  document.getElementById('btitle').textContent = info.book.title;
  document.title = info.book.title;
  let page = Math.min(Math.max(1, Number(FC.qs('p')) || info.lastPage || 1), info.book.pages);
  let zoom = Number(localStorage.getItem('fc_zoom') || 1);
  let busy = false, shownHd = false;
  // the sharper page image when the page is shown wider than the normal image (big / high-density screen, zoom)
  const needHd = () => Math.min(window.innerWidth - 20, 900) * zoom * (window.devicePixelRatio || 1) > 1250;

  function applyZoom() {
    canvas.style.width = Math.round(Math.min(window.innerWidth - 20, 900) * zoom) + 'px';
    try { localStorage.setItem('fc_zoom', zoom); } catch (_) {}
    if (needHd() && !shownHd && !busy && canvas.width) load(page, true);   // zoomed in: fetch the sharper image once
  }

  async function load(n, keepScroll) {
    if (busy) return;
    busy = true;
    msg.className = 'msg';
    const hd = needHd();
    try {
      const r = await fetch(`/api/book/${id}/page/${n}${hd ? '?hd=1' : ''}`, { credentials: 'same-origin', cache: 'no-store', headers: { 'X-FC-Viewer': '1' } });
      if (!r.ok) {
        let e = 'This page could not be loaded.', d = {};
        try { d = await r.json(); e = d.error || e; } catch (_) {}
        if (r.status === 401) location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search) + (d.reason ? '&why=' + encodeURIComponent(d.reason) : '');
        throw new Error(e);
      }
      const bmp = await createImageBitmap(await r.blob());
      canvas.width = bmp.width; canvas.height = bmp.height;
      ctx.drawImage(bmp, 0, 0);
      bmp.close && bmp.close();
      page = n; pno.value = n; shownHd = hd;
      history.replaceState(null, '', `/viewer?b=${id}&p=${n}&back=${encodeURIComponent(back)}`);   // keep "back" so Close still works after a reload
      busy = false;
      applyZoom();
      if (!keepScroll) window.scrollTo(0, 0);
    } catch (e) { FC.show(msg, e.message); }
    busy = false;
  }

  document.getElementById('prev').onclick = () => page > 1 && load(page - 1);
  document.getElementById('next').onclick = () => page < info.book.pages && load(page + 1);
  document.getElementById('zoomin').onclick = () => { zoom = Math.min(2.2, zoom + 0.15); applyZoom(); };
  document.getElementById('zoomout').onclick = () => { zoom = Math.max(0.5, zoom - 0.15); applyZoom(); };
  pno.onchange = () => { const n = Number(pno.value); if (n >= 1 && n <= info.book.pages) load(n); else pno.value = page; };
  document.addEventListener('keydown', e => {
    if (e.target === pno) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') document.getElementById('next').click();
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') document.getElementById('prev').click();
  });
  window.addEventListener('resize', applyZoom);
  load(page);
})();
