// Launch check: everything that must be right before real students pay. Used by Admin → Overview,
// `node scripts/launch_check.js`, and the server start-up on the live site (LIVE_SITE=true).
// Each finding: { level: 'block' | 'warn' | 'ok', area, text, fix (what to do), tab (admin tab to open, optional) }
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const { db, getSetting } = require('./db');

function launchCheck() {
  const out = [];
  const add = (level, area, text, fix = '', tab = null) => out.push({ level, area, text, fix, tab });
  const store = require('./store');

  // ---- server settings (.env)
  if (!cfg.LIVE_SITE) add('block', 'Server', 'LIVE_SITE is not true: demo payments and the practice admin still work.', 'In the server .env file set LIVE_SITE=true (DEPLOY.md).');
  if (!/^https:\/\//.test(cfg.BASE_URL)) add('block', 'Server', `BASE_URL is ${cfg.BASE_URL}, not an https:// address.`, 'Set BASE_URL=https://your-domain in .env.');
  if (!cfg.COOKIE_SECURE) add('block', 'Server', 'COOKIE_SECURE is not true: logins could travel without https.', 'Set COOKIE_SECURE=true in .env (needs https).');
  if (!((cfg.GMAIL_ADDRESS && cfg.GMAIL_APP_PASSWORD) || (cfg.RESEND_API_KEY && cfg.EMAIL_FROM)))
    add('block', 'Login', 'Email OTP delivery is not configured.', 'Set GMAIL_ADDRESS and GMAIL_APP_PASSWORD (Google App Password), or RESEND_API_KEY and EMAIL_FROM in .env.');
  if (!cfg.RAZORPAY_KEY_ID || !cfg.RAZORPAY_KEY_SECRET) add('block', 'Payments', 'No Razorpay keys: students cannot pay.', 'Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET (live keys) to .env.');
  else if (/^rzp_test_/.test(cfg.RAZORPAY_KEY_ID)) add('block', 'Payments', 'Razorpay TEST keys are set: only admins can pay; students see "payment opens soon".', 'Replace them with the live keys (rzp_live_…).');
  if (cfg.RAZORPAY_KEY_ID && !cfg.RAZORPAY_WEBHOOK_SECRET) add('block', 'Payments', 'No RAZORPAY_WEBHOOK_SECRET: a payment is lost if the student closes the browser right after paying.', 'Make the webhook in the Razorpay dashboard and put its secret in .env (DEPLOY.md).');
  if (db.prepare("SELECT 1 FROM users WHERE email='admin@foodcatalysts.local' AND COALESCE(blocked,0)=0").get())
    add('warn', 'Admin', 'The practice admin account (admin@foodcatalysts.local) still exists.', 'Make your own admin (node scripts/create_admin.js), then Block the practice one in Admin → Students.', 'students');
  if (!db.prepare("SELECT 1 FROM users WHERE role='admin' AND email<>'admin@foodcatalysts.local'").get())
    add('block', 'Admin', 'There is no admin account except the practice one (which cannot log in on the live site).', 'Run: node scripts/create_admin.js');
  if (!cfg.GOOGLE_SITE_VERIFICATION) add('warn', 'Google', 'Google Search Console is not connected.', 'Add GOOGLE_SITE_VERIFICATION to .env (PROMOTION.md).');

  // ---- business details shown on the legal, contact and invoice pages
  const ph = k => { const v = String(getSetting(k) || ''); return !v.trim() || /\[[^\]]*\]|__/.test(v); };
  const missing = ['business_address', 'support_email', 'support_phone', 'refund_days', 'refund_usage', 'refund_process_days'].filter(ph);
  if (missing.length) add('block', 'Legal pages', `Still placeholders on the legal / contact pages: ${missing.map(k => k.replace(/_/g, ' ')).join(', ')}.`, 'Fill them in Admin → Settings → Business, GST and legal pages. Razorpay checks these pages.', 'settings');
  if (getSetting('gst_registered') === '1' && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(getSetting('gstin')).trim().toUpperCase()))
    add('block', 'GST', 'GST registered is on, but the GSTIN is empty or not valid: invoices would be wrong.', 'Enter the 15-character GSTIN in Settings, or set gst registered to 0.', 'settings');

  // ---- catalogue
  const prods = db.prepare('SELECT * FROM products WHERE slug IS NOT NULL').all();
  const onSale = prods.filter(p => p.active);
  const main = prods.find(p => p.slug === 'catalyst-batch-1');
  if (!main || !main.active) add('block', 'Courses', 'Catalyst Batch 1 is hidden (not on sale): nobody can buy the main course.', 'Courses → Catalyst Batch 1 → tick "On sale" → Save.', 'courses');
  for (const p of onSale) {
    const items = db.prepare('SELECT item_type FROM product_items WHERE product_id=?').all(p.id);
    const inc = store.children(p.id).length, secs = store.courseSections(p.id).length;
    if (p.price_paise === 0) add('block', 'Courses', `"${p.title}" is on sale at ₹0: anyone can get it free by clicking Buy.`, 'Set its price, or untick On sale (only leave it if it is meant to be free).', 'courses');
    if (p.mrp_paise && p.price_paise > p.mrp_paise) add('warn', 'Courses', `"${p.title}": offer price ${store.rupees(p.price_paise)} is higher than the MRP ${store.rupees(p.mrp_paise)}.`, 'Correct the prices.', 'courses');
    // a single book sold before its PDF is ready is allowed (the buying page says "This book is being prepared")
    if (!items.length && !inc && !secs) {
      if (['book', 'pyq'].includes(p.kind)) add('warn', 'Courses', `"${p.title}" is sold before its PDF is uploaded. Its buying page says "This book is being prepared"; buyers get it automatically when you upload it.`, 'Upload the PDF into this course when ready, or untick On sale.', 'courses');
      else add('block', 'Courses', `"${p.title}" is on sale but has nothing inside (no books, classes, tests, chapters or included courses).`, 'Add its contents, or untick On sale.', 'courses');
    }
    if (p.upgrade_to && !store.byId(p.upgrade_to)) add('warn', 'Courses', `"${p.title}" upgrades to a course that no longer exists.`, 'Courses → Manage → Upsell rules.', 'courses');
  }
  const oto = store.bySlug(getSetting('oto_slug'));
  if (getSetting('oto_slug') && (!oto || !oto.active)) add('warn', 'Offers', `The one-time offer (oto_slug "${getSetting('oto_slug')}") is ${oto ? 'hidden' : 'missing'}: buyers see no offer after paying.`, 'Choose an on-sale product in Settings → Batch and offers → oto slug.', 'settings');
  const eb = getSetting('early_bird_ends');
  if (eb && Date.parse(/[+Z]/.test(eb.slice(10)) ? eb : eb + ':00+05:30') < Date.now()) add('warn', 'Offers', `The early-bird deadline (${eb}) has passed; the countdown strip is hidden.`, 'Set a new real deadline or clear it in Settings → Batch and offers.', 'settings');

  // ---- content: files on disk, failed videos, empty chapters inside courses on sale
  const lost = db.prepare('SELECT id,title,file FROM books').all().filter(b => !fs.existsSync(path.join(cfg.DATA_DIR, 'books', b.file)));
  if (lost.length) add('block', 'Books', `${lost.length} book PDF file${lost.length > 1 ? 's are' : ' is'} missing on the server: ${lost.slice(0, 5).map(b => `"${b.title}"`).join(', ')}${lost.length > 5 ? '…' : ''}. Students get an error when they open ${lost.length > 1 ? 'them' : 'it'}.`, 'Upload the PDF again (Books tab or the course), or restore data/books from a backup.', 'books');
  const gone = db.prepare("SELECT id,title FROM videos WHERE status='ready' AND source='hls'").all().filter(v => !fs.existsSync(path.join(cfg.DATA_DIR, 'videos', String(v.id), 'index.m3u8')));
  if (gone.length) add('block', 'Videos', `${gone.length} ready video${gone.length > 1 ? 's have' : ' has'} no files on the server: ${gone.slice(0, 5).map(v => `"${v.title}"`).join(', ')}.`, 'Upload them again, or restore data/videos from a backup.', 'videos');
  const failed = db.prepare("SELECT title FROM videos WHERE status='failed'").all();
  if (failed.length) add('warn', 'Videos', `${failed.length} video${failed.length > 1 ? 's' : ''} failed to process: ${failed.slice(0, 5).map(v => `"${v.title}"`).join(', ')}.`, 'Delete and upload them again (a damaged or unusual file).', 'videos');
  const flat = l => l.flatMap(n => n.kind === 'section' ? flat(n.children) : [n]);
  const isReady = x => x.type === 'book' || (x.type === 'video' && x.status === 'ready') || (x.type === 'test' && x.published);
  for (const p of onSale) {
    const tree = store.courseTree(p.id);
    const empty = tree.filter(c => c.kind === 'section' && !flat(c.children).some(isReady)).map(c => c.title);
    if (empty.length) add('warn', 'Chapters', `"${p.title}": ${empty.length} chapter${empty.length > 1 ? 's have' : ' has'} nothing ready yet (${empty.slice(0, 3).map(t => `"${t}"`).join(', ')}${empty.length > 3 ? '…' : ''}). Buyers see "Will be uploaded soon"; the buying page says so too.`, 'Fine if they are really coming; otherwise delete those chapters.', 'courses');
    const drafts = flat(tree).filter(x => x.type === 'test' && !x.published).length;
    if (drafts) add('warn', 'Mock tests', `"${p.title}" has ${drafts} draft (unpublished) test${drafts > 1 ? 's' : ''}: students cannot open ${drafts > 1 ? 'them' : 'it'} yet.`, 'Publish them in the Tests tab when ready.', 'tests');
  }
  // a free demo on every course that is sold (visitors try before they buy)
  const noDemo = onSale.filter(p => !store.courseDemos(p.id).length).map(p => p.title);
  if (noDemo.length) add('warn', 'Free demos', `${noDemo.length} course${noDemo.length > 1 ? 's' : ''} on sale ${noDemo.length > 1 ? 'have' : 'has'} no free demo: ${noDemo.slice(0, 6).map(t => `"${t}"`).join(', ')}${noDemo.length > 6 ? '…' : ''}.`, 'Courses → Manage → in the course plan click "☆ Make free demo" on a sample PDF, class or mock (or tick "Free demo" when uploading).', 'courses');
  // sample pages ("Look inside") on every PDF course that is sold
  const PDF_KINDS = ['batch', 'materials', 'chapter_set', 'book', 'pyq', 'pyq_combo'];
  const noSample = onSale.filter(p => PDF_KINDS.includes(p.kind) && !store.courseSamples(p.id).length && !p.samples).map(p => p.title);
  if (noSample.length) add('warn', 'Sample material', `${noSample.length} PDF course${noSample.length > 1 ? 's' : ''} on sale ${noSample.length > 1 ? 'have' : 'has'} no sample pages ("Look inside" is hidden): ${noSample.slice(0, 6).map(t => `"${t}"`).join(', ')}${noSample.length > 6 ? '…' : ''}.`, 'Courses → Manage → Sample material: choose a PDF and the pages to show (e.g. 3-5, 12).', 'courses');
  // backups (the site saves a database copy every day in data/backups)
  const bk = require('./backup').last();
  if (!bk) add('warn', 'Backups', 'No database backup has been made yet.', 'The site makes one a few seconds after it starts and then every day. Also copy data/ off the server weekly (DEPLOY.md step 7).');
  else if (Date.now() - bk.at > 48 * 3600000) add('warn', 'Backups', `The last database backup is ${Math.floor((Date.now() - bk.at) / 86400000)} days old (${bk.file}).`, 'Check the server log for "Database backup FAILED", and the free disk space.');

  if (!out.some(x => x.level === 'block')) add('ok', 'Launch', 'No blocking problems found.');
  return out;
}
module.exports = { launchCheck };
