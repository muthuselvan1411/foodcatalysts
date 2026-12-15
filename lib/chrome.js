// Header, footer, sticky mobile bar and help buttons: the same on every page (server-rendered).
const cfg = require('./config');
const { getSetting } = require('./db');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rupees = p => '₹' + Math.round(p / 100).toLocaleString('en-IN');

function earlyBird() {
  const v = getSetting('early_bird_ends');
  if (!v) return null;
  // the strip links to the batch page: no strip while the batch is hidden (not on sale)
  const b = require('./db').db.prepare("SELECT active FROM products WHERE slug='catalyst-batch-1'").get();
  if (!b || !b.active) return null;
  const t = new Date(/[+Z]/.test(v.slice(10)) ? v : v + ':00+05:30').getTime();
  return Number.isFinite(t) && t > Date.now() ? t : null;
}

function demoFlags() {
  const pay = !cfg.LIVE_SITE && !cfg.RAZORPAY_KEY_ID && getSetting('demo_payments') === '1';
  const otp = false;
  return { pay, otp, any: pay || otp };
}

// the courses page name is a setting (Admin → Settings → Student area), e.g. "My Courses" or "My Batches"
const studentMenu = () => [['/dashboard', 'Dashboard'], ['/my-courses', esc(getSetting('courses_menu_label') || 'My Courses')], ['/classes', 'My Classes'], ['/library', 'My Books'], ['/tests', 'My Mock Tests'], ['/performance', 'Performance'], ['/orders', 'Orders & Invoices'], ['/profile', 'Profile']];

function header(user, active = '') {
  const STUDENT = studentMenu();
  const eb = earlyBird();
  const demo = demoFlags();
  const on = p => (active === p || (p !== '/' && active.startsWith(p)) ? ' on' : '');
  const strip = eb
    ? `<div class="topstrip noprint" id="topstrip">EARLY BIRD · ${esc(getSetting('early_bird_text'))} <span class="cd" data-ends="${eb}">…</span> <a href="/catalyst-batch-1">Join Catalyst Batch 1 →</a></div>`
    : `<div class="topstrip noprint"><b>FREE</b> ${esc(getSetting('promo_title'))} · daily at ${esc(cfg.QUIZ_TIME)} on Telegram <a href="/free-quiz">Join free →</a></div>`;
  const demoStrip = demo.any ? `<div class="demostrip noprint">Demo mode: ${[demo.pay && 'payments', demo.otp && 'OTP login'].filter(Boolean).join(' and ')} are simulated. Prices are sample prices.</div>` : '';
  const first = user ? esc(String(user.name).split(' ')[0].slice(0, 12)) : '';
  const acct = user
    ? `<div class="dd acctdd"><button type="button" class="login" aria-haspopup="true" title="My account">👤 ${first} ▾</button><div class="menu" style="left:auto;right:0">
        <div style="padding:8px 11px 6px"><b style="font-family:var(--head);color:var(--purple)">${esc(user.name)}</b><div class="small muted">${esc(user.email || '')}</div></div>
        ${STUDENT.map(([p, t]) => `<a href="${p}">${t}</a>`).join('')}
        ${user.role === 'admin' ? '<a href="/admin"><b>⚙ Admin panel</b></a>' : ''}
        <a href="#" data-logout style="color:#b3261e">↩ Log out</a></div></div>`
    : '<a class="signup" href="/signup">Sign up</a><a class="login" href="/login">Login</a>';
  const sub = user && STUDENT.some(([p]) => active === p)
    ? `<div class="subnav noprint"><div class="in">${STUDENT.map(([p, t]) => `<a href="${p}" class="${active === p ? 'on' : ''}">${t}</a>`).join('')}</div></div>` : '';
  return `${strip}${demoStrip}<header class="sitehead noprint" id="sitehead"><div class="in">
  <a class="brand" href="/"><img src="/fc_logo.png" alt="Food Catalysts logo" width="42" height="42"><span>FOOD CATALYSTS<small>Simplifying Safety, Igniting Knowledge</small></span></a>
  <nav id="mainnav" aria-label="Main">
    <a href="/catalyst-batch-1" class="${on('/catalyst-batch-1').trim()}">Catalyst Batch 1</a>
    <a href="/materials" class="${on('/materials').trim()}">Materials</a>
    <a href="/mock-tests" class="${on('/mock-tests').trim()}">Mock Tests</a>
    <a href="/video-classes" class="${on('/video-classes').trim()}">Video Classes</a>
    <div class="dd${on('/free')}"><button type="button" aria-haspopup="true">Free ▾</button><div class="menu">
      <a href="/free"><span>🎁</span><span><b>All free resources</b>Demo class, free mock, sample pages</span></a>
      <a href="/free-quiz"><span>🧠</span><span><b>Telegram Quiz Materials &amp; Videos</b>Daily MCQs + explanation videos</span></a>
      <a href="/demo-classes"><span>🎬</span><span><b>Demo Classes</b>Watch before you join</span></a>
      <a href="/youtube-classes"><span>▶</span><span><b>YouTube Classes</b>Free series on our channel</span></a>
      <a href="${esc(cfg.TELEGRAM_URL)}" target="_blank" rel="noopener"><span><img class="telegram-icon" src="/icons/telegram.svg?v=2" alt="" width="20" height="20" loading="lazy"></span><span><b>Daily Quiz on Telegram</b>Every day at ${esc(cfg.QUIZ_TIME)}</span></a>
      <a href="/papers"><span>📝</span><span><b>Previous papers &amp; free tests</b>Real CBT exam screen</span></a>
      <a href="/syllabus"><span>📋</span><span><b>Syllabus</b>TN MRB FSO 2026 syllabus</span></a>
    </div></div>
    <a href="/about" class="${on('/about').trim()}">About</a>
    ${user ? `<div class="mobonly">${STUDENT.map(([p, t]) => `<a href="${p}">${t}</a>`).join('')}${user.role === 'admin' ? '<a href="/admin">⚙ Admin panel</a>' : ''}<a href="#" data-logout>↩ Log out</a></div>`
      : '<div class="mobonly"><a href="/login">Login</a><a href="/signup">Sign up free</a></div>'}
    <a class="nav-install" href="/install">Install App</a>
  </nav>
  <a class="install-head" href="/install">Install App</a>
  <div class="headact">${acct}<a class="cartbtn" href="/cart" title="Cart" aria-label="Cart"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h2l2.2 10.2a2 2 0 0 0 2 1.6h8.5a2 2 0 0 0 1.9-1.5L21 8H6"/><circle cx="10" cy="20" r="1"/><circle cx="18" cy="20" r="1"/></svg><span class="n" id="cartn"></span></a><button type="button" class="burger" id="burger" aria-label="Open menu" aria-controls="mainnav" aria-expanded="false"><svg class="menu-open-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><svg class="menu-close-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div>
</div></header>${sub}`;
}

function footer() {
  const wa = getSetting('whatsapp').replace(/\D/g, '');
  return `<footer class="sitefoot noprint"><div class="in">
  <div><div class="brandf"><img src="/fc_logo.png" alt="" width="54" height="54">Food Catalysts</div>
    <p style="margin:12px 0;font-size:14px">Simplifying Safety, Igniting Knowledge. Exam preparation for TN MRB Food Safety Officer, FSSAI CFSO, FSSAI Technical Officer and state FSO exams, with guest lectures by Food Safety Officers.</p>
    <a href="${esc(cfg.TELEGRAM_URL)}" target="_blank" rel="noopener"><img class="telegram-icon" src="/icons/telegram.svg?v=2" alt="" width="20" height="20" loading="lazy"> Telegram: t.me/FSSAIFSO</a><a href="${esc(cfg.YOUTUBE_URL)}" target="_blank" rel="noopener">▶ YouTube: @Foodcatalysts</a>${wa ? `<a href="https://wa.me/${wa}" target="_blank" rel="noopener">💬 WhatsApp</a>` : ''}</div>
  <div><h4>Courses</h4><a href="/catalyst-batch-1">Catalyst Batch 1</a><a href="/materials">Study Materials &amp; PYQ Books</a><a href="/mock-tests">Mock Test Series</a><a href="/video-classes">Video Classes</a><a href="/compare">Compare plans</a><a href="/legal/pricing">Pricing</a></div>
  <div><h4>Free</h4><a href="/free">Free resources</a><a href="/free-quiz">Telegram quiz materials &amp; videos</a><a href="/demo-classes">Demo classes</a><a href="/youtube-classes">YouTube classes</a><a href="/papers">Previous papers</a><a href="/syllabus">Syllabus</a><a href="/articles">Articles</a></div>
  <div><h4>Help</h4><a href="/about">About / Faculty</a><a href="/results">Results</a><a href="/faq">FAQ</a><a href="/contact">Contact us</a><a href="/legal/terms">Terms &amp; Conditions</a><a href="/legal/privacy">Privacy Policy</a><a href="/legal/refund">Refund &amp; Cancellation</a><a href="/legal/shipping">Shipping / Delivery</a><a href="/legal/disclaimer">Disclaimer</a></div>
</div><div class="copy"><span>© ${new Date().getFullYear()} ${esc(getSetting('business_name'))}. All rights reserved.</span><span>Payments secured by Razorpay · UPI · Cards · Net banking · Wallets</span></div><div class="copy" style="border-top:0;margin-top:0;padding-top:4px;opacity:.75"><span>Not affiliated with any government body. Guest lecturers speak in their personal capacity. <a href="/legal/disclaimer" style="display:inline">Disclaimer</a></span></div></footer>`;
}

// floating help + sticky "Join Batch 1" bar on mobile
function floating(user, { mobilebar = true } = {}) {
  const wa = getSetting('whatsapp').replace(/\D/g, '');
  let bar = '';
  if (mobilebar) {
    try {
      const store = require('./store');
      const b = store.bySlug('catalyst-batch-1');
      if (b && b.active) {
        const pr = store.priceFor(user && user.id, b);
        if (!pr.owned) bar = `<div class="mobilebar noprint"><div class="t"><b>Catalyst Batch 1 · ${rupees(pr.pay)}</b>${pr.mrp > pr.pay ? `<s>${rupees(pr.mrp)}</s> · save ${rupees(pr.mrp - pr.pay)}` : 'Complete course'}</div><a class="btn buy" href="/catalyst-batch-1#enrol">Join Batch 1</a></div>`;
      }
    } catch (_) { /* store not ready */ }
  }
  return `${bar}<div class="helpfab noprint">${wa ? `<a class="wa" href="https://wa.me/${wa}" target="_blank" rel="noopener" title="WhatsApp help" aria-label="WhatsApp help">💬</a>` : ''}<a class="tg" href="${esc(cfg.TELEGRAM_DISCUSSION_URL)}" target="_blank" rel="noopener" title="Ask on Telegram" aria-label="Help on Telegram"><img class="telegram-icon" src="/icons/telegram.svg?v=2" alt="" width="20" height="20" loading="lazy"></a></div>`;
}

module.exports = { header, footer, floating, earlyBird, demoFlags, studentMenu };
