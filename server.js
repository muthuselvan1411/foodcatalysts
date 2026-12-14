const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const cfg = require('./lib/config');
require('./lib/db');
require('./lib/store').seedStore();   // loads the starting shop catalogue the first time
require('./lib/starter-books').loadStarterBooks().catch(e => console.log('Starter books:', e.message));
const { loadUser } = require('./lib/auth');
const chrome = require('./lib/chrome');
const fs = require('fs');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.get('/healthz', (req, res) => {
  try { require('./lib/db').db.prepare('SELECT 1 AS ok').get(); res.set('Cache-Control', 'no-store').json({ ok: true }); }
  catch (_) { res.status(503).json({ ok: false }); }
});
app.get('/sw.js', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(__dirname, 'public', 'sw.js')));

// Security headers: no framing, strict content policy, no caching of protected pages
app.use((req, res, next) => {
  res.set({
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'display-capture=(), camera=(), microphone=()',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self' https://checkout.razorpay.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://i.ytimg.com",
      "media-src 'self' blob: https://*.r2.cloudflarestorage.com",
      "worker-src 'self' blob:",
      "connect-src 'self' https://*.razorpay.com https://*.r2.cloudflarestorage.com",
      "frame-src https://api.razorpay.com https://checkout.razorpay.com https://player.vdocipher.com https://www.youtube-nocookie.com https://www.youtube.com",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  });
  next();
});

app.use(cookieParser());
app.use('/api/pay/webhook', require('./routes/pay').router);   // needs the raw body; mounted before JSON parsing
app.use(express.json({ limit: '200kb' }));
app.use(loadUser);

// Reject cross-site API calls (CSRF): state-changing requests must be same-origin JSON
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && !req.path.startsWith('/pay/webhook')) {
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin') return res.status(403).json({ error: 'Blocked.' });
    if (!req.is('application/json') && !req.is('multipart/form-data')) return res.status(415).json({ error: 'Unsupported.' });
  }
  res.set('Cache-Control', 'no-store');
  next();
});

app.use('/api/account', require('./routes/account'));
app.use('/api/book', require('./routes/book'));
app.use('/api/exam', require('./routes/exam').router);
app.use('/api/pay', require('./routes/pay').router);
app.use('/api/video', require('./routes/video'));
app.use('/api/shop', require('./routes/shop').router);
app.use('/api/me', require('./routes/student'));
app.use('/api/admin/store', require('./routes/admin-store'));
app.use('/api/admin', require('./routes/admin'));

app.use(require('./routes/store-pages'));
app.use(require('./routes/public'));

// clean page URLs. App pages get the same header and footer as the rest of the site.
const STUDENT_ACTIVE = { 'my-course': '/my-courses', library: '/library', viewer: '/library', classes: '/classes', watch: '/classes', tests: '/tests', instructions: '/tests', result: '/tests', review: '/tests' };
const pages = ['classes', 'watch', 'login', 'dashboard', 'library', 'viewer', 'tests', 'instructions', 'exam', 'result', 'review', 'admin', 'install',
  'cart', 'checkout', 'orders', 'profile', 'performance', 'my-course', 'my-courses'];
// opened as part of a course (course path): the menu highlights My Courses, not My Mock Tests / My Classes / My Books
function fromCourse(p, req) {
  const q = req.query || {};
  if (['instructions', 'watch'].includes(p)) return !!Number(q.c);
  if (p === 'viewer') return /^\/my-course\b/.test(String(q.back || ''));
  if (['result', 'review'].includes(p) && req.user && Number(q.a)) {
    const a = require('./lib/db').db.prepare('SELECT course_id FROM attempts WHERE id=? AND user_id=?').get(Number(q.a), req.user.id);
    return !!(a && a.course_id);
  }
  return false;
}
const tpl = {};
function sendPage(p, req, res) {
  if (!tpl[p] || process.env.NODE_ENV !== 'production') tpl[p] = fs.readFileSync(path.join(__dirname, 'public', p + '.html'), 'utf8');
  let html = tpl[p];
  html = html.replace('</head>', '<link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#2b1745"><link rel="apple-touch-icon" href="/icons/icon-192.png"></head>')
    .replace('</body>', '<script src="/js/pwa.js?v=3"></script></body>');
  if (p !== 'exam') {
    const active = fromCourse(p, req) ? '/my-courses' : STUDENT_ACTIVE[p] || '/' + p;
    const bar = ['cart', 'checkout'].includes(p) ? '' : chrome.floating(req.user, { mobilebar: false });
    html = html.replace(/<body([^>]*)>/, m => `${m}\n${chrome.header(req.user, active)}`)
      .replace('</body>', `${['viewer'].includes(p) ? '' : chrome.footer()}${p === 'viewer' ? '' : bar}\n</body>`);
  }
  res.set('Cache-Control', 'no-store').type('html').send(html);
}
for (const p of pages) app.get('/' + p, (req, res) => sendPage(p, req, res));
app.get('/order/success', (req, res) => sendPage('order-success', req, res));
app.get('/order/failed', (req, res) => sendPage('order-failed', req, res));
app.get('/buy', (req, res) => res.redirect('/catalyst-batch-1'));
app.get(['/register', '/signup'], (req, res) => res.redirect('/login?signup=1' + (req.query.next ? '&next=' + encodeURIComponent(req.query.next) : '')));
app.get('/logout', (req, res) => res.redirect('/profile'));
for (const p of pages.concat(['order-success', 'order-failed'])) app.get('/' + p + '.html', (req, res) => res.redirect(301, '/' + p.replace('order-', 'order/')));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

// friendly "page not found"
app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found.' });
  const { layout } = require('./lib/seo');
  res.status(404).send(layout({ req, title: 'Page not found', path: req.path, noindex: true, body: `<div class="wrap" style="max-width:700px;text-align:center;padding:60px 18px">
    <div style="font:800 72px var(--head);color:var(--purple)">404</div><h1>This page isn't here</h1><p class="muted">The link may be old or mistyped.</p>
    <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:16px"><a class="btn buy" href="/">Go to home</a><a class="btn ghost" href="/catalyst-batch-1">Catalyst Batch 1</a><a class="btn ghost" href="/contact">Contact us</a></div></div>` }));
});
app.use((err, req, res, next) => {
  console.error(err);
  if (req.path.startsWith('/api/')) return res.status(500).json({ error: 'Server error.' });
  res.status(500).send('<h1>Something went wrong</h1><p>Please go back and try again. <a href="/">Home</a></p>');
});

const server = app.listen(cfg.PORT, process.env.BIND_HOST || '127.0.0.1', () => {
  console.log(`${cfg.SITE_NAME} is running. Open http://localhost:${cfg.PORT} in your browser.`);
  // daily database copy in data/backups (not during automatic tests)
  if (process.env.NODE_ENV !== 'test') require('./lib/backup').schedule();
  try { require('./lib/pages').cleanOldCache(); } catch (_) { /* old page images are only a disk-space matter */ }
  if (cfg.LIVE_SITE) {
    // the same list as Admin → Overview → Launch check
    const found = require('./lib/launch-check').launchCheck().filter(x => x.level !== 'ok');
    if (found.length) console.log('\nLIVE SITE CHECKS:\n' + found.map(x => ` - ${x.level === 'block' ? 'MUST FIX' : 'check'}: [${x.area}] ${x.text}`).join('\n') + '\n');
    else console.log('Live site checks: all fine.');
  }
  // laptop starter: open the browser only once the site is ready
  if (process.env.OPEN_BROWSER) {
    const url = `http://localhost:${cfg.PORT}`;
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open ${url}` : `xdg-open ${url}`;
    require('child_process').exec(cmd, () => {});
  }
}).on('error', e => {
  if (e.code === 'EADDRINUSE') console.log(`\nThe site is already running in another window. Open http://localhost:${cfg.PORT} in your browser, or close the other window first.\n`);
  else console.log(e);
});

let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => {
  if (stopping) return;
  stopping = true;
  try { require('./lib/video').shutdown(); } catch (_) {}
  try { require('./lib/usage').flush(); } catch (_) {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 15000).unref();
});
