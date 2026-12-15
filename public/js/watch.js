// Protected online player. HLS.js keeps a bounded temporary media buffer; no offline media is stored.
(async () => {
  await FC.requireLogin();
  const msg = document.getElementById('msg'), id = Number(FC.qs('v'));
  let info;
  try { info = await FC.api('/api/video/' + id); } catch (e) { FC.show(msg, e.message); return; }
  document.getElementById('vtitle').textContent = info.title;
  document.title = info.title + ' | Food Catalysts';
  FC.protect();
  const $ = x => document.getElementById(x);
  const player = $('player'), vid = $('vid'), wm = $('mwm'), state = $('playerstate'), seek = $('seek');
  const icon = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5a1 1 0 0 1 1.5-.86l10 6.5a1 1 0 0 1 0 1.72l-10 6.5A1 1 0 0 1 8 18.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>',
    volume: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9zM17 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/></svg>',
    muted: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9zM17 9l5 6m0-6-5 6"/></svg>',
    expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/></svg>',
    collapse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h5V3m13 5h-5V3M3 16h5v5m13-5h-5v5"/></svg>'
  };
  const fmt = t => Number.isFinite(t) && t >= 0 ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '0:00';
  let hls, destroyed = false, loadStopped = false, retry = 0, retryTimer, hideTimer, pauseTimer, resumeAt = 0, lastSave = 0, played = 0, lastMedia = 0, scrubbing = false;
  const status = (s, show = true) => { state.textContent = s; state.classList.toggle('on', show); };
  wm.textContent = `${info.viewer.name} · ID ${info.viewer.id} · ${info.viewer.phone}`;
  const moveWm = () => { wm.style.top = (6 + Math.random() * 72) + '%'; wm.style.left = (3 + Math.random() * 50) + '%'; };
  moveWm(); const wmTimer = setInterval(moveWm, 7000);
  vid.addEventListener('contextmenu', e => e.preventDefault());

  const setControls = () => { player.classList.remove('controls-hidden'); clearTimeout(hideTimer); if (!vid.paused) hideTimer = setTimeout(() => { if (!player.matches(':focus-within')) player.classList.add('controls-hidden'); }, 3500); };
  player.addEventListener('pointermove', setControls); player.addEventListener('pointerdown', setControls);
  const update = () => {
    if (!scrubbing) {
      $('currenttime').textContent = fmt(vid.currentTime);
      seek.value = vid.duration ? Math.round(1000 * vid.currentTime / vid.duration) : 0;
    }
    $('duration').textContent = fmt(vid.duration);
    let end = 0;
    for (let i = 0; i < vid.buffered.length; i++) if (vid.buffered.start(i) <= vid.currentTime + 0.5) end = vid.buffered.end(i);
    $('playerbuffered').style.width = vid.duration ? Math.min(100, end / vid.duration * 100) + '%' : '0%';
    player.classList.toggle('playing', !vid.paused);
    $('playpause').innerHTML = vid.paused ? icon.play : icon.pause; $('playpause').setAttribute('aria-label', vid.paused ? 'Play' : 'Pause'); $('playpause').title = vid.paused ? 'Play' : 'Pause';
    const muted = vid.muted || vid.volume === 0; $('mute').innerHTML = muted ? icon.muted : icon.volume; $('mute').setAttribute('aria-label', muted ? 'Unmute' : 'Mute'); $('mute').title = muted ? 'Unmute' : 'Mute';
  };
  const play = () => { vid.play().catch(() => { status('Tap Play to start the lecture.'); }); };
  const toggle = () => vid.paused ? play() : vid.pause();
  $('playpause').onclick = toggle; $('bigplay').onclick = play;
  $('back10').onclick = () => { vid.currentTime = Math.max(0, vid.currentTime - 10); setControls(); };
  $('forward10').onclick = () => { vid.currentTime = Math.min(vid.duration || Infinity, vid.currentTime + 10); setControls(); };
  $('mute').onclick = () => { vid.muted = !vid.muted; update(); };
  $('volume').oninput = e => { vid.volume = Number(e.target.value) / 100; vid.muted = false; update(); };
  $('speed').onchange = e => { vid.playbackRate = Number(e.target.value); };
  const seekToSlider = () => {
    if (!Number.isFinite(vid.duration) || vid.duration <= 0) return;
    const target = Math.min(vid.duration, Math.max(0, Number(seek.value) * vid.duration / 1000));
    $('currenttime').textContent = fmt(target);
    if (Math.abs(vid.currentTime - target) > 0.25) vid.currentTime = target;
    lastMedia = target;
    setControls();
  };
  seek.addEventListener('pointerdown', () => { scrubbing = true; setControls(); });
  seek.addEventListener('input', () => { scrubbing = true; seekToSlider(); });
  seek.addEventListener('change', () => { seekToSlider(); scrubbing = false; update(); saveProgress(); });
  for (const event of ['pointercancel', 'blur']) seek.addEventListener(event, () => { scrubbing = false; update(); });

  const realFs = !!(player.requestFullscreen || player.webkitRequestFullscreen);
  const isFs = () => !!(document.fullscreenElement || document.webkitFullscreenElement) || player.classList.contains('fill');
  const fsLabel = () => { const label = isFs() ? 'Exit full screen' : 'Full screen'; $('fsbtn').innerHTML = isFs() ? icon.collapse : icon.expand; $('fsbtn').setAttribute('aria-label', label); $('fsbtn').title = label; };
  const fill = on => { player.classList.toggle('fill', on); document.body.style.overflow = on ? 'hidden' : ''; fsLabel(); };
  const toggleFs = () => {
    if (isFs()) { if (player.classList.contains('fill')) fill(false); else (document.exitFullscreen || document.webkitExitFullscreen).call(document); }
    else if (realFs) { try { const p = (player.requestFullscreen || player.webkitRequestFullscreen).call(player); if (p?.catch) p.catch(() => fill(true)); } catch (_) { fill(true); } }
    else fill(true);
    setControls(); fsLabel();
  };
  $('fsbtn').onclick = toggleFs;
  document.addEventListener('fullscreenchange', fsLabel); document.addEventListener('webkitfullscreenchange', fsLabel);
  document.addEventListener('keydown', e => {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable) return;
    if ([' ', 'k', 'K', 'ArrowLeft', 'ArrowRight', 'f', 'F', 'm', 'M', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.preventDefault();
    if (e.key === ' ' || e.key.toLowerCase() === 'k') toggle();
    if (e.key === 'ArrowLeft') vid.currentTime = Math.max(0, vid.currentTime - 10);
    if (e.key === 'ArrowRight') vid.currentTime = Math.min(vid.duration || Infinity, vid.currentTime + 10);
    if (e.key.toLowerCase() === 'f') toggleFs();
    if (e.key.toLowerCase() === 'm') { vid.muted = !vid.muted; update(); }
    if (e.key === 'ArrowUp') { vid.volume = Math.min(1, vid.volume + 0.1); $('volume').value = Math.round(vid.volume * 100); }
    if (e.key === 'ArrowDown') { vid.volume = Math.max(0, vid.volume - 0.1); $('volume').value = Math.round(vid.volume * 100); }
    if (e.key === 'Escape' && player.classList.contains('fill')) fill(false);
    setControls();
  });
  let tapAt = 0;
  vid.addEventListener('pointerup', e => {
    if (e.pointerType !== 'touch') return;
    const t = Date.now();
    if (t - tapAt < 350) { const rect = vid.getBoundingClientRect(); vid.currentTime = Math.max(0, Math.min(vid.duration || Infinity, vid.currentTime + (e.clientX < rect.left + rect.width / 2 ? -10 : 10))); tapAt = 0; }
    else tapAt = t;
    setControls();
  });
  vid.addEventListener('dblclick', e => { if (e.pointerType !== 'touch') toggleFs(); });

  const saveProgress = (final = false) => {
    if (!Number.isFinite(vid.currentTime) || !Number.isFinite(vid.duration) || !vid.duration) return;
    const payload = JSON.stringify({ position: Math.round(vid.currentTime), duration: Math.round(vid.duration), played: Math.round(played), ended: final && vid.ended });
    played = 0; lastSave = Date.now();
    fetch(`/api/video/${id}/progress`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: final }).catch(() => {});
  };
  try { const progress = await FC.api(`/api/video/${id}/progress`); resumeAt = progress.position || 0; } catch (_) {}
  vid.addEventListener('loadedmetadata', () => { if (resumeAt > 10 && resumeAt < vid.duration - 10) vid.currentTime = resumeAt; update(); });
  vid.addEventListener('timeupdate', () => {
    const delta = vid.currentTime - lastMedia;
    if (!vid.paused && delta > 0 && delta < 3) played += delta;
    lastMedia = vid.currentTime; update();
    if (Date.now() - lastSave > 15000 && played >= 5) saveProgress();
  });
  vid.addEventListener('seeking', () => { lastMedia = vid.currentTime; update(); });
  vid.addEventListener('seeked', () => { lastMedia = vid.currentTime; saveProgress(); });
  vid.addEventListener('play', () => { clearTimeout(pauseTimer); if (hls && loadStopped) { hls.startLoad(-1); loadStopped = false; } status('', false); setControls(); update(); });
  vid.addEventListener('pause', () => { saveProgress(); update(); clearTimeout(pauseTimer); pauseTimer = setTimeout(() => { if (hls && vid.paused) { hls.stopLoad(); loadStopped = true; } }, 15000); });
  vid.addEventListener('waiting', () => status(navigator.onLine ? 'Buffering…' : 'Connection lost. Waiting for internet…'));
  vid.addEventListener('playing', () => { retry = 0; status('', false); update(); });
  vid.addEventListener('ended', () => { saveProgress(true); setControls(); update(); });
  window.addEventListener('online', () => { if (hls && !vid.ended && !vid.paused) { status('Reconnecting…'); hls.startLoad(-1); loadStopped = false; } });
  window.addEventListener('offline', () => status('Internet is required to stream this class.'));
  window.addEventListener('blur', () => { if (!vid.paused) vid.pause(); });
  const cleanup = () => { if (destroyed) return; destroyed = true; saveProgress(true); clearInterval(wmTimer); clearTimeout(retryTimer); clearTimeout(pauseTimer); clearTimeout(hideTimer); if (hls) { hls.stopLoad(); hls.destroy(); } };
  window.addEventListener('pagehide', cleanup);

  const cid = Number(FC.qs('c'));
  if (cid) {
    const back = $('backlink'), nb = $('nextbar');
    FC.coursePath({ cid, type: 'video', id, nowLabel: 'Now playing', markDone: false, back, side: $('side'), next: nb, wrap: $('wwrap') })
      .then(p => {
        const nav = $('lessonnav');
        if (p.previous || p.next) nav.hidden = false;
        if (p.previous) $('prevlesson').href = p.previous.url; else $('prevlesson').hidden = true;
        if (p.next) $('nextlesson').href = p.next.url; else $('nextlesson').hidden = true;
        if (p.next) vid.addEventListener('ended', () => { if (isFs()) toggleFs(); p.card?.classList.add('pulse'); nb.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
      }).catch(() => {});
  }

  if (info.source === 'vdocipher') {
    const o = await FC.api(`/api/video/${id}/otp`, { method: 'POST', body: {} }).catch(e => { FC.show(msg, e.message); });
    if (!o) return;
    vid.remove(); $('playercontrols').remove(); $('bigplay').remove();
    const f = document.createElement('iframe'); f.src = `https://player.vdocipher.com/v2/?otp=${encodeURIComponent(o.otp)}&playbackInfo=${encodeURIComponent(o.playbackInfo)}`;
    f.allow = 'encrypted-media'; f.allowFullscreen = true; player.prepend(f); return;
  }

  const src = `/api/video/${id}/index.m3u8`;
  if (window.Hls && Hls.isSupported()) {
    hls = new Hls({ maxBufferLength: 40, maxMaxBufferLength: 60, maxBufferSize: 30 * 1000 * 1000,
      backBufferLength: 30, startLevel: -1, capLevelToPlayerSize: true, lowLatencyMode: false,
      xhrSetup: xhr => { xhr.withCredentials = false; } });
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      const q = $('quality'); q.innerHTML = '<option value="-1">Auto</option>';
      hls.levels.forEach((level, i) => { const opt = document.createElement('option'); opt.value = String(i); opt.textContent = level.height ? `${level.height}p` : `Quality ${i + 1}`; q.append(opt); });
      const preferred = localStorage.getItem('fc-video-quality');
      if (preferred && preferred !== '-1') { const index = hls.levels.findIndex(x => String(x.height) === preferred); if (index >= 0) { q.value = String(index); hls.nextLevel = index; } }
      status('', false);
    });
    $('quality').onchange = e => { const n = Number(e.target.value); hls.nextLevel = n; localStorage.setItem('fc-video-quality', n < 0 ? '-1' : String(hls.levels[n]?.height || '')); };
    hls.on(Hls.Events.LEVEL_SWITCHED, (_, data) => { if (hls.autoLevelEnabled) $('quality').options[0].textContent = `Auto (${hls.levels[data.level]?.height || '?'}p)`; });
    hls.on(Hls.Events.ERROR, (_, data) => {
      if (!data.fatal || destroyed) return;
      if (++retry > 3) { status('Playback stopped. Check your connection and refresh this page.'); return; }
      status(navigator.onLine ? 'Reconnecting to video…' : 'Internet connection lost.');
      clearTimeout(retryTimer);
      retryTimer = setTimeout(async () => {
        if (destroyed) return;
        try { await FC.api(`/api/video/${id}`); } catch (_) { status('Access to this class is no longer available. Please sign in or check your course.'); vid.pause(); return; }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError(); else hls.startLoad(-1);
        loadStopped = false;
      }, 800 * 2 ** (retry - 1));
    });
    hls.attachMedia(vid); hls.loadSource(src);
  } else if (vid.canPlayType('application/vnd.apple.mpegurl')) {
    vid.src = src; $('quality').innerHTML = '<option>Auto</option>'; $('quality').disabled = true;
  } else status('This browser cannot play HLS video. Please use Chrome, Edge, or Safari.');
  update(); fsLabel();
})().catch(e => { const m = document.getElementById('msg'); if (m) FC.show(m, e.message); });
