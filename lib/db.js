const Database = require('./sqlite');
const fs = require('fs');
const path = require('path');
const cfg = require('./config');

fs.mkdirSync(cfg.DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(cfg.DATA_DIR, 'books'), { recursive: true });
fs.mkdirSync(path.join(cfg.DATA_DIR, 'cache'), { recursive: true });
fs.mkdirSync(path.join(cfg.DATA_DIR, 'public'), { recursive: true });
fs.mkdirSync(path.join(cfg.DATA_DIR, 'videos'), { recursive: true });

const db = new Database(path.join(cfg.DATA_DIR, 'platform.db'));
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student',
  blocked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  ua TEXT, ip TEXT,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS devices (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  label TEXT,
  first_seen INTEGER NOT NULL,
  PRIMARY KEY (user_id, device_id)
);
CREATE TABLE IF NOT EXISTS books (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  file TEXT NOT NULL,
  pages INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  exam TEXT, year INTEGER,
  kind TEXT NOT NULL DEFAULT 'pyq',          -- pyq | mock | sectional | subject
  duration_min INTEGER NOT NULL DEFAULT 120,
  marks_per_q REAL NOT NULL DEFAULT 1,
  neg_mark REAL NOT NULL DEFAULT 0.25,
  instructions TEXT,
  free INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  test_id INTEGER NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  ord INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  test_id INTEGER NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  section_id INTEGER REFERENCES sections(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  text TEXT NOT NULL,
  opt_a TEXT, opt_b TEXT, opt_c TEXT, opt_d TEXT, opt_e TEXT,
  answer TEXT NOT NULL,                     -- A/B/C/D/E, or X = question deleted (everyone gets marks)
  marks REAL, neg REAL,                     -- override the test defaults when set
  explanation TEXT
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT,
  price_paise INTEGER NOT NULL,
  validity_days INTEGER,                    -- NULL = no expiry
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS product_items (
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL,                  -- book | test | all_tests
  item_id INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, item_type, item_id)
);
CREATE TABLE IF NOT EXISTS entitlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  source TEXT NOT NULL, ref TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  revoked INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  rp_order_id TEXT UNIQUE,
  rp_payment_id TEXT,
  amount_paise INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'created',   -- created | paid | failed
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS page_views (
  user_id INTEGER NOT NULL, book_id INTEGER NOT NULL, page INTEGER NOT NULL, ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_pv ON page_views(user_id, ts);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, kind TEXT NOT NULL, detail TEXT, ip TEXT, ts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  test_id INTEGER NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  submitted_at INTEGER,
  submit_reason TEXT,
  score REAL, correct INTEGER, wrong INTEGER, unattempted INTEGER,
  focus_violations INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS responses (
  attempt_id INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL,
  choice TEXT,
  status TEXT NOT NULL DEFAULT 'nv',        -- nv not visited | na not answered | ans | mr marked | amr answered+marked
  time_ms INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (attempt_id, question_id)
);
`);
const deviceCols = db.prepare('PRAGMA table_info(devices)').all().map(c => c.name);
if (!deviceCols.includes('last_seen')) db.exec('ALTER TABLE devices ADD COLUMN last_seen INTEGER');
if (!deviceCols.includes('last_ip')) db.exec('ALTER TABLE devices ADD COLUMN last_ip TEXT');
if (!deviceCols.includes('user_agent')) db.exec('ALTER TABLE devices ADD COLUMN user_agent TEXT');

CREATE_PAGES();
function CREATE_PAGES() {
  db.exec(`CREATE TABLE IF NOT EXISTS pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL DEFAULT 'article',     -- syllabus | article
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    seo_title TEXT, description TEXT, keywords TEXT,
    body_md TEXT NOT NULL DEFAULT '',
    file TEXT, file_name TEXT,                -- optional public PDF (e.g. official syllabus)
    published INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS chapters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course TEXT NOT NULL DEFAULT 'FSO Complete Course',
    unit TEXT NOT NULL,                       -- e.g. "Unit 5"
    title TEXT NOT NULL,
    topics TEXT,                              -- one topic per line (shown publicly; good for SEO)
    book_id INTEGER REFERENCES books(id) ON DELETE SET NULL,   -- set = notes available; empty = coming soon
    expected TEXT,                            -- optional, e.g. "January 2027"
    ord INTEGER NOT NULL DEFAULT 0
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS videos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    chapter_id INTEGER REFERENCES chapters(id) ON DELETE SET NULL,
    source TEXT NOT NULL DEFAULT 'hls',       -- hls (self-hosted, encrypted) | vdocipher (DRM service)
    vdo_id TEXT,
    status TEXT NOT NULL DEFAULT 'processing',-- processing | ready | failed
    error TEXT,
    duration_s INTEGER,
    free INTEGER NOT NULL DEFAULT 0,          -- free demo class
    ord INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`);
  const videoCols = db.prepare('PRAGMA table_info(videos)').all().map(c => c.name);
  if (!videoCols.includes('storage')) db.exec("ALTER TABLE videos ADD COLUMN storage TEXT NOT NULL DEFAULT 'local'");
  db.exec(`CREATE TABLE IF NOT EXISTS video_renditions (
    video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
    height INTEGER NOT NULL, width INTEGER NOT NULL, bitrate INTEGER NOT NULL,
    size_bytes INTEGER NOT NULL, segment_count INTEGER NOT NULL, duration_s INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(video_id,height))`);
  const renditionCols = db.prepare('PRAGMA table_info(video_renditions)').all().map(c => c.name);
  if (!renditionCols.includes('duration_s')) db.exec('ALTER TABLE video_renditions ADD COLUMN duration_s INTEGER NOT NULL DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS video_jobs (
    video_id INTEGER PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
    state TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    progress_pct INTEGER NOT NULL DEFAULT 0,
    lease_until INTEGER,
    retry_at INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL)`);
  const jobCols = db.prepare('PRAGMA table_info(video_jobs)').all().map(c => c.name);
  if (!jobCols.includes('source_key')) db.exec('ALTER TABLE video_jobs ADD COLUMN source_key TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS video_upload_sessions (
    id TEXT PRIMARY KEY, admin_id INTEGER NOT NULL REFERENCES users(id),
    object_key TEXT NOT NULL UNIQUE, upload_id TEXT NOT NULL,
    filename TEXT NOT NULL, title TEXT NOT NULL, size_bytes INTEGER NOT NULL,
    chapter_id INTEGER, free INTEGER NOT NULL DEFAULT 0, ord INTEGER NOT NULL DEFAULT 0,
    course_id INTEGER, section_id INTEGER, quiz_day INTEGER,
    state TEXT NOT NULL DEFAULT 'uploading', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    video_id INTEGER REFERENCES videos(id))`);
  db.exec(`CREATE TABLE IF NOT EXISTS live_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    starts_at INTEGER NOT NULL,
    duration_min INTEGER NOT NULL DEFAULT 60,
    platform TEXT NOT NULL DEFAULT 'Google Meet',
    link TEXT NOT NULL,
    product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,  -- NULL = every paid student
    recording_video_id INTEGER REFERENCES videos(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,                   -- demo (YouTube demo class) | series (YouTube playlist/series)
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    note TEXT,
    ord INTEGER NOT NULL DEFAULT 0
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS quiz_days (
    day INTEGER PRIMARY KEY,                  -- free Telegram quiz challenge: Day 1..N
    quiz_date TEXT NOT NULL,                  -- YYYY-MM-DD (quiz goes live on Telegram at 8 PM)
    topic TEXT NOT NULL,
    video_id INTEGER REFERENCES videos(id) ON DELETE SET NULL,   -- explanation video on this site
    youtube_url TEXT,                         -- or the same video on YouTube
    test_id INTEGER REFERENCES tests(id) ON DELETE SET NULL      -- the day's MCQs as a free test
  )`);
  const pcols = db.prepare('PRAGMA table_info(pages)').all().map(c => c.name);
  if (!pcols.includes('file2')) { db.exec('ALTER TABLE pages ADD COLUMN file2 TEXT'); db.exec('ALTER TABLE pages ADD COLUMN file2_name TEXT'); }
  const prcols = db.prepare('PRAGMA table_info(products)').all().map(c => c.name);
  if (!prcols.includes('partner')) {
    db.exec('ALTER TABLE products ADD COLUMN partner TEXT');        // e.g. "In association with Food Feeds"
    db.exec('ALTER TABLE products ADD COLUMN highlights_md TEXT');  // results / achievements text (Markdown)
    db.exec('ALTER TABLE products ADD COLUMN image TEXT');          // results poster (public image)
  }
  const prcols2 = db.prepare('PRAGMA table_info(products)').all().map(c => c.name);
  if (!prcols2.includes('partner_logo')) {
    db.exec('ALTER TABLE products ADD COLUMN partner_logo TEXT');   // partner logo image (course page only)
    db.exec('ALTER TABLE products ADD COLUMN faculty_md TEXT');     // course handler and guest lecturers (Markdown)
  }
  db.exec(`CREATE TABLE IF NOT EXISTS exams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,                       -- e.g. "TN MRB Food Safety Officer"
    short TEXT,                               -- e.g. "TN FSO"
    aliases TEXT,                             -- other names used in test "Exam" fields, comma separated
    status TEXT,                              -- e.g. "Notification is out", "Previous papers"
    color TEXT,                               -- tile accent colour
    summary TEXT,                             -- one or two lines
    about_md TEXT, eligibility_md TEXT, pattern_md TEXT, syllabus_url TEXT,
    featured INTEGER NOT NULL DEFAULT 0,
    ord INTEGER NOT NULL DEFAULT 0
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS exam_alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    exam_slug TEXT,
    title TEXT NOT NULL,
    org TEXT,
    forms_open TEXT, last_date TEXT, exam_date TEXT,   -- YYYY-MM-DD or empty ("Not notified")
    apply_url TEXT, pdf_url TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER, rating INTEGER, category TEXT, message TEXT, page TEXT, ts INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`);
  const tcols = db.prepare('PRAGMA table_info(tests)').all().map(c => c.name);
  if (!tcols.includes('exam_slug')) db.exec('ALTER TABLE tests ADD COLUMN exam_slug TEXT');
  const cols = db.prepare('PRAGMA table_info(tests)').all().map(c => c.name);
  if (!cols.includes('description')) db.exec('ALTER TABLE tests ADD COLUMN description TEXT');
}

MIGRATE_STORE();
function MIGRATE_STORE() {
  const add = (table, col, def) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
    if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
  };
  // products: the shop catalogue (prices are edited in Admin → Store)
  for (const [c, d] of [['slug', 'TEXT'], ['kind', 'TEXT'], ['mrp_paise', 'INTEGER'], ['tagline', 'TEXT'], ['badge', 'TEXT'], ['ord', 'INTEGER NOT NULL DEFAULT 0'],
    ['unit_no', 'INTEGER'], ['chapter', 'TEXT'], ['stats', 'TEXT'], ['features_md', 'TEXT'], ['upgrade_to', 'INTEGER'], ['bump_id', 'INTEGER'], ['bump_pct', 'INTEGER'],
    ['fbt', 'TEXT'], ['samples', 'TEXT'], ['valid_until', 'TEXT'], ['buyable', 'INTEGER NOT NULL DEFAULT 1'], ['color', 'TEXT'], ['body_md', 'TEXT']]) add('products', c, d);
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_products_slug ON products(slug)');
  db.exec(`CREATE TABLE IF NOT EXISTS product_includes (
    parent_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    child_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    PRIMARY KEY (parent_id, child_id))`);
  // sample material ("Look inside"): real pages of one PDF, shown publicly with a SAMPLE watermark
  add('products', 'sample_book_id', 'INTEGER');
  add('products', 'sample_pages', 'TEXT');   // e.g. "3-5, 12, 40-41"
  add('products', 'cover_image', 'TEXT');
  add('books', 'library_group', 'TEXT');
  db.prepare("UPDATE books SET library_group='test_batch' WHERE library_group IS NULL AND lower(title) LIKE 'test batch pdf %'").run();
  // tests: which mock series and unit a test belongs to
  add('tests', 'series', 'TEXT');          // full | chapter | topic
  add('tests', 'unit_no', 'INTEGER');
  // product_items: the order of a course's books, videos and tests (course plan)
  add('product_items', 'ord', 'INTEGER NOT NULL DEFAULT 0');
  // course chapters and sub-chapters (parent_id set = sub-chapter). Items and chapters in the same place share
  // one `ord` order, so a chapter can mix items and sub-chapters. product_items.section_id NULL = not in a chapter.
  db.exec(`CREATE TABLE IF NOT EXISTS course_sections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    parent_id INTEGER REFERENCES course_sections(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    note TEXT,                                -- optional, shown to students while the chapter is empty (e.g. "January 2027")
    ord INTEGER NOT NULL DEFAULT 0)`);
  db.exec('CREATE INDEX IF NOT EXISTS ix_course_sections ON course_sections(product_id)');
  add('product_items', 'section_id', 'INTEGER');
  add('product_items', 'demo', 'INTEGER NOT NULL DEFAULT 0');   // 1 = free demo of this course (opens for anyone logged in)
  // questions: extra columns from the question template
  add('questions', 'topic', 'TEXT');
  add('attempts', 'course_id', 'INTEGER');
  add('sessions', 'ended', 'TEXT');   // 'elsewhere' = closed because the student logged in on another device
  add('quiz_days', 'pdf_file', 'TEXT');   // the day's PDF (stored in data/public), shown after the live quiz ends
  add('quiz_days', 'pdf_name', 'TEXT');   // the course the test was started from (way back + course steps on the result page)
  add('questions', 'source', 'TEXT');
  add('questions', 'difficulty', 'TEXT');
  // orders: one order can hold several products (cart)
  for (const [c, d] of [['order_no', 'TEXT'], ['subtotal_paise', 'INTEGER'], ['credit_paise', 'INTEGER NOT NULL DEFAULT 0'], ['discount_paise', 'INTEGER NOT NULL DEFAULT 0'],
    ['coupon', 'TEXT'], ['gst_paise', 'INTEGER NOT NULL DEFAULT 0'], ['bill_name', 'TEXT'], ['bill_email', 'TEXT'], ['bill_phone', 'TEXT'], ['bill_state', 'TEXT'],
    ['mode', "TEXT NOT NULL DEFAULT 'live'"], ['paid_at', 'INTEGER'], ['fail_reason', 'TEXT'], ['invoice_no', 'TEXT'], ['refund_paise', 'INTEGER NOT NULL DEFAULT 0'],
    ['refund_status', 'TEXT'], ['oto_until', 'INTEGER'], ['parent_order', 'INTEGER'], ['source', 'TEXT']]) add('orders', c, d);
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_orders_no ON orders(order_no)');
  db.exec(`CREATE TABLE IF NOT EXISTS order_items (
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id),
    title TEXT NOT NULL,
    mrp_paise INTEGER, price_paise INTEGER NOT NULL,     -- list price
    credit_paise INTEGER NOT NULL DEFAULT 0,             -- already-paid amount deducted (upgrade)
    special_paise INTEGER NOT NULL DEFAULT 0,            -- order-bump / one-time-offer discount
    discount_paise INTEGER NOT NULL DEFAULT 0,           -- coupon share
    paid_paise INTEGER NOT NULL DEFAULT 0,               -- what was actually paid for this item
    kind TEXT NOT NULL DEFAULT 'item')`);                // item | bump | oto
  db.exec(`CREATE TABLE IF NOT EXISTS coupons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL DEFAULT 'pct',        -- pct | flat
    value INTEGER NOT NULL,                  -- percent, or rupees for flat
    min_paise INTEGER NOT NULL DEFAULT 0,
    max_off_paise INTEGER,                   -- cap for percent coupons
    products TEXT,                           -- product slugs it works on (comma); empty = all
    starts TEXT, expires TEXT,               -- YYYY-MM-DD (IST)
    max_uses INTEGER, used INTEGER NOT NULL DEFAULT 0,
    per_user INTEGER NOT NULL DEFAULT 1,
    note TEXT, active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS otp_codes (
    phone TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, sent_at INTEGER NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS email_otp_codes (
    email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, sent_at INTEGER NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT, link TEXT, pinned INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS progress (
    user_id INTEGER NOT NULL, kind TEXT NOT NULL, item_id INTEGER NOT NULL, value INTEGER, done INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, kind, item_id))`);   // kind: video (seconds watched) | book (last page) | bookmark
  const progressCols = db.prepare('PRAGMA table_info(progress)').all().map(c => c.name);
  if (!progressCols.includes('duration_s')) db.exec('ALTER TABLE progress ADD COLUMN duration_s INTEGER NOT NULL DEFAULT 0');
  if (!progressCols.includes('watched_s')) db.exec('ALTER TABLE progress ADD COLUMN watched_s REAL NOT NULL DEFAULT 0');
  add('users', 'state', 'TEXT');
  add('users', 'exam_target', 'TEXT');
}

const now = () => Date.now();
const logEvent = (userId, kind, detail, ip) =>
  db.prepare('INSERT INTO events(user_id,kind,detail,ip,ts) VALUES (?,?,?,?,?)').run(userId || null, kind, detail ? String(detail).slice(0, 500) : null, ip || null, now());

const SETTING_DEFAULTS = {
  promo_tag: 'FREE',
  promo_title: '30-DAY DAILY QUIZ CHALLENGE',
  promo_text: '30 MCQs every day at 8:00 PM on Telegram, with explanation videos. For TNFSO, FSSAI CFSO and TO 2027.',
  promo_cta: 'Join free →', promo_url: '/free-quiz',
  hero_eyebrow: 'Built for Food Safety Officer exams',
  hero_title: "Tamil Nadu's dedicated|Food Safety Officer|exam platform",
  hero_sub: 'Every previous year question explained, real CBT mock tests, chapter-wise notes and a free daily quiz, with guest lectures by Food Safety Officers.',
  stat1: '57|PYQ papers explained', stat2: '6807|Questions with explanations', stat3: '900|Free daily quiz MCQs', stat4: '10|Syllabus units covered',
  // ---- store (Admin → Store → Settings) ----
  home_title: 'Crack TN FSO 2027 with guest lectures from serving Food Safety Officers.',
  home_sub: 'Catalyst Batch 1: full-syllabus classes, 26 exam-mapped books and 100+ mock tests, in one place.',
  numbers: '26|books|57|PYQ papers|6,800+|PYQs|100+|mock tests|80+|classes',
  classes_count: '80+',
  batch_start: 'Date to be announced',
  early_bird_ends: '2027-01-10T23:59',        // IST. Empty = no countdown. Must be a real deadline.
  early_bird_text: 'Early-bird price ends in',
  demo_payments: '1',                         // simulated Razorpay window (only works while no Razorpay keys are set)
  demo_otp: '1',                              // any 6-digit OTP works (only while no SMS provider is set)
  oto_slug: 'test-series', oto_pct: '40', oto_minutes: '30',
  private_group_url: 'https://t.me/food_safety_officer_discussion',
  whatsapp: '',                               // e.g. 919876543210 for the floating help button
  business_name: 'Food Catalysts', business_address: '[Business address]', support_email: '[support e-mail]', support_phone: '[support phone]', support_hours: '10 AM – 6 PM, Monday to Saturday',
  gst_registered: '0', gstin: '', gst_rate: '18', home_state: 'Tamil Nadu',
  order_prefix: 'FC-2027-',
  material_format: 'Digital: view-only in the website and app, with your name and phone printed faintly on every page',
  validity_text: '12 months from purchase',
  live_or_recorded: 'Recorded classes with live doubt sessions on Google Meet',
  video_classes_value: '4999',   // rupees: what the video classes are worth (they are only sold inside Catalyst Batch 1); used on Compare plans
  refund_days: '[__]', refund_usage: '[__]', refund_process_days: '[__]',   // refund_process_days: working days for the money to reach the student
  // faculty: one person per line:  name | role | qualification and details
  faculty: [
    'Chinmai Dastikop (she/her) | Course handler | Food Technologist · M.Sc. Food Quality & Safety · Quality Assurance, Food Regulation, Sustainability (LCA) · Founder, Food_Feeds (9K+ food science community)',
    'Venkadesh B | Guest lecturer | B.Tech (Food Technology & Management) · Food Safety Officer, Tamil Nadu · TN FSO Rank 36',
    'Sri Devi Priya | Guest lecturer | M.Tech (Food Process Engineering) · Food Safety Officer, Tamil Nadu · TN FSO Rank 2',
    'Sudharsan | Guest lecturer | M.Sc. Microbiology · Food Safety Officer, Tamil Nadu · TN FSO Rank 65',
  ].join('\n'),
  faculty_more: 'Many other Tamil Nadu Food Safety Officers have shared their expertise, notes and guidance for this course.',
  faculty_disclaimer: 'Guest lecturers who are government servants take part in their personal capacity, outside office hours, on holidays or during leave, and in a way that does not affect their official duties in any manner. Their sessions are purely academic: scientific and technical subject matter for competitive exams. The views expressed are their own and do not represent the Government of Tamil Nadu, the Food Safety and Drug Administration Department, FSSAI or any other government body. No official, confidential or unpublished government information is used or shared. Nothing in these classes or materials comments on, or criticises, any policy or action of the Central or State Government. Food Catalysts is not affiliated with or endorsed by any government department.',
  // one class per line:  unit | class title | flags  (flags: free = free preview, n=≈22 = class count shown for the unit)
  class_plan: [
    '1 | Indian food law: FSS Act 2006 and FSS Rules 2011 (Part 1) | free', '1 | Indian food law: FSS Act 2006 and FSS Rules 2011 (Part 2)',
    '1 | Relevant national bodies: APEDA, BIS, EIC, MPEDA, Spices Board and others', '1 | Codex Alimentarius (JECFA, JEMRA, JMPR), WTO SPS/TBT, national and international accreditation bodies',
    '2 | Complete guide to the FSSAI website', '2 | FSSAI initiatives: Eat Right India, fortification, SNF, Clean Street Food Hub, RUCO, BHOG, FoSTaC, DART, Food Safety on Wheels',
    '2 | Genesis, evolution, structure and functions of FSSAI; Food Authority and State Food Authorities',
    '3 | All 22 FSS Regulations, taught regulation by regulation: Licensing & Registration with Schedule 4, labelling, nutraceuticals, organic, non-specified food, import, laboratories, adjudication, food product standards, additives, contaminants (list to be confirmed) | n=≈22',
    '4 | Carbohydrates and fibre', '4 | Proteins', '4 | Fats', '4 | Vitamins, minerals and water', '4 | Anti-nutritional factors and food allergens', '4 | Enzymes, nutraceuticals and functional foods; diet and NCDs',
    '5 | General principles and food-borne pathogens | free', '5 | Sources of micro-organisms and microbiological quality', '5 | Spoilage and food-borne diseases', '5 | Microbiological examination', '5 | Beneficial micro-organisms',
    '6 | Supplementation, fortification and bio-fortification | n=__', '6 | Poor diet: stunting, wasting, anaemia', '6 | Lifestyle diseases', '6 | Food testing and rapid detection methods',
    '7 | GMP auditing and inspections, surveillance, recall', '7 | Quality control at all stages', '7 | Packaging-material safety, sampling from a lot or process line, non-destructive evaluation',
    '8 | Field and laboratory sampling, with statistics | n=5', '8 | Classical methods of analysis', '8 | Modern techniques: mass spectrometry and molecular methods', '8 | QA/QC in food testing',
    '9 | Food preservation 1: heat processing, pasteurisation, canning', '9 | Food preservation 2: dehydration, freezing, freeze drying', '9 | Food preservation 3: fermentation, microwave, irradiation, chemical preservatives',
    '9 | Food preservation 4: refrigerated and MAP storage, aseptic, hurdle, non-thermal, novel additives, safety of processed foods',
    '10 | Basic food processing operations (commodity technology is taught with the Food Product Standards classes in Unit 3)',
  ].join('\n'),
  schedule_text: 'Week-by-week plan will be published with the batch start date.',
  courses_menu_label: 'My Courses',   // the students' courses page (/my-courses) in their menu
};
const getSetting = k => { const r = db.prepare('SELECT value FROM settings WHERE key=?').get(k); return r && r.value !== '' ? r.value : (SETTING_DEFAULTS[k] ?? ''); };
const allSettings = () => Object.fromEntries(Object.keys(SETTING_DEFAULTS).map(k => [k, getSetting(k)]));

// which exam a test belongs to, from its free-text "Exam" field
function resolveExamSlug(text) {
  if (!text) return null;
  const t = String(text).toLowerCase();
  for (const e of db.prepare('SELECT slug,name,short,aliases FROM exams ORDER BY length(name) DESC').all()) {
    const names = [e.name, e.short, e.slug, ...(e.aliases || '').split(',')].map(x => (x || '').trim().toLowerCase()).filter(Boolean);
    if (names.some(n => t === n || t.includes(n))) return e.slug;
  }
  return null;
}

module.exports = { db, now, logEvent, getSetting, allSettings, SETTING_DEFAULTS, resolveExamSlug };
