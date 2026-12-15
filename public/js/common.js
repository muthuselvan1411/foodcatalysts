// Shared helpers: API calls, top bar, login guard, and copy protection.
const FC = {
  isApp: navigator.userAgent.includes('FoodCatalystsApp'),
  async api(url, opts = {}) {
    const o = { credentials: 'same-origin', headers: {}, ...opts };
    // the server accepts changes only as JSON or file uploads (CSRF guard): a DELETE / POST without data sends {}
    if (o.method && o.method !== 'GET' && o.body === undefined) o.body = {};
    if (o.body && !(o.body instanceof FormData)) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(o.body); }
    const r = await fetch(url, o);
    let data = {};
    try { data = await r.json(); } catch (e) { /* non-JSON */ }
    if (r.status === 401 && data.loggedOut && !location.pathname.startsWith('/login')) {
      location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search) + (data.reason ? '&why=' + encodeURIComponent(data.reason) : '');
      throw new Error(data.error || 'Please log in.');
    }
    if (!r.ok) { const e = new Error(data.error || ('Error ' + r.status)); e.status = r.status; e.data = data; throw e; }
    return data;
  },
  qs(k) { return new URLSearchParams(location.search).get(k); },
  esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  rupees(p) { return '₹' + (p / 100).toLocaleString('en-IN'); },
  date(ts) { return new Date(ts).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); },
  show(el, text, kind = 'err') { el.className = 'msg ' + kind; el.textContent = text; },

  async me() { if (!this._me) this._me = await this.api('/api/account/me'); return this._me; },

  // The header is rendered by the server. This only returns the account info (kept for older pages).
  async topbar() { return this.me(); },

  // ---- cart (kept in this browser until checkout) ----
  cart() { try { return JSON.parse(localStorage.getItem('fc_cart') || '[]').filter(x => typeof x === 'string'); } catch (_) { return []; } },
  setCart(items) { try { localStorage.setItem('fc_cart', JSON.stringify([...new Set(items)].slice(0, 40))); } catch (_) {} FC.cartCount(); },
  addToCart(slugs) { FC.setCart(FC.cart().concat(slugs)); },
  cartCount() { const n = document.getElementById('cartn'); if (n) { const c = FC.cart().length; n.textContent = c || ''; n.dataset.n = c; } },
  toast(html, ms = 3200) {
    let t = document.getElementById('fc-toast');
    if (!t) { t = document.createElement('div'); t.id = 'fc-toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.innerHTML = html; t.classList.add('on'); clearTimeout(FC._tt); FC._tt = setTimeout(() => t.classList.remove('on'), ms);
  },

  async requireLogin() {
    const me = await this.me();
    if (!me.user) { location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search) + (me.loggedOutReason ? '&why=' + encodeURIComponent(me.loggedOutReason) : ''); throw new Error('login'); }
    return me;
  },

  signal(kind, detail) { fetch('/api/account/signal', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, detail }) }).catch(() => {}); },

  // Copy protection for pages that show paid content.
  // onHide/onShow let the page blank its content when the window loses focus.
  protect({ blurHide = true, onViolation } = {}) {
    document.body.classList.add('protected');
    let shield = document.getElementById('shield');
    if (!shield) { shield = document.createElement('div'); shield.id = 'shield'; document.body.appendChild(shield); }
    const hide = (why) => { shield.innerHTML = `<div>🔒 Content hidden</div><div class="small" style="margin-top:8px;opacity:.8">${why}<br>Click here to continue.</div>`; shield.classList.add('on'); };
    shield.onclick = () => shield.classList.remove('on');
    const block = e => { e.preventDefault(); e.stopPropagation(); return false; };
    ['contextmenu', 'copy', 'cut', 'dragstart', 'selectstart'].forEach(ev => document.addEventListener(ev, e => { if (ev === 'copy' || ev === 'cut') FC.signal('copy_attempt'); return block(e); }, true));
    document.addEventListener('keydown', e => {
      const k = (e.key || '').toLowerCase(), c = e.ctrlKey || e.metaKey;
      if (k === 'printscreen' || (e.metaKey && e.shiftKey && ['3', '4', '5', 's'].includes(k)) || (e.key === 'PrintScreen')) {
        hide('Screenshots are not allowed. Your name is printed on every page.'); FC.signal('screenshot_key'); onViolation && onViolation('screenshot_key');
        try { navigator.clipboard.writeText(''); } catch (_) {}
        return block(e);
      }
      if (c && ['p', 's', 'c', 'u', 'a', 'x'].includes(k)) { if (k === 'p') FC.signal('print_attempt'); if (k === 's') FC.signal('save_attempt'); return block(e); }
      if (k === 'f12' || (c && e.shiftKey && ['i', 'j', 'c', 'k'].includes(k))) { FC.signal('devtools', 'shortcut'); return block(e); }
    }, true);
    document.addEventListener('keyup', e => { if (e.key === 'PrintScreen') { try { navigator.clipboard.writeText(''); } catch (_) {} } }, true);
    window.addEventListener('beforeprint', () => { FC.signal('print_attempt'); hide('Printing is disabled.'); });
    if (blurHide) {
      window.addEventListener('blur', () => { hide('The window lost focus (another app, a screenshot tool or a screen recorder).'); });
      document.addEventListener('visibilitychange', () => { if (document.hidden) hide('You switched away from this page.'); });
    }
    // devtools heuristic (docked panel changes the inner size a lot)
    setInterval(() => {
      const gap = Math.max(window.outerWidth - window.innerWidth, window.outerHeight - window.innerHeight);
      if (gap > 200 && !FC._dt) { FC._dt = 1; FC.signal('devtools', 'size'); hide('Please close developer tools to continue.'); }
    }, 2000);
  },

  // A light on-screen watermark layer (the real watermark is inside the page image)
  overlayWatermark(text) {
    const c = document.createElement('canvas'); c.width = 420; c.height = 220;
    const x = c.getContext('2d'); x.translate(210, 110); x.rotate(-0.45); x.font = 'bold 16px sans-serif'; x.fillStyle = '#000'; x.textAlign = 'center';
    x.fillText(text, 0, 0);
    const d = document.createElement('div'); d.className = 'overlay-wm'; d.style.backgroundImage = `url(${c.toDataURL()})`;
    document.body.appendChild(d);
  },
};

// ---- site-wide UI: menu, dropdowns, cart count, countdowns, scroll reveal, count-up numbers ----
(function siteUI() {
  const head = document.getElementById('sitehead');
  const burger = document.getElementById('burger');
  if (burger && head) {
    const setMenu = open => { head.classList.toggle('open', open); burger.textContent = open ? '✕' : '☰'; burger.setAttribute('aria-expanded', String(open)); burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); };
    burger.onclick = () => setMenu(!head.classList.contains('open'));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
    head.querySelectorAll('#mainnav a').forEach(a => a.addEventListener('click', () => setMenu(false)));
  }
  document.querySelectorAll('.dd > button').forEach(b => { b.onclick = e => { e.stopPropagation(); b.parentElement.classList.toggle('open'); }; });
  document.addEventListener('click', () => document.querySelectorAll('.dd.open').forEach(d => d.classList.remove('open')));
  FC.cartCount();
  window.addEventListener('storage', () => FC.cartCount());
  document.querySelectorAll('[data-print]').forEach(b => { b.onclick = () => window.print(); });
  document.querySelectorAll('[data-logout]').forEach(a => { a.onclick = async e => {
    e.preventDefault();
    try { await FC.api('/api/account/logout', { method: 'POST', body: {} }); } catch (_) {}
    location.href = '/login?bye=1';
  }; });
  // on phones the account button opens the dashboard; the menu items are in ☰
  const acct = document.querySelector('.acctdd > button');
  if (acct && window.matchMedia('(max-width:980px)').matches) acct.onclick = e => { e.stopPropagation(); location.href = '/dashboard'; };

  // real countdowns to a fixed deadline (never reset on a new visit)
  const cds = document.querySelectorAll('[data-ends]');
  if (cds.length) {
    const pad = n => String(n).padStart(2, '0');
    const tick = () => cds.forEach(el => {
      const left = Math.max(0, Number(el.dataset.ends) - Date.now());
      const d = Math.floor(left / 864e5), h = Math.floor(left / 36e5) % 24, m = Math.floor(left / 6e4) % 60, s = Math.floor(left / 1e3) % 60;
      if (el.classList.contains('countdown')) { const sp = el.querySelectorAll('span'); [d, h, m, s].forEach((v, i) => { if (sp[i]) sp[i].firstChild.nodeValue = pad(v); }); }
      else el.textContent = left ? `${pad(d)}d ${pad(h)}h ${pad(m)}m ${pad(s)}s` : 'ended';
    });
    tick(); setInterval(tick, 1000);
  }

  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const els = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window) || reduce) els.forEach(e => e.classList.add('in'));
  else {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -40px 0px' });
    els.forEach((e, i) => { e.style.transitionDelay = (i % 4) * 70 + 'ms'; io.observe(e); });
  }
  // count-up numbers ("4,500+" → animates the digits, keeps the suffix)
  document.querySelectorAll('[data-count]').forEach(el => {
    const raw = el.dataset.count, m = raw.match(/^([^\d]*)([\d,]+)(.*)$/);
    if (!m || reduce || !('IntersectionObserver' in window)) return;
    const target = Number(m[2].replace(/,/g, '')), comma = m[2].includes(',');
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return; io.disconnect();
      const t0 = performance.now(), dur = 1200;
      const step = t => { const k = Math.min(1, (t - t0) / dur), v = Math.round(target * (1 - Math.pow(1 - k, 3)));
        el.textContent = m[1] + (comma ? v.toLocaleString('en-IN') : v) + m[3]; if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }));
    io.observe(el);
  });
})();

// Keep interface symbols consistent: render pictographs as simple line icons.
(() => {
  const glyph = /[\u{1F000}-\u{1FAFF}\u2600-\u26FF](?:\uFE0F|\u200D[\u{1F000}-\u{1FAFF}])*/gu;
  const paths = {
    book: '<path d="M4 5.5C6 4.5 8.5 4.5 12 6v13c-3.5-1.5-6-1.5-8-.5zM20 5.5c-2-1-4.5-1-8 .5v13c3.5-1.5 6-1.5 8-.5z"/>',
    play: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>',
    note: '<path d="M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6"/>',
    lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    star: '<path d="m12 2 3 6 6.5.9-4.7 4.7 1.1 6.4L12 17l-5.9 3 1.1-6.4-4.7-4.7L9 8z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    person: '<circle cx="12" cy="8" r="3"/><path d="M5 20c0-4 3-6 7-6s7 2 7 6"/>',
    gift: '<rect x="4" y="9" width="16" height="12" rx="2"/><path d="M3 9h18M12 9v12M12 9C6 8 6 3 9 3c2 0 3 3 3 6zm0 0c6-1 6-6 3-6-2 0-3 3-3 6z"/>',
    brain: '<path d="M9 5a3 3 0 0 0-5 3v1a3 3 0 0 0 0 5v1a3 3 0 0 0 5 3M15 5a3 3 0 0 1 5 3v1a3 3 0 0 1 0 5v1a3 3 0 0 1-5 3M12 4v16M8 11h4m0 3h4"/>',
    link: '<path d="M10 7H7a4 4 0 0 0 0 8h3m4-8h3a4 4 0 0 1 0 8h-3M8 11h8"/>',
    pin: '<path d="m9 3 6 0 1 5 3 3-6 2-1 8-1-8-6-2 3-3z"/>',
    eye: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/>',
    default: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'
  };
  function iconFor(c) {
    const n = c.codePointAt(0);
    if ([0x1f4d6,0x1f4da,0x1f4d8,0x1f4d9,0x1f4d5].includes(n)) return 'book';
    if ([0x1f3ac,0x1f4f9,0x1f3a5,0x1f4fa,0x25b6].includes(n)) return 'play';
    if ([0x1f4dd,0x1f4c4,0x1f4cb,0x1f5d2].includes(n)) return 'note';
    if ([0x1f512,0x1f513].includes(n)) return 'lock';
    if ([0x2b50,0x1f31f].includes(n)) return 'star';
    if ([0x23f3,0x23f0].includes(n)) return 'clock';
    if ([0x1f464,0x1f465].includes(n)) return 'person';
    if ([0x1f381].includes(n)) return 'gift';
    if ([0x1f9e0].includes(n)) return 'brain';
    if ([0x1f517].includes(n)) return 'link';
    if ([0x1f4cc].includes(n)) return 'pin';
    if ([0x1f441].includes(n)) return 'eye';
    return 'default';
  }
  function render(root) {
    if (root.nodeType === Node.TEXT_NODE) {
      if (!glyph.test(root.nodeValue)) return; glyph.lastIndex = 0;
      const frag = document.createDocumentFragment(); let at = 0, m;
      while ((m = glyph.exec(root.nodeValue))) {
        frag.append(document.createTextNode(root.nodeValue.slice(at, m.index)));
        const span = document.createElement('span'); span.className = 'ui-icon'; span.setAttribute('aria-hidden', 'true');
        span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[iconFor(m[0])]}</svg>`;
        frag.append(span); at = glyph.lastIndex;
      }
      frag.append(document.createTextNode(root.nodeValue.slice(at))); root.replaceWith(frag); return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE || ['SCRIPT','STYLE','TEXTAREA','SVG'].includes(root.tagName)) return;
    [...root.childNodes].forEach(render);
  }
  const start = () => {
    render(document.body);
    new MutationObserver(changes => changes.forEach(c => c.addedNodes.forEach(render))).observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
