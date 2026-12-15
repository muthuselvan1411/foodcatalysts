// Store pages (server-rendered so Google can read them): home, Catalyst Batch 1, materials, product pages,
// PYQ books, mock tests, compare, free resources, about, results, FAQ, contact, legal pages and invoices.
const express = require('express');
const path = require('path');
const { marked } = require('marked');
const { db, getSetting } = require('../lib/db');
const cfg = require('../lib/config');
const store = require('../lib/store');
const { layout, esc, abs, orgLd } = require('../lib/seo');
const { earlyBird } = require('../lib/chrome');

const r = express.Router();
const rp = p => '₹' + Math.round(p / 100).toLocaleString('en-IN');
// lines still holding a "__" placeholder (e.g. "[__]|pages") are left out until the real value is typed in Admin
const unfinished = x => /_{2,}/.test(x);
const lines = s => String(s || '').split('\n').map(x => x.trim()).filter(x => x && !unfinished(x));
const statsOf = s => lines(s).map(l => l.split('|'));
const uid = req => (req.user ? req.user.id : null);
const ctxFor = req => (req.user ? { owned: store.ownedIds(req.user.id), paid: store.paidMap(req.user.id) } : undefined);
const SCRIPTS = ['/js/shop.js?v=3'];

// ---------------------------------------------------------------- shared pieces
function classPlan() {
  const plan = {};
  for (const l of String(getSetting('class_plan') || '').split('\n').map(x => x.trim()).filter(Boolean)) {
    const [u, title, flags = ''] = l.split('|').map(x => x.trim());
    const n = Number(u); if (!n || !title) continue;
    (plan[n] = plan[n] || { classes: [], count: null }).classes.push({ title, free: /\bfree\b/.test(flags) });
    const m = flags.match(/n=([^\s,]+)/); if (m) plan[n].count = unfinished(m[1]) ? '' : m[1];   // n=__ : number not known yet, show none
  }
  for (const k of Object.keys(plan)) if (plan[k].count === null) plan[k].count = String(plan[k].classes.length);
  return plan;
}
// What a product (with everything inside it) has ready today. The buying page says honestly what is still
// being uploaded; public browsing pages do not show "uploaded soon".
function readiness(p) {
  const S = [p.id, ...store.descendants(p.id)];
  const q = S.map(() => '?').join(',');
  const items = db.prepare(`SELECT product_id, item_type, item_id FROM product_items WHERE product_id IN (${q})`).all(...S);
  const kinds = db.prepare(`SELECT id, kind FROM products WHERE id IN (${q})`).all(...S);
  const has = t => items.some(x => x.item_type === t);
  const books = has('all_books') ? db.prepare('SELECT COUNT(*) n FROM books').get().n : new Set(items.filter(x => x.item_type === 'book').map(x => x.item_id)).size;
  // single books only (a bundle such as "Vol 1–3 set" has no file of its own; its parts are counted instead)
  const bookProducts = kinds.filter(k => ['book', 'pyq'].includes(k.kind) && !store.children(k.id).length);
  const pendingBooks = bookProducts.filter(k => !items.some(x => x.product_id === k.id && x.item_type === 'book')).length;
  // classes: direct videos, whole units, or all classes
  const unitOf = db.prepare('SELECT unit FROM chapters WHERE id=?');
  const ready = db.prepare("SELECT id, chapter_id FROM videos WHERE status='ready'").all().map(v => { const c = v.chapter_id && unitOf.get(v.chapter_id); const m = c && String(c.unit).match(/(\d+)/); return { id: v.id, unit: m ? Number(m[1]) : -1 }; });
  const units = has('all_videos') ? Object.keys(classPlan()).map(Number) : items.filter(x => x.item_type === 'unit_videos').map(x => x.item_id);
  const direct = new Set(items.filter(x => x.item_type === 'video').map(x => x.item_id));
  const classes = ready.filter(v => direct.has(v.id) || units.includes(v.unit)).length;
  const emptyUnits = units.filter(u => !ready.some(v => v.unit === u)).length;
  // course chapters with nothing ready inside yet (no book, no ready class, no published mock)
  const isReady = x => x.type === 'book' || (x.type === 'video' && x.status === 'ready') || (x.type === 'test' && x.published);
  const flat = l => l.flatMap(n => n.kind === 'section' ? flat(n.children) : [n]);
  const emptyChapters = S.reduce((n, id) => n + store.courseTree(id).filter(c => c.kind === 'section' && !flat(c.children).some(isReady)).length, 0);
  return { books, classes, pendingBooks, emptyUnits, emptyChapters, expectsClasses: units.length > 0 };
}
// free demos of a course (and of the courses clubbed in it): open for anyone after a free sign-up / login
const demoUrl = (x, p) => x.type === 'book' ? `/viewer?b=${x.id}&back=${encodeURIComponent(store.productUrl(p))}` : x.type === 'video' ? `/watch?v=${x.id}` : `/instructions?t=${x.id}`;
function demoHtml(p) {
  const demos = store.courseDemos(p.id);
  if (!demos.length) return '';
  const IC = { book: '📘', video: '🎬', test: '📝' }, ACT = { book: 'Read free', video: 'Watch free', test: 'Try free' };
  return `<h2 id="demo">Try a free demo</h2><div class="card" style="border:2px solid #C4F56B">${demos.map(x => `<div class="lockrow"><span style="font-size:22px">${IC[x.type]}</span>
    <div class="t"><b>${esc(x.title)}</b><span class="small muted">${x.type === 'book' ? `${x.pages} pages` : x.type === 'test' ? `${x.questions} questions · ${x.duration_min} min` : 'Class'}</span></div>
    <a class="btn small green" href="${esc(demoUrl(x, p))}">${ACT[x.type]} ▶</a></div>`).join('')}
    <div class="small muted" style="margin-top:6px">Free: log in or sign up with your email to open it.</div></div>`;
}
// "Course plan" on the buying page: chapters (and sub-chapters) with their books, classes and mocks, in order.
// Draft (unpublished) tests are left out. No "uploaded soon" here (that is said once, in the price box).
function coursePlanHtml(p) {
  const IC = { book: '📘', video: '🎬', test: '📝' }, KN = { book: 'Book', video: 'Class', test: 'Mock test' };
  const shown = x => x.type !== 'test' || x.published;
  const prune = list => list.filter(n => n.kind === 'section' || shown(n)).map(n => n.kind === 'section' ? { ...n, children: prune(n.children) } : n);
  const tree = prune(store.courseTree(p.id));
  const flat = l => l.flatMap(n => n.kind === 'section' ? flat(n.children) : [n]);
  const chapters = tree.filter(n => n.kind === 'section').length;
  if (!chapters && flat(tree).length < 2) return '';
  const item = x => `<li style="margin:6px 0">${IC[x.type]} ${esc(x.title)} <span class="small muted">· ${KN[x.type]}${x.type === 'book' && x.pages ? `, ${x.pages} pages` : x.type === 'test' ? `, ${x.questions} questions` : ''}</span>${x.demo && (x.type !== 'video' || x.status === 'ready') ? ` <a class="pill free" href="${esc(demoUrl(x, p))}">▶ Try free</a>` : ''}</li>`;
  const count = l => { const f = flat(l), n = t => f.filter(x => x.type === t).length, w = (k, a, b) => k ? `${k} ${k === 1 ? a : b}` : '';
    return [w(n('video'), 'class', 'classes'), w(n('book'), 'book', 'books'), w(n('test'), 'mock test', 'mock tests')].filter(Boolean).join(' · '); };
  const list = l => {
    let html = '', open = false;
    for (const n of l) {
      if (n.kind !== 'section') { if (!open) { html += '<ol style="margin:0;padding-left:22px">'; open = true; } html += item(n); continue; }
      if (open) { html += '</ol>'; open = false; }
      html += `<div class="subchap"><div class="subchap-h"><b>${esc(n.no)} ${esc(n.title)}</b><span class="small muted">${count(n.children)}</span></div>${list(n.children)}</div>`;
    }
    return html + (open ? '</ol>' : '');
  };
  if (!chapters) return `<h2>Course plan</h2><div class="card">${list(tree)}<div class="small muted" style="margin-top:8px">Study in this order: each step builds on the one before.</div></div>`;
  const loose = [];
  let body = '';
  const flush = () => { if (loose.length) body += `<div class="card" style="margin-bottom:10px">${list(loose.splice(0))}</div>`; };
  for (const n of tree) {
    if (n.kind !== 'section') { loose.push(n); continue; }
    flush();
    body += `<details class="chap"><summary><span class="chap-no">Chapter ${esc(n.no)}</span><b>${esc(n.title)}</b><span class="small muted">${count(n.children)}</span></summary>${n.children.length ? `<div class="chap-body">${list(n.children)}</div>` : ''}</details>`;
  }
  flush();
  return `<h2>Course plan</h2><div class="small muted" style="margin:-4px 0 10px">${chapters} chapter${chapters === 1 ? '' : 's'}. Study them in this order: each step builds on the one before.</div>${body}`;
}
function readinessNote(p) {
  const r = readiness(p);
  if (!r.pendingBooks && !r.emptyUnits && !r.emptyChapters) return '';
  const tail = 'appear in your account automatically as soon as they are uploaded. You do not pay again.';
  if (!r.emptyUnits && !r.emptyChapters && r.pendingBooks === 1 && !r.books && !r.classes)
    return '<div class="ready-note"><b>📅 This book is being prepared.</b> It appears in My Books automatically as soon as it is uploaded. You do not pay again.</div>';
  const now = [r.books ? `${r.books} book${r.books > 1 ? 's' : ''}` : '', r.classes ? `${r.classes} class${r.classes > 1 ? 'es' : ''}` : ''].filter(Boolean).join(' and ');
  const later = [r.emptyChapters ? `${r.emptyChapters} chapter${r.emptyChapters > 1 ? 's' : ''}` : '', r.emptyUnits ? 'classes' : '', r.pendingBooks ? `${r.pendingBooks} book${r.pendingBooks > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and ');
  return `<div class="ready-note"><b>📅 ${now ? 'Ready now: ' + esc(now) + '.' : 'Being prepared.'}</b> Still being uploaded: ${esc(later)}. They ${tail}</div>`;
}
const UNIT_NAMES = () => Object.fromEntries(db.prepare("SELECT unit_no, title FROM products WHERE kind='unit'").all().map(u => [u.unit_no, u.title.replace(/^Unit \d+ Class Pack: /, '')]));

function priceHtml(pp, { big = false, from = false } = {}) {
  if (pp.owned) return '<div class="prices"><span class="pill free">✓ You own this</span></div>';
  const save = pp.mrp - pp.pay;
  return `<div class="prices">${from ? '<span class="from">from</span>' : ''}<b${big ? ' style="font-size:32px"' : ''}>${rp(pp.pay)}</b>${pp.mrp > pp.pay ? `<s>${rp(pp.mrp)}</s><span class="save">Save ${rp(save)}</span>` : ''}
    ${pp.credit ? `<span class="credit">Upgrade price: you already paid ${rp(pp.credit)} for items inside this pack</span>` : ''}</div>`;
}
function buyButtons(pp, { full = false } = {}) {
  if (pp.owned) return '<a class="btn green" href="/dashboard">Open in my dashboard</a>';
  return `<button class="btn buy${full ? ' big block' : ''}" data-buy="${esc(pp.slug)}">${pp.kind === 'batch' || pp.kind === 'unit' ? 'Enrol now' : 'Buy now'}</button>
    <button class="btn ghost${full ? ' block' : ''}" data-add="${esc(pp.slug)}">Add to cart</button>`;
}
const KLABEL = { batch: 'Complete course', unit: 'Unit class pack', materials: 'Study materials', chapter_set: 'Chapter set', book: 'Subject book', pyq: 'PYQ books', pyq_combo: 'PYQ combo', mock: 'Mock tests', test_series: 'Mock test series' };
function productCard(pp, p, { from = false } = {}) {
  return `<div class="pcard lift reveal" style="--c:${esc(p.color || '#2B1745')}">${p.badge ? `<span class="badge">${esc(p.badge)}</span>` : ''}
    ${p.cover_image ? `<a href="${pp.url}" class="product-cover-link">${cover(p)}</a>` : ''}<a class="top" href="${pp.url}" style="text-decoration:none"><div class="k">${esc(KLABEL[p.kind] || '')}</div><h3>${esc(p.title)}</h3></a>
    <div class="bd"><div class="tag">${esc(p.tagline || '')}</div>${p.features_md ? `<ul class="ticks">${lines(p.features_md).slice(0, 4).map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
    ${priceHtml(pp, { from })}<div class="acts"><a class="btn ghost small" href="${pp.url}">Details</a>${pp.owned ? '' : `<button class="btn buy small" data-buy="${esc(p.slug)}">${p.kind === 'unit' || p.kind === 'batch' ? 'Enrol' : 'Buy now'}</button><button class="btn small lime" data-add="${esc(p.slug)}" title="Add to cart">+ Cart</button>`}</div></div></div>`;
}
function cover(p) {
  if (p.cover_image) return `<img class="product-cover" src="/media/c/${esc(p.cover_image)}" alt="${esc(p.title)} cover" loading="lazy">`;
  const ch = p.chapter || (p.kind === 'pyq' || p.kind === 'pyq_combo' ? 'PYQ series' : KLABEL[p.kind] || '');
  return `<div class="bookcover" style="--c:${esc(p.color || '#1E9E6A')}"><div class="ch">${esc(ch)}</div><div class="t">${esc(p.title.replace(/^Chapter \d+( · Vol \d+)?: /, ''))}</div><div class="fc"><img src="/fc_logo.png" alt="">FOOD CATALYSTS</div></div>`;
}
function bookCard(pp, p) {
  const st = statsOf(p.stats).slice(0, 2).map(([n, l]) => `${esc(n)} ${esc(l)}`).join(' · ');
  return `<div class="pcard lift reveal" style="--c:${esc(p.color || '#1E9E6A')}"><a href="${pp.url}" style="padding:16px 16px 0;display:block;text-decoration:none">${cover(p)}</a>
    <div class="bd"><a href="${pp.url}" style="text-decoration:none"><b style="font:600 15px var(--head);color:var(--purple)">${esc(p.title)}</b></a><div class="small muted">${st}</div>${priceHtml(pp)}
    <div class="acts">${pp.owned ? '<a class="btn small green" href="/library">Read</a>' : `<button class="btn buy small" data-buy="${esc(p.slug)}">Buy now</button><button class="btn small lime" data-add="${esc(p.slug)}">+ Cart</button>`}</div></div></div>`;
}
function countdownHtml() {
  const eb = earlyBird();
  return eb ? `<div class="cdlabel">${esc(getSetting('early_bird_text'))}</div><div class="countdown" data-ends="${eb}"><span>--<small>DAYS</small></span><span>--<small>HRS</small></span><span>--<small>MIN</small></span><span>--<small>SEC</small></span></div>` : '';
}
const FEATURE_ICONS = {
  syllabus: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M12 9h6M12 13h6M12 17h4"/>',
  colours: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18"/><circle cx="7.5" cy="7.5" r="1"/><circle cx="16.5" cy="16.5" r="1"/>',
  sources: '<path d="M10 7H7a4 4 0 0 0 0 8h3m4-8h3a4 4 0 0 1 0 8h-3M8 11h8"/>',
  papers: '<path d="M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7"/><path d="m10 19 1.5 1.5L14 18"/>',
  practice: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="m15 18 2 2 4-5"/>',
  visual: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m6 16 4-5 3 3 2-2 3 4M7 8h2"/>',
};
const FEATURES = [
  ['syllabus', '#efe9f7', 'Syllabus-mapped', 'Each book follows the official syllabus, with a contents map and a quick guide to where each topic appears.'],
  ['colours', '#fff3dc', 'Colour-coded learning', 'Spot key facts, exam traps, memory cues and PYQs at a glance.'],
  ['sources', '#e6f0fb', 'Source-linked', 'Trace important facts to textbooks, FSSAI manuals, Acts, Rules and Regulations.'],
  ['papers', '#e3f6ec', 'PYQs beside the topic', 'Practice real previous-year questions next to the concept, with answers and explanations.'],
  ['practice', '#fde4e2', '3-part practice bank', 'Review PYQs, checked textbook MCQs and original Food Catalysts questions after each topic.'],
  ['visual', '#f3f9e3', 'Visual, not dense', 'Use comparison tables, diagrams and timelines to revise faster and understand more.'],
];
const featureGrid = () => `<div class="feat">${FEATURES.map(([ic, c, h, t]) => `<div class="f reveal" style="--c:${c}"><div class="ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${FEATURE_ICONS[ic]}</svg></div><h3>${h}</h3><p>${t}</p></div>`).join('')}</div>`;

function faqList() {
  const v = getSetting('validity_text'), lr = getSetting('live_or_recorded'), fmt = getSetting('material_format');
  return [
    ['Can I buy only the video classes?', 'No. Video classes come only with Catalyst Batch 1, together with all the books and mock tests, because every class follows the book and is checked with a mock. You can buy the books and the mock test series on their own.'],
    ['Can I buy one mock test?', 'No. Mock tests are sold only as the Complete Mock Test Series: topic-wise, chapter-wise, full-portion and PYQ mocks together.'],
    ['Are classes live or recorded?', lr],
    ['How long can I access?', `Access is valid for ${v}. Your dashboard shows the exact "Valid till" date for everything you buy.`],
    ['Will I get printed books?', `${fmt}. Printed books are not sold yet.`],
    ['Is it useful for FSSAI CFSO / TO?', 'Yes. The syllabus overlaps heavily, and the PYQ books cover 57 FSSAI and state papers.'],
    ['I bought one book; can I upgrade?', 'Yes. The amount you already paid is deducted when you upgrade to a bigger pack.'],
    ['How do I pay?', "UPI, debit/credit card, net banking or wallet through Razorpay's secure payment window."],
    ['Payment failed but money was deducted?', 'Write to us with the payment ID. Such amounts are normally reversed automatically by the bank.'],
    ['Can I share my login?', 'No. Accounts are personal. Log out before signing in on another device; only one device can be signed in at a time.'],
  ];
}
const faqHtml = list => `<div class="faq">${list.map(([q, a]) => `<details class="reveal"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>`;
const faqLd = list => ({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: list.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
function productLd(p, pp, url) {
  return { '@context': 'https://schema.org', '@type': ['batch', 'unit'].includes(p.kind) ? 'Course' : 'Product', name: p.title, description: p.tagline || '',
    ...(['batch', 'unit'].includes(p.kind) ? { provider: { '@type': 'Organization', name: cfg.SITE_NAME, sameAs: abs('/') }, hasCourseInstance: { '@type': 'CourseInstance', courseMode: 'Online' } } : { brand: { '@type': 'Brand', name: cfg.SITE_NAME } }),
    offers: { '@type': 'Offer', price: (pp.price / 100).toFixed(2), priceCurrency: 'INR', availability: 'https://schema.org/InStock', url: abs(url), category: 'Paid' } };
}
function syllabusAccordion(open = false, { link = true } = {}) {
  const plan = classPlan(), names = UNIT_NAMES();
  return `<div class="acc">${Object.keys(plan).sort((a, b) => a - b).map(n => `<details${open && n === '1' ? ' open' : ''}><summary><span class="n">${n}</span>${esc(names[n] || 'Unit ' + n)}${plan[n].count ? `<span class="c">${esc(plan[n].count)} class${plan[n].count === '1' ? '' : 'es'}</span>` : '<span class="c"></span>'}</summary>
    <div class="body"><ol>${plan[n].classes.map(c => `<li>${esc(c.title)}${c.free ? ' <a class="pill free" href="/demo-classes">▶ Free preview</a>' : ''}</li>`).join('')}</ol>
    ${link && (store.bySlug('unit-' + n) || {}).active ? `<div style="margin-top:10px"><a class="small" href="/p/unit-${n}">Unit ${n} Class Pack →</a></div>` : ''}</div></details>`).join('')}</div>`;
}
const numbersHtml = () => {
  const parts = getSetting('numbers').split('|');
  const pairs = []; for (let i = 0; i + 1 < parts.length; i += 2) pairs.push([parts[i], parts[i + 1]]);
  return `<div class="numbers"><div class="row">${pairs.map(([n, l]) => `<div><b data-count="${esc(n)}">${esc(n)}</b><span>${esc(l)}</span></div>`).join('')}</div></div>`;
};
function ytFirstDemo() {
  const d = db.prepare("SELECT url,title FROM links WHERE category='demo' ORDER BY ord,id LIMIT 1").get();
  if (!d) return null;
  try { const u = new URL(d.url); const id = u.searchParams.get('v') || (/youtu\.be$/.test(u.hostname) ? u.pathname.slice(1) : null); return id ? { src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}`, title: d.title } : null; } catch (_) { return null; }
}

function facultyList() {
  return lines(getSetting('faculty')).map(l => { const [name, role = '', info = ''] = l.split('|').map(x => x.trim()); return { name, role, info }; }).filter(f => f.name);
}
const initials = n => n.replace(/\(.*?\)/g, '').trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
function facultyHtml({ disclaimer = true } = {}) {
  const fs = facultyList();
  return `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(250px,1fr))">${fs.map(f => `<div class="card lift reveal" style="display:flex;gap:14px;align-items:flex-start">
      <div aria-hidden="true" style="flex:none;width:56px;height:56px;border-radius:16px;background:${f.role.toLowerCase().includes('handler') ? 'var(--lime)' : 'var(--cream)'};display:flex;align-items:center;justify-content:center;font:800 20px var(--head);color:var(--purple)">${esc(initials(f.name))}</div>
      <div><span class="pill ${f.role.toLowerCase().includes('handler') ? 'lime' : ''}">${esc(f.role)}</span><h3 style="margin:6px 0 4px;font-size:17px">${esc(f.name)}</h3><div class="small muted">${esc(f.info)}</div></div></div>`).join('')}</div>
    ${getSetting('faculty_more') ? `<p style="margin:14px 0 0">➕ ${esc(getSetting('faculty_more'))}</p>` : ''}
    ${disclaimer ? `<p class="small muted" style="margin-top:10px">${esc(getSetting('faculty_disclaimer'))} <a href="/legal/disclaimer">Full disclaimer</a>.</p>` : ''}`;
}

// ---------------------------------------------------------------- home (brief 9.1)
r.get('/', (req, res) => {
  const ctx = ctxFor(req);
  const get = s => { const p = store.bySlug(s); return p && p.active ? [store.publicProduct(p, uid(req), ctx), p] : null; };
  const batch = get('catalyst-batch-1');
  const minOf = kinds => { const ps = db.prepare(`SELECT * FROM products WHERE active=1 AND kind IN (${kinds.map(() => '?').join(',')})`).all(...kinds); return ps.length ? Math.min(...ps.map(p => p.price_paise)) : 0; };
  const four = [
    ['Catalyst Batch 1', 'Video classes + all books + all mocks: the complete course', '/catalyst-batch-1', batch ? batch[0].pay : 0, '#2B1745', '🎓'],
    ['Study Materials', 'Book Module (Ch 1–10 + PYQ), PYQ books, FSS Act, Regulations, FSSAI', '/materials', minOf(['book', 'pyq', 'pyq_combo', 'chapter_set', 'materials']), '#1E9E6A', '📘'],
    ['Mock Tests', 'Topic, chapter, full-portion and PYQ mocks in one series', '/mock-tests', minOf(['mock', 'test_series']), '#F2A33A', '📝'],
    ['Video Classes', 'Chapters 1–10, only inside Catalyst Batch 1', '/video-classes', 0, '#2F6FB3', '🎬'],
  ];
  const title = getSetting('home_title');
  const t2 = esc(title).replace(/(serving Food Safety Officers?)/i, '<em>$1</em>');
  const yt = ytFirstDemo();
  const faq = faqList().slice(0, 5);
  const body = `<section class="shero"><div class="blob1"></div><div class="blob2"></div><div class="in">
    <div><span class="eyebrow">🎓 Catalyst Batch 1 · TN MRB FSO 2027</span><h1>${t2.includes('<em>') ? t2 : esc(title)}</h1><p class="sub">${esc(getSetting('home_sub'))}</p>
      <div class="ctas"><a class="btn buy big" href="/catalyst-batch-1">Join Catalyst Batch 1</a><a class="btn lime big" href="/free">▶ Watch free demo</a></div>
      <div class="meta"><span>📅 Batch starts: <b>${esc(getSetting('batch_start'))}</b></span><span>👥 Guest lectures by serving Food Safety Officers</span></div></div>
    ${batch ? `<div class="heropanel"><img class="logo" src="/fc_logo.png" alt="Food Catalysts" width="96" height="96"><div class="ttl">Catalyst Batch 1<small>Complete course · Units 1–10</small></div>
      ${batch[0].owned ? '<div style="text-align:center;margin:14px 0"><span class="pill free">✓ You are enrolled</span></div>' : `<div class="pr"><s>${rp(batch[0].mrp)}</s><b>${rp(batch[0].pay)}</b></div>`}
      ${countdownHtml()}<ul>${lines(batch[1].features_md).slice(0, 5).map(f => `<li>${esc(f)}</li>`).join('')}</ul>
      ${batch[0].owned ? '<a class="btn lime block" href="/dashboard">Go to my dashboard</a>' : `<button class="btn buy block big" data-buy="catalyst-batch-1">Enrol now</button>`}</div>` : ''}
  </div></section>
  ${batchHiddenNote(req) ? `<div class="wrap">${batchHiddenNote(req)}</div>` : ''}
  ${numbersHtml()}
  <section class="section"><div class="head"><div><div class="kicker">What we offer</div><h2>Everything for the FSO exam, <span class="uline">in one place</span></h2></div></div>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(250px,1fr))">${four.map(([t, d, u, p, c, ic]) => `<a class="pcard lift reveal" href="${u}" style="--c:${c}"><div class="top"><div class="ico">${ic}</div><h3>${t}</h3></div>
      <div class="bd"><div class="tag">${d}</div><div class="prices">${p ? `<span class="from">from</span><b>${rp(p)}</b>` : ''}</div><span class="btn small" style="margin-top:auto">Explore →</span></div></a>`).join('')}</div></section>
  <section class="section"><div class="head"><div><div class="kicker">Why Food Catalysts</div><h2>Notes that think like the exam</h2><p>Colour-coded, source-linked, with every PYQ beside its topic.</p></div><a class="btn ghost" href="/p/book-module#look">See sample pages</a></div>${featureGrid()}</section>
  <section class="section"><div class="head"><div><div class="kicker">Syllabus</div><h2>10 units, taught in the most logical order</h2><p>Topics that repeat across units are taught once and cross-linked.</p></div><a class="btn ghost" href="/syllabus">Full syllabus</a></div>${syllabusAccordion()}</section>
  <section class="section"><div class="tgband reveal"><div class="ico"><img class="telegram-icon" src="/icons/telegram.svg?v=2" alt="" width="20" height="20" loading="lazy"></div><div style="flex:1;min-width:240px"><h2>Free 30-day quiz challenge on Telegram</h2><p>30 MCQs every day at ${esc(cfg.QUIZ_TIME)}, with explanation videos. For TNFSO, FSSAI CFSO and TO 2027.</p></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><a class="btn lime" href="${esc(cfg.TELEGRAM_URL)}" target="_blank" rel="noopener">Join Telegram</a><a class="btn ghost" href="/free-quiz">Quiz materials</a></div></div></section>
  <section class="section"><div class="head"><div><div class="kicker">Faculty</div><h2>Course handler and guest lecturers</h2><p>Learn from people who cleared the exam and work in food safety.</p></div><a class="btn ghost" href="/about">About Food Catalysts</a></div>
    ${facultyHtml()}
    ${yt ? `<div class="yt" style="max-width:560px;margin:16px 0 0"><iframe src="${esc(yt.src)}" title="${esc(yt.title)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe></div>` : ''}</section>
  <section class="section"><div class="head"><div><div class="kicker">FAQ</div><h2>Questions students ask</h2></div><a class="btn ghost" href="/faq">All questions</a></div>${faqHtml(faq)}</section>`;
  res.send(layout({ req, title: 'TN MRB FSO 2027 Coaching: Classes, Books, PYQ & Mock Tests | Food Catalysts', description: `${getSetting('home_title')} ${getSetting('home_sub')}`, path: '/', body, active: '/',
    jsonld: [orgLd(), { '@context': 'https://schema.org', '@type': 'WebSite', name: cfg.SITE_NAME, url: abs('/') }, faqLd(faq), ...(batch ? [productLd(batch[1], batch[0], '/catalyst-batch-1')] : [])], scripts: SCRIPTS }));
});

// ---------------------------------------------------------------- Catalyst Batch 1 (brief 9.2)
r.get('/catalyst-batch-1', (req, res, next) => {
  const p = store.bySlug('catalyst-batch-1');
  // hidden (not on sale): many links point here, so send visitors to the plans page instead of a 404
  if (!p || !p.active) return res.redirect(302, '/compare');
  const ctx = ctxFor(req), pp = store.publicProduct(p, uid(req), ctx);
  const units = db.prepare("SELECT * FROM products WHERE kind='unit' AND active=1 ORDER BY unit_no").all();
  const yt = ytFirstDemo();
  const validTill = p.valid_until ? new Date(p.valid_until).toLocaleDateString('en-IN') : getSetting('validity_text');
  const faq = faqList();
  const body = `<section class="shero"><div class="blob1"></div><div class="in">
    <div><div class="crumbs" style="color:#cdbfe3"><a href="/" style="color:#cdbfe3">Home</a> › Catalyst Batch 1</div><span class="eyebrow">Complete course · TN FSO 2027</span>
      <h1>Catalyst Batch 1</h1><p class="sub">${esc(p.tagline)}. ${esc(getSetting('live_or_recorded'))}.</p>
      ${yt ? `<div class="yt" style="max-width:520px;margin:16px 0"><iframe src="${esc(yt.src)}" title="${esc(yt.title)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe></div>` : ''}
      <div class="meta"><span>📅 Starts: <b>${esc(getSetting('batch_start'))}</b></span><span>⏳ Valid: <b>${esc(validTill)}</b></span><span>📱 ${esc('Website + Android app')}</span></div>
      ${p.partner ? `<div class="meta"><span>🤝 ${esc(p.partner)}</span></div>` : ''}</div>
    <div class="heropanel" id="enrol"><img class="logo" src="/fc_logo.png" alt="" width="96" height="96"><div class="ttl">What's included</div>
      <ul>${lines(p.features_md).map(f => `<li>${esc(f)}</li>`).join('')}</ul>
      ${pp.owned ? '<a class="btn lime block" href="/dashboard">✓ Enrolled · open dashboard</a>' : `<div class="pr"><s>${rp(pp.mrp)}</s><b>${rp(pp.pay)}</b></div>${pp.credit ? `<div class="cdlabel" style="color:var(--lime)">You already paid ${rp(pp.credit)} · this is your upgrade price</div>` : ''}${countdownHtml()}
      <button class="btn buy block big" data-buy="catalyst-batch-1" style="margin-top:10px">Enrol now</button><button class="btn ghost block" data-add="catalyst-batch-1" style="margin-top:8px">Add to cart</button>`}</div>
  </div></section>
  ${numbersHtml()}
  <section class="section"><div class="head"><div><div class="kicker">What's included</div><h2>One plan. The whole exam.</h2></div></div>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(210px,1fr))">${[['🎬', `${getSetting('classes_count')} video classes`, 'Chapters 1–10, following the books. Only in this course'], ['📘', '22 subject books', 'Syllabus-mapped, colour-coded'], ['📗', 'PYQ books', 'PYQ Book Ed. 2 + Corrigendum + Explanation Vol 1–3'], ['📝', '100+ mocks', 'Topic, chapter, full-portion and PYQ mocks'], ['💬', 'Telegram doubt group', 'Private group + live doubt sessions']]
      .map(([i, t, d]) => `<div class="card lift reveal" style="text-align:center"><div style="font-size:34px">${i}</div><h3 style="margin:6px 0 4px">${t}</h3><div class="small muted">${d}</div></div>`).join('')}</div></section>
  ${(() => { const li = lookInsideHtml(p, req); return li ? `<section class="section">${li}</section>` : ''; })()}
  <section class="section">${valueBox(req, ctx, { title: 'Everything in one course, for much less' })}</section>
  <section class="section"><div class="head"><div><div class="kicker">Syllabus and classes</div><h2>Unit-by-unit class plan</h2><p>Click a unit to see its classes. Free preview classes are marked.</p></div><a class="btn ghost" href="/syllabus">Official syllabus</a></div>${syllabusAccordion(true)}</section>
  <section class="section"><div class="head"><div><div class="kicker">Schedule</div><h2>When classes happen</h2></div></div><div class="card reveal"><p style="margin-top:0"><b>Batch starts:</b> ${esc(getSetting('batch_start'))}</p><p>${esc(getSetting('schedule_text'))}</p>
    <p class="small muted" style="margin-bottom:0">Live doubt sessions run on Google Meet; recordings appear in My Classes. Reminders are posted on Telegram.</p></div></section>
  ${units.length ? `<section class="section"><div class="head"><div><div class="kicker">Prefer to go step by step?</div><h2>Buy unit-wise instead</h2><p>Each Unit Class Pack includes that unit's classes, its books and its mocks. Classes are never sold without the books.</p></div><a class="btn ghost" href="/compare">Compare plans</a></div>
    <div class="grid">${units.map(u => productCard(store.publicProduct(u, uid(req), ctx), u)).join('')}</div></section>` : ''}
  <section class="section"><div class="head"><div><div class="kicker">Faculty</div><h2>Course handler and guest lecturers</h2></div></div>${facultyHtml()}</section>
  ${p.highlights_md || p.image ? `<section class="section"><div class="head"><div><div class="kicker">Our legacy</div><h2>Our earlier achievements</h2></div></div>
    ${p.partner_logo ? `<div class="cobrand"><img src="/fc_logo.png" alt="Food Catalysts logo"><span class="x">×</span><img src="/media/${esc(p.partner_logo)}" alt="Partner logo"></div>` : ''}
    <div class="card md">${p.highlights_md ? marked.parse(p.highlights_md) : ''}${p.image ? `<img src="/media/${esc(p.image)}" alt="Our students' results" style="width:100%;border-radius:12px;margin-top:10px" loading="lazy">` : ''}</div></section>` : ''}
  <section class="section"><div class="head"><div><div class="kicker">FAQ</div><h2>Before you enrol</h2></div><a class="btn ghost" href="/legal/refund">Refund policy</a></div>${faqHtml(faq.slice(0, 6))}
    ${unfinished(getSetting('refund_days') + getSetting('refund_usage')) ? '<p class="small muted">Full refund terms are in the <a href="/legal/refund">Refund &amp; Cancellation policy</a>.</p>'
      : `<p class="small muted">Refund summary: digital products can be refunded within ${esc(getSetting('refund_days'))} days if less than ${esc(getSetting('refund_usage'))}% has been used. Full terms are in the <a href="/legal/refund">Refund &amp; Cancellation policy</a>.</p>`}</section>`;
  res.send(layout({ req, title: 'Catalyst Batch 1: Complete TN FSO 2027 Course (Classes + Books + Mocks)', description: `${p.tagline}. ${lines(p.features_md).join(', ')}.`, path: '/catalyst-batch-1', body,
    breadcrumbs: [['Catalyst Batch 1', '/catalyst-batch-1']], jsonld: [productLd(p, pp, '/catalyst-batch-1'), faqLd(faq)], scripts: SCRIPTS }));
});

// ---------------------------------------------------------------- how much the full course saves (Compare, batch page, Video Classes)
// Mocks + Book Module are real prices; the video classes are not sold alone, so their value is the
// "video_classes_value" setting (Admin → Settings → Batch and offers).
function valueParts(req, ctx) {
  const batch = store.bySlug('catalyst-batch-1');
  if (!batch || !batch.active) return null;
  const pp = s => { const p = store.bySlug(s); return p ? [p, store.publicProduct(p, uid(req), ctx)] : null; };
  const vv = Math.round(Number(String(getSetting('video_classes_value') || '').replace(/[^\d.]/g, '')) * 100) || 0;
  const parts = [
    ['🎬', 'Video classes, Chapters 1–10', vv, 'Only inside Catalyst Batch 1', null],
    ...[['📘', 'book-module'], ['📝', 'test-series']].map(([ic, s]) => { const x = pp(s); return x ? [ic, x[0].title.split(':')[0].replace(/\s*\(.*\)$/, ''), x[0].price_paise, 'Can be bought on its own', x[1].url] : null; }).filter(Boolean),
  ].filter(x => x[2] > 0);
  const total = parts.reduce((s, x) => s + x[2], 0);
  return { batch, bp: store.publicProduct(batch, uid(req), ctx), parts, total };
}
function valueBox(req, ctx, { title = 'One course instead of three' } = {}) {
  const v = valueParts(req, ctx);
  if (!v || v.parts.length < 2) return '';
  const save = v.total - v.batch.price_paise;
  return `<div class="card reveal" style="border:2px solid var(--purple);background:#fbf8ff"><h2 style="margin-top:0">${esc(title)}</h2>
    <div class="compare" style="margin:0"><table><tr><th>If bought separately</th><th style="text-align:right">Price</th></tr>
    ${v.parts.map(([ic, t, p, note, url]) => `<tr><td>${ic} ${url ? `<a href="${url}"><b>${esc(t)}</b></a>` : `<b>${esc(t)}</b>`}<div class="small muted">${esc(note)}</div></td><td style="text-align:right">${rp(p)}${url ? '' : '<div class="small muted">value</div>'}</td></tr>`).join('')}
    <tr><td><b>Total</b></td><td style="text-align:right"><s>${rp(v.total)}</s></td></tr>
    <tr class="hl"><td><b style="font:800 18px var(--head);color:var(--purple)">🎓 Catalyst Batch 1: all of it</b><div class="small">+ private Telegram doubt group and live doubt sessions</div></td>
      <td style="text-align:right"><b style="font:800 22px var(--head);color:var(--purple)">${rp(v.batch.price_paise)}</b>${save > 0 ? `<div><span class="pill free">You save ${rp(save)}</span></div>` : ''}</td></tr></table></div>
    <div style="margin-top:14px;display:flex;gap:10px;flex-wrap:wrap;align-items:center">${v.bp.owned ? '<span class="pill free">✓ You are enrolled</span>' : `<button class="btn buy big" data-buy="catalyst-batch-1">Enrol in Catalyst Batch 1</button>${v.bp.credit ? `<span class="small">You already paid ${rp(v.bp.credit)} for parts of it: you pay only ${rp(v.bp.pay)}.</span>` : ''}`}</div></div>`;
}

// ---------------------------------------------------------------- video classes: only inside Catalyst Batch 1
r.get('/units', (req, res) => res.redirect(301, '/video-classes'));
r.get('/video-classes', (req, res) => {
  const ctx = ctxFor(req);
  const v = valueParts(req, ctx);
  const body = `<div class="wrap"><div class="crumbs"><a href="/">Home</a> › Video Classes</div><div class="kicker">Video classes</div>
    <h1>Video classes for Chapters 1–10</h1>${batchHiddenNote(req)}
    <p class="muted" style="max-width:760px">Every class follows the books, chapter by chapter, with guest lectures from serving Food Safety Officers. ${esc(getSetting('live_or_recorded'))}.</p>
    <div class="card reveal" style="border:2px solid var(--purple);margin:16px 0 24px;display:flex;gap:18px;align-items:center;flex-wrap:wrap">
      <div style="font-size:44px">🎓</div><div style="flex:1;min-width:240px"><b style="font:700 18px var(--head);color:var(--purple)">Video classes come only with Catalyst Batch 1</b>
      <div class="muted">The course gives you the classes together with every book and every mock test, so you study each chapter the right way: class → book → mock.</div></div>
      ${v ? (v.bp.owned ? '<a class="btn green" href="/dashboard">✓ Enrolled · open dashboard</a>' : `<div style="text-align:right"><b style="font:800 24px var(--head);color:var(--purple)">${rp(v.bp.pay)}</b> <s class="muted">${rp(v.bp.mrp)}</s><div style="margin-top:6px"><a class="btn buy" href="/catalyst-batch-1">See Catalyst Batch 1</a></div></div>`) : ''}</div>
    <a class="btn ghost" href="/demo-classes" style="margin-bottom:10px">▶ Watch free demo classes</a>
    <h2>Classes, chapter by chapter</h2>${syllabusAccordion(true, { link: false })}
    <div style="margin-top:24px">${valueBox(req, ctx, { title: 'Why the full course is the best buy' })}</div></div>`;
  res.send(layout({ req, title: 'Video Classes for TN FSO 2027: Chapters 1–10 (in Catalyst Batch 1)', description: 'Video classes for every chapter of the TN MRB FSO syllabus, with guest lectures from serving Food Safety Officers. Available with Catalyst Batch 1, together with all books and mock tests.', path: '/video-classes', body, breadcrumbs: [['Video Classes', '/video-classes']], scripts: SCRIPTS }));
});

// The mock series is sold only whole: its page lists the four kinds of mocks inside (subject knowledge: topic,
// chapter, full portion; and PYQ mocks), with how many are on the website now, instead of sub-products.
function mockKindsHtml(p) {
  const S = [p.id, ...store.descendants(p.id)], q = S.map(() => '?').join(',');
  const series = new Set(db.prepare(`SELECT item_id FROM product_items WHERE item_type='test_series' AND product_id IN (${q})`).all(...S).map(x => x.item_id));
  const n = Object.fromEntries(db.prepare("SELECT series, COUNT(*) c FROM tests WHERE published=1 AND series IS NOT NULL GROUP BY series").all().map(x => [x.series, x.c]));
  const KINDS = [[3, 'topic', '📌', 'Topic / section-wise mocks', 'A few sections or topics of one chapter at a time'], [2, 'chapter', '📚', 'Chapter-wise mocks', 'The whole chapter, after you finish it'],
    [1, 'full', '🏁', 'Full portion mocks', 'All chapters, TN MRB exam pattern, rank among students'], [4, 'pyq', '📗', 'PYQ mocks', 'Previous FSO papers on the real exam screen']];
  const rows = KINDS.filter(k => series.has(k[0]));
  if (!rows.length) return '';
  const line = ([, s, ic, t, d]) => `<div class="line"><div class="sw" style="--c:#F2A33A;display:flex;align-items:center;justify-content:center;font-size:22px">${ic}</div><div class="t"><b>${t}</b><span class="small muted">${d}</span></div>
    <div class="pr">${n[s] ? `<span class="pill free">${n[s]} ready</span>` : ''}</div></div>`;
  const subj = rows.filter(k => k[1] !== 'pyq'), pyq = rows.filter(k => k[1] === 'pyq');
  return `<h2>Inside this series</h2><div class="card" style="padding:6px 18px">
    ${subj.length ? `<div class="kicker" style="margin:10px 0 0">Subject knowledge mocks</div>${subj.map(line).join('')}` : ''}
    ${pyq.length ? `<div class="kicker" style="margin:10px 0 0">PYQ mocks</div>${pyq.map(line).join('')}` : ''}</div>
    <div class="small muted" style="margin-top:6px">Sold only as this complete series. New mocks appear in your account automatically as they are added.</div>`;
}

// one big "featured" offer box (book module on Materials, the mock series on Mock Tests)
function featured(p, req, ctx, coverLabel, note = '') {
  if (!p || !p.active) return '';
  const pp = store.publicProduct(p, uid(req), ctx);
  return `<div class="card reveal" style="display:grid;grid-template-columns:minmax(0,180px) 1fr;gap:22px;align-items:center;border:2px solid ${esc(p.color || 'var(--green)')};margin:16px 0 24px">
    <div style="max-width:180px">${cover({ ...p, chapter: coverLabel })}</div><div><span class="pill lime">📌 ${esc(p.badge || 'Best value')}</span><h2 style="margin:8px 0">${esc(p.title)}</h2>
    <ul class="ticks">${lines(p.features_md).map(f => `<li>${esc(f)}</li>`).join('')}</ul>${note}
    <div style="margin:12px 0">${priceHtml(pp, { big: true })}</div><div style="display:flex;gap:10px;flex-wrap:wrap">${buyButtons(pp)}<a class="btn link" href="${pp.url}">Details</a></div></div></div>`;
}
const onSale = slugs => slugs.map(store.bySlug).filter(p => p && p.active);
// Only admins see this: the main course is hidden, so the pages selling it leave it out (visitors cannot buy a hidden course)
function batchHiddenNote(req) {
  const b = store.bySlug('catalyst-batch-1');
  if (!req.user || req.user.role !== 'admin' || !b || b.active) return '';
  return `<div class="card" style="border:2px solid var(--red);background:#fde4e2;margin:12px 0"><b>⚠ Only you (admin) see this: Catalyst Batch 1 is hidden, so it cannot be bought.</b>
    <div class="small" style="margin:4px 0 8px">"On sale" is not ticked for this course. Visitors do not see its column, the "You save" box or the Enrol buttons on this page.</div>
    <a class="btn small buy" href="/admin#course-${b.id}">Open the course → tick "On sale" → Save</a></div>`;
}
// books inside the Complete Book Module, priced one by one (what you would pay without the module)
function moduleSaving(req, ctx) {
  const m = store.bySlug('book-module');
  if (!m || !m.active) return '';
  const pp = store.publicProduct(m, uid(req), ctx);
  if (pp.owned) return '';
  const singles = [...store.descendants(m.id)].map(store.byId).filter(p => p && ['book', 'pyq'].includes(p.kind) && !store.children(p.id).length);
  const sum = singles.reduce((s, p) => s + p.price_paise, 0);
  return sum > pp.pay ? `<p style="margin:6px 0 0"><b>${singles.length} books one by one: <s>${rp(sum)}</s> → in this module: ${rp(pp.pay)}.</b> <span class="pill free">You save ${rp(sum - pp.pay)}</span></p>` : '';
}

// ---------------------------------------------------------------- materials store (brief 9.3; layout from 14 Dec 2026)
// Book Module on top, then four sections: PYQ books · FSS Act & Rules · FSS Regulations · FSSAI
const MATERIAL_SECTIONS = [
  ['pyq', '1. PYQ Book', 'PYQ Book – Edition 2 with its Corrigendum book (free), and the PYQ Explanation Books.', ['pyq-combo', 'pyq-book', 'pyq-expl-1', 'pyq-expl-2', 'pyq-expl-3']],
  ['fss-act', '2. FSS Act and Rules', 'Chapter 1 Part 1: the Food Safety and Standards Act 2006 and the FSS Rules 2011.', ['ch1-v1']],
  ['regulations', '3. FSS Regulations', 'Chapter 3: the Food Safety and Standards Regulations, regulation by regulation.', ['ch3-set']],
  ['fssai', '4. FSSAI: websites, recent notices and initiatives', 'Chapter 2: FSSAI, its role and functions, its websites, recent notices and initiatives.', ['ch2-v1']],
];
r.get('/materials', (req, res) => {
  const ctx = ctxFor(req);
  const sections = MATERIAL_SECTIONS.map(([id, h, d, slugs]) => [id, h, d, onSale(slugs)]).filter(s => s[3].length);
  const body = `<div class="wrap"><div class="crumbs"><a href="/">Home</a> › Study Materials</div><div class="kicker">Study materials</div>
    <h1>Notes that think like the exam</h1><p class="muted" style="max-width:720px">Colour-coded, source-linked, with every PYQ beside its topic. ${esc(getSetting('material_format'))}.</p>
    ${featured(store.bySlug('book-module'), req, ctx, 'Chapters 1–10 + PYQ', moduleSaving(req, ctx))}
    <div class="filters" style="flex-wrap:wrap;gap:6px">${sections.map(([id, h]) => `<a class="btn small ghost" style="flex:none" href="#${id}">${esc(h.replace(/^\d+\. /, ''))}</a>`).join('')}</div>
    ${sections.map(([id, h, d, ps]) => `<section id="${id}" style="scroll-margin-top:90px"><h2>${esc(h)}</h2><p class="muted" style="margin-top:-6px">${esc(d)}</p>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr))">${ps.map(p => bookCard(store.publicProduct(p, uid(req), ctx), p)).join('')}</div></section>`).join('')}
    <p class="muted" style="margin-top:22px">The other subject books (Chapters 1–10) come in the <a href="/p/book-module">Complete Book Module</a> and in <a href="/catalyst-batch-1">Catalyst Batch 1</a>.</p>
    <h2>How the PYQ Explanation Books mark each answer</h2><div class="grid reveal">
      <div class="card"><b style="color:var(--green)">✔ Key verified</b><div class="small muted">The official key is correct, with the reason.</div></div>
      <div class="card"><b style="color:var(--blue)">(i) Key accepted, read the note</b><div class="small muted">The official key is accepted, with a note on what to watch for.</div></div>
      <div class="card"><b style="color:var(--red)">⚠ Key disputed</b><div class="small muted">The official key looks wrong; the suggested answer and the source are given.</div></div>
      <div class="card"><b style="color:var(--purple)">Know More</b><div class="small muted">Facts, tables and exam traps after every answer, cross-referenced to the subject topics.</div></div></div>
    <h2>Why these books are different</h2>${featureGrid()}</div>`;
  res.send(layout({ req, title: 'FSO Study Materials & PYQ Books: Syllabus-mapped Books for TN FSO & FSSAI CFSO', description: 'Complete Book Module (Chapters 1–10 + PYQ Book + Explanations), PYQ books, FSS Act and Rules, FSS Regulations and FSSAI books for the TN MRB FSO syllabus.',
    path: '/materials', body, breadcrumbs: [['Study Materials', '/materials']], scripts: SCRIPTS }));
});

// ---------------------------------------------------------------- PYQ books now live in Materials; mock tests page
r.get('/pyq-books', (req, res) => res.redirect(301, '/materials#pyq'));

function freeMockId() {
  const t = db.prepare("SELECT id FROM tests WHERE published=1 AND free=1 AND series='chapter' ORDER BY id LIMIT 1").get()
    || db.prepare("SELECT id FROM tests WHERE published=1 AND free=1 ORDER BY CASE kind WHEN 'mock' THEN 0 WHEN 'pyq' THEN 1 ELSE 2 END, id LIMIT 1").get();
  return t && t.id;
}
r.get('/mock-tests', (req, res) => {
  const ctx = ctxFor(req);
  // mocks are sold ONLY as the Complete Mock Test Series (owner's rule, confirmed 14 Dec 2026): one buy option
  const series = store.bySlug('test-series');
  const ready = Object.fromEntries(db.prepare("SELECT series, COUNT(*) c FROM tests WHERE published=1 AND series IS NOT NULL GROUP BY series").all().map(x => [x.series, x.c]));
  const fm = freeMockId();
  const body = `<div class="wrap"><div class="crumbs"><a href="/">Home</a> › Mock Tests</div><div class="kicker">Mock test series</div><h1>Practise in the real exam pattern. Know your rank, find your weak topics, fix them.</h1>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin:6px 0 4px">${fm ? `<a class="btn buy" href="/instructions?t=${fm}">Take a free mock</a>` : ''}<a class="btn ghost" href="/papers">Free previous papers</a></div>
    ${featured(series, req, ctx, 'All mocks', '<p class="small muted" style="margin:4px 0 0">All four types of mocks in one series. Mocks are sold only as this complete series, not one by one.</p>')}
    <h2>What is inside the series</h2><div class="compare reveal"><table><tr><th>Mock type</th><th>What it covers</th><th>When to take it</th><th>Ready now</th></tr>
      <tr><td><b>📌 Topic / section-wise mock</b></td><td>A few sections or topics of one chapter (e.g. Chapter 1: FSS Act Sec 1–3, Sec 4–16 …)</td><td>Right after the class or the book topic</td><td>${ready.topic || '–'}</td></tr>
      <tr><td><b>📚 Chapter-wise mock</b></td><td>The whole chapter</td><td>After finishing a chapter</td><td>${ready.chapter || '–'}</td></tr>
      <tr><td><b>🏁 Full portion mock</b></td><td>All chapters, exam pattern</td><td>Final revision, rank among students</td><td>${ready.full || '–'}</td></tr>
      <tr><td><b>📗 PYQ mock</b></td><td>A previous FSO paper</td><td>Any time, to feel the real exam</td><td>${ready.pyq || '–'}</td></tr></table></div>
    <p class="small muted">In your account, mocks are arranged chapter by chapter: topic / section-wise mocks, then the chapter-wise mock, then full portion and PYQ mocks.</p>
    ${series && series.active ? `<p style="margin-top:14px">Want the classes and books too? <a href="/compare"><b>See how much you save with Catalyst Batch 1 →</b></a></p>` : ''}
    <h2>Mock test features</h2><div class="grid reveal"><div class="card"><h3 style="margin-top:0">While taking the test</h3><ul class="ticks"><li>Instructions page, then "I am ready, start"</li><li>Countdown timer; auto-submit at 00:00</li><li>Question palette in colours: answered, not answered, marked for review, not visited</li><li>Save &amp; next, mark for review, clear response</li><li>Works on mobile; resumes if the internet drops</li><li>Marking scheme set per test (TN MRB: ½ mark, no negative)</li></ul></div>
      <div class="card"><h3 style="margin-top:0">After submitting</h3><ul class="ticks"><li>Score, accuracy, time taken, rank and percentile</li><li>Unit-wise and topic-wise strengths and weak areas</li><li>Full solutions: answer + why + "Know more"</li><li>"Revise this topic" link to the class and book chapter</li><li>Re-attempt in practice mode</li><li>Leaderboard and progress graph</li></ul></div></div>
    <p class="small muted">TN MRB FSO pattern used for the full mocks (from published summaries; check against the latest official notification): 200 objective questions, 100 marks (½ mark each), 2 hours, English, no negative marking.</p></div>`;
  res.send(layout({ req, title: 'FSO Mock Test Series: Full Mocks, Chapter Mocks with Rank & Analysis', description: 'TN MRB FSO mock test series: topic-wise, chapter-wise and 20 full-portion mocks plus PYQ mocks, with rank, percentile, weak-area analysis and full solutions.', path: '/mock-tests', body, breadcrumbs: [['Mock Tests', '/mock-tests']], scripts: SCRIPTS }));
});

// ---------------------------------------------------------------- product detail template (book, set, unit, PYQ, mocks)
// "Look inside": real sample pages chosen in Admin → Courses → Manage → Sample material (or those of the courses
// clubbed inside), then any page images uploaded the old way. No made-up layout preview any more.
function sampleSlides(p) {
  const pages = store.courseSamples(p.id).map((s, i) => ({ img: `/sample/${p.id}/${i}.jpg`, cap: `${s.book} · page ${s.page}` }));
  const own = (p.samples || '').split(',').map(s => s.trim()).filter(Boolean).map((f, i) => ({ img: `/media/s/${f}`, cap: `Sample page ${i + 1}` }));
  return [...pages, ...own].slice(0, store.SAMPLE_MAX);
}
// the "Look inside" block (buying page and the Catalyst Batch 1 page). Visitors see nothing while a course has no
// sample yet; the admin sees how to add one.
function lookInsideHtml(p, req) {
  const slides = sampleSlides(p);
  if (!slides.length) return req.user && req.user.role === 'admin'
    ? `<h2 id="look">Look inside</h2><div class="card" style="border:2px dashed var(--amber)"><b>Only you (admin) see this:</b> no sample material yet, so visitors see no "Look inside" here.
      <div class="small" style="margin-top:6px">Admin → Courses → Manage this course → <b>Sample material</b>: choose a PDF and the pages to show (e.g. 3-5, 12).</div>
      <a class="btn small" style="margin-top:8px" href="/admin#course-${p.id}">Add sample material</a></div>` : '';
  return `<h2 id="look">Look inside: sample material</h2><div class="gallery" data-gallery>${slides.map((s, i) => `<button type="button" data-i="${i}" aria-label="${esc(s.cap)}"><img src="${esc(s.img)}" alt="${esc(s.cap)}" loading="lazy"></button>`).join('')}</div>
    <template id="slides">${slides.map(s => `<div data-cap="${esc(s.cap)}"><img src="${esc(s.img)}" alt="" style="width:100%;border-radius:10px"></div>`).join('')}</template>
    <div class="small muted" style="margin-top:6px">Real pages from the books in this course (click to enlarge). The full books open in your account after you buy.</div>`;
}
// one public sample page image: /sample/<course id>/<n>.jpg (n = position in that course's sample list)
r.get('/sample/:pid/:n.jpg', async (req, res, next) => {
  const p = store.byId(Number(req.params.pid));
  if (!p || (!p.active && !(req.user && req.user.role === 'admin'))) return next();
  const s = store.courseSamples(p.id)[Number(req.params.n)];
  if (!s) return next();
  try {
    const book = db.prepare('SELECT * FROM books WHERE id=?').get(s.book_id);
    const buf = await require('../lib/pages').samplePage(book, s.page);
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=3600' }).send(buf);
  } catch (e) { next(); }
});
r.get('/p/:slug', (req, res, next) => {
  const p = store.bySlug(req.params.slug);
  if (!p || !p.active) return next();
  if (p.kind === 'batch') return res.redirect(301, '/catalyst-batch-1');
  const ctx = ctxFor(req), pp = store.publicProduct(p, uid(req), ctx);
  const isBook = ['book', 'chapter_set', 'materials', 'pyq', 'pyq_combo'].includes(p.kind);
  const kids = store.children(p.id).map(store.byId).filter(Boolean);
  const fbt = (p.fbt || '').split(',').map(s => store.bySlug(s.trim())).filter(x => x && x.active);
  const fbtAll = [p, ...fbt];
  const fbtPP = fbtAll.map(x => store.publicProduct(x, uid(req), ctx));
  const fbtBuyable = fbtPP.filter(x => !x.owned);
  const plan = p.kind === 'unit' ? classPlan()[p.unit_no] : null;
  const upgrade = p.upgrade_to ? store.byId(p.upgrade_to) : null;
  const upPP = upgrade && upgrade.active ? store.publicProduct(upgrade, uid(req), ctx) : null;
  const slides = sampleSlides(p);
  const fm = ['mock', 'test_series'].includes(p.kind) ? freeMockId() : null;
  const section = { book: ['/materials', 'Study Materials'], chapter_set: ['/materials', 'Study Materials'], materials: ['/materials', 'Study Materials'], pyq: ['/materials#pyq', 'Study Materials'], pyq_combo: ['/materials#pyq', 'Study Materials'], mock: ['/mock-tests', 'Mock Tests'], test_series: ['/mock-tests', 'Mock Tests'], unit: ['/video-classes', 'Video Classes'] }[p.kind] || ['/', 'Home'];
  const body = `<div class="wrap"><div class="crumbs"><a href="/">Home</a> › <a href="${section[0]}">${section[1]}</a> › ${esc(p.title)}</div>
  <div class="pp"><div>
    <div style="display:flex;gap:22px;align-items:flex-start;flex-wrap:wrap">${isBook || p.cover_image ? `<div style="width:170px;flex:none">${cover(p)}</div>` : ''}
      <div style="flex:1;min-width:240px"><div class="kicker">${esc(KLABEL[p.kind] || '')}${p.chapter ? ' · ' + esc(p.chapter) : ''}</div><h1 style="margin-top:6px">${esc(p.title)}</h1><p class="muted" style="font-size:16.5px">${esc(p.tagline || '')}</p>
      <div class="statsrow">${statsOf(p.stats).map(([n, l]) => `<div><b>${esc(n)}</b><span>${esc(l || '')}</span></div>`).join('')}</div></div></div>
    ${p.features_md ? `<h2>What you get</h2><ul class="ticks">${lines(p.features_md).map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
    ${p.body_md ? `<div class="md" style="margin-top:12px">${marked.parse(p.body_md)}</div>` : ''}
    ${demoHtml(p)}
    ${coursePlanHtml(p)}
    ${plan ? `<h2>Classes in this unit</h2><div class="card"><ol style="margin:0">${plan.classes.map(c => `<li style="margin:5px 0">${esc(c.title)}${c.free ? ' <a class="pill free" href="/demo-classes">▶ Free preview</a>' : ''}</li>`).join('')}</ol><div class="small muted" style="margin-top:8px">${plan.count ? esc(plan.count) + ' classes · ' : ''}${esc(getSetting('live_or_recorded'))}</div></div>` : ''}
    ${p.kind === 'test_series' ? mockKindsHtml(p) : kids.length ? `<h2>Inside this ${p.kind === 'unit' ? 'pack (books included automatically)' : 'pack'}</h2><div class="card" style="padding:6px 18px">${kids.map(k => { const kp = store.publicProduct(k, uid(req), ctx); return `<div class="line"><div class="sw" style="--c:${esc(k.color || '#2B1745')}"></div><div class="t"><a href="${kp.url}" style="text-decoration:none"><b>${esc(k.title)}</b></a><span class="small muted">${esc(k.tagline || '')}</span></div><div class="pr">${kp.owned ? '<span class="pill free">Owned</span>' : `<s>${rp(kp.price)}</s>`}</div></div>`; }).join('')}</div>` : ''}
    ${isBook || slides.length ? lookInsideHtml(p, req) : ''}
    ${isBook && p.kind !== 'pyq_combo' ? `<h2>Colour code used in every book</h2><div class="legendc"><div style="background:var(--green)">Green · Remember</div><div style="background:var(--amber)">Amber · Exam trap</div><div style="background:var(--purple)">Purple · Memory code</div><div style="background:var(--blue)">Blue · PYQ corner / links</div></div>` : ''}
    ${fbtAll.length > 1 && fbtBuyable.length > 1 ? `<h2>Frequently bought together</h2><div class="card"><div class="fbt">${fbtAll.map((x, i) => `${i ? '<span class="plus">+</span>' : ''}<div class="it"><b>${esc(x.title)}</b>${fbtPP[i].owned ? '<span class="pill free">Owned</span>' : `<span class="small">${rp(fbtPP[i].pay)} <s class="muted">${rp(fbtPP[i].mrp)}</s></span>`}</div>`).join('')}</div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-top:14px"><div><b style="font:800 20px var(--head);color:var(--purple)">${rp(fbtBuyable.reduce((s, x) => s + x.pay, 0))}</b> <span class="save pill free">Save ${rp(fbtBuyable.reduce((s, x) => s + x.mrp - x.pay, 0))}</span></div>
      <button class="btn buy" data-addall="${esc(fbtBuyable.map(x => x.slug).join(','))}">Add all ${fbtBuyable.length} to cart</button></div></div>` : ''}
    ${fm ? `<h2>Try before you buy</h2><div class="card"><p style="margin-top:0">Take a free mock on the real exam screen. You will see your score, rank and solutions.</p><a class="btn" href="/instructions?t=${fm}">Take a free mock</a></div>` : ''}
  </div>
  <aside class="buybox"><div class="card"><div class="kicker" style="color:var(--purple)">${pp.owned ? 'In your account' : 'Price'}</div>${priceHtml(pp, { big: true })}
    <div style="display:grid;gap:8px;margin-top:14px">${buyButtons(pp, { full: true })}</div>
    <ul class="ticks small" style="margin-top:14px"><li>Validity: ${esc(p.valid_until ? 'till ' + new Date(p.valid_until).toLocaleDateString('en-IN') : getSetting('validity_text'))}</li><li>${esc(['mock', 'test_series'].includes(p.kind) ? 'Online CBT tests on website and app' : getSetting('material_format'))}</li><li>Pay by UPI, card, net banking or wallet</li></ul>
    ${p.kind === 'unit' ? '<div class="small muted">Classes always come with their books. They are never sold alone.</div>' : ''}
    ${pp.owned ? '' : readinessNote(p)}</div>
    ${upPP && !upPP.owned && !pp.owned ? `<div class="card" style="margin-top:14px;background:#f6f1fb;border-color:#e2d6f2"><div class="kicker">Better value</div><b style="font:700 16px var(--head);color:var(--purple)">${esc(upgrade.title)}</b>
      <div class="small muted" style="margin:4px 0 8px">${esc(upgrade.tagline || '')}</div><div>Only <b>${rp(Math.max(0, upPP.pay - pp.pay))}</b> more</div><a class="btn small" style="margin-top:8px" href="${upPP.url}">See ${esc(upgrade.title.split(':')[0].split('(')[0].trim())}</a></div>` : ''}
  </aside></div></div>
  <div class="lightbox" id="lightbox" role="dialog" aria-modal="true"><button class="x" type="button" aria-label="Close">✕</button><button class="nav prev" type="button" aria-label="Previous">‹</button><div class="stage"><div class="slot"></div><div class="cap"></div></div><button class="nav next" type="button" aria-label="Next">›</button></div>`;
  res.send(layout({ req, title: `${p.title} | ${section[1]}`, description: `${p.title}: ${p.tagline || ''}. ${lines(p.features_md).slice(0, 3).join('. ')}`.slice(0, 300), path: `/p/${p.slug}`, body,
    breadcrumbs: [[section[1], section[0]], [p.title, `/p/${p.slug}`]], jsonld: [productLd(p, pp, `/p/${p.slug}`)], scripts: SCRIPTS }));
});

// ---------------------------------------------------------------- compare plans
r.get('/compare', (req, res) => {
  const ctx = ctxFor(req);
  // columns: the full course first, then the three bundles it is made of
  const batch = store.bySlug('catalyst-batch-1'), books = store.bySlug('book-module'), mocks = store.bySlug('test-series');
  const vv = Math.round(Number(String(getSetting('video_classes_value') || '').replace(/[^\d.]/g, '')) * 100) || 0;
  const cols = [
    batch && batch.active ? { p: batch, name: 'Catalyst Batch 1', v: { classes: 'Chapters 1–10', books: 'All 26', mocks: 'All 4 kinds', group: true } } : null,
    { video: true, name: 'Video classes', v: { classes: 'Chapters 1–10', books: false, mocks: false, group: false } },
    books && books.active ? { p: books, name: 'Complete Book Module', v: { classes: false, books: 'All 26', mocks: false, group: false } } : null,
    mocks && mocks.active ? { p: mocks, name: 'Complete Mock Test Series', v: { classes: false, books: false, mocks: 'All 4 kinds', group: false } } : null,
  ].filter(Boolean);
  const cell = v => (v === false ? '<span class="no">—</span>' : v === true ? '<span class="yes">✓</span>' : `<span class="yes">✓</span> ${esc(v)}`);
  const rows = [['🎬 Video classes', 'classes'], ['📘 Subject books + PYQ Book + Corrigendum + Explanation Vol 1–3', 'books'], ['📝 Mock tests (topic, chapter, full-portion, PYQ)', 'mocks'], ['💬 Telegram doubt group + live doubt sessions', 'group']];
  const hl = c => (c.p && c.p.kind === 'batch' ? 'hl' : '');
  const price = c => {
    if (c.video) return `<span class="small muted">Not sold alone</span>${vv ? `<br><span class="small">worth ${rp(vv)}</span>` : ''}`;
    const pp = store.publicProduct(c.p, uid(req), ctx);
    return pp.owned ? '<span class="pill free">Owned</span>' : `<b style="font:800 18px var(--head)">${rp(pp.pay)}</b><br><s class="muted small">${rp(pp.mrp)}</s>`;
  };
  const btn = c => {
    if (c.video) return '<a class="btn small ghost" href="/video-classes">See classes</a>';
    const pp = store.publicProduct(c.p, uid(req), ctx);
    return pp.owned ? '' : `<button class="btn small ${hl(c) ? 'buy' : 'ghost'}" data-buy="${esc(c.p.slug)}">${hl(c) ? 'Enrol' : 'Buy'}</button>`;
  };
  const body = `<div class="wrap"><div class="crumbs"><a href="/">Home</a> › Compare plans</div><h1>Compare plans</h1><p class="muted">Catalyst Batch 1 gives you everything (classes, books and mocks) for much less than the parts. Upgrade any time and pay only the difference.</p>
    ${batchHiddenNote(req)}${valueBox(req, ctx, { title: 'Bought separately vs the full course' })}
    <h2>What each plan contains</h2><div class="compare"><table><tr><th></th>${cols.map(c => `<th class="${hl(c)}">${c.p ? `<a href="${store.productUrl(c.p)}">${esc(c.name)}</a>` : `<a href="/video-classes">${esc(c.name)}</a>`}</th>`).join('')}</tr>
    ${rows.map(([l, k]) => `<tr><td><b>${l}</b></td>${cols.map(c => `<td class="${hl(c)}">${cell(c.v[k])}</td>`).join('')}</tr>`).join('')}
    <tr><td><b>Price</b></td>${cols.map(c => `<td class="${hl(c)}">${price(c)}</td>`).join('')}</tr>
    <tr><td></td>${cols.map(c => `<td class="${hl(c)}">${btn(c)}</td>`).join('')}</tr></table></div>
    <p class="small muted">Video classes are available only inside Catalyst Batch 1. Single books (PYQ books, FSS Act and Rules, FSS Regulations, FSSAI) are in <a href="/materials">Study Materials</a>.</p></div>`;
  res.send(layout({ req, title: 'Compare Plans: Catalyst Batch 1 vs Book Module vs Mock Test Series', description: 'Compare Food Catalysts plans: Catalyst Batch 1 (video classes + all books + all mocks), the Complete Book Module and the Complete Mock Test Series.', path: '/compare', body, breadcrumbs: [['Compare plans', '/compare']], scripts: SCRIPTS }));
});

// ---------------------------------------------------------------- free resources, about, results, FAQ, contact
r.get('/free', (req, res) => {
  const fm = freeMockId();
  const cards = [
    ['🎬', 'Free demo classes', 'Watch sample classes before you join.', '/demo-classes', 'Watch demo', '/catalyst-batch-1'],
    ['📝', 'Free mock test', 'A real exam-screen test with score, rank and solutions.', fm ? `/instructions?t=${fm}` : '/papers', 'Take free mock', '/mock-tests'],
    ['📄', 'Sample pages', 'Look inside the books: colour code, exam traps, PYQ corners.', '/p/book-module#look', 'See samples', '/materials'],
    ['🧠', 'Telegram quiz materials & videos', '30 MCQs a day at 8 PM, with explanation videos.', '/free-quiz', 'Open quiz materials', '/catalyst-batch-1'],
    ['▶', 'YouTube classes', 'Free series on the Food Catalysts channel.', '/youtube-classes', 'Watch on YouTube', '/catalyst-batch-1'],
    ['📋', 'Previous papers', 'Attempt free previous-year papers on the CBT screen.', '/papers', 'Browse papers', '/materials#pyq'],
  ];
  const body = `<div class="wrap"><div class="crumbs"><a href="/">Home</a> › Free resources</div><div class="kicker">Free</div><h1>Free resources</h1><p class="muted">Start free. A quick sign-up with your email saves your scores and progress.</p>
    <div class="grid">${cards.map(([i, t, d, u, b, full]) => `<div class="card lift reveal"><div style="font-size:34px">${i}</div><h3 style="margin:8px 0 4px">${t}</h3><p class="muted small" style="margin-top:0">${d}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn small" href="${u}">${b}</a><a class="btn small ghost" href="${full}">Get the full version</a></div></div>`).join('')}</div></div>`;
  res.send(layout({ req, title: 'Free FSO Resources: Demo Classes, Free Mock, Sample Pages, Daily Quiz', description: 'Free resources for TN FSO and FSSAI CFSO: demo classes, a free mock test, sample pages, the daily Telegram quiz with explanation videos, and previous papers.', path: '/free', body, active: '/free', breadcrumbs: [['Free resources', '/free']], scripts: SCRIPTS }));
});

r.get('/about', (req, res) => {
  const body = `<div class="wrap" style="max-width:1000px"><div class="crumbs"><a href="/">Home</a> › About</div><div class="kicker">About Food Catalysts</div><h1>Simplifying Safety, Igniting Knowledge</h1>
    <p style="font-size:16.5px">Food Catalysts is an exam-preparation platform for Food Safety Officer aspirants: syllabus-mapped study materials, every previous-year question explained, exam-pattern mock tests and a free daily quiz on Telegram.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="${esc(cfg.YOUTUBE_URL)}" target="_blank" rel="noopener">▶ YouTube</a><a class="btn ghost" href="${esc(cfg.TELEGRAM_URL)}" target="_blank" rel="noopener"><img class="telegram-icon" src="/icons/telegram.svg?v=2" alt="" width="20" height="20" loading="lazy"> Telegram</a></div>
    <h2>Course handler and guest lecturers</h2>${facultyHtml()}
    <h2>Why students choose Food Catalysts</h2><ul class="ticks"><li>Guest lectures by people who cleared the TN FSO exam.</li><li>The materials are syllabus-mapped, colour-coded and source-linked.</li><li>Every topic sits beside its actual previous-year questions.</li><li>Every book ends with practice banks of 100+ original MCQs per syllabus point.</li></ul>
    <h2>Who it is for</h2><p>Graduates in Food Technology, Dairy, Agriculture, Microbiology, Chemistry, Biotechnology and related fields preparing for the TN MRB Food Safety Officer exam. It is also useful for FSSAI CFSO, FSSAI Technical Officer, Food Analyst and other state FSO exams.</p>
    <div style="margin-top:18px;display:flex;gap:10px;flex-wrap:wrap"><a class="btn buy" href="/catalyst-batch-1">Join Catalyst Batch 1</a><a class="btn ghost" href="/free">Free resources</a></div></div>`;
  res.send(layout({ req, title: 'About Food Catalysts: Course Handler and Guest Lecturers', description: 'Food Catalysts is an exam-preparation platform for Food Safety Officer aspirants, with guest lectures by Tamil Nadu Food Safety Officers.', path: '/about', body, breadcrumbs: [['About', '/about']], jsonld: [orgLd()], scripts: SCRIPTS }));
});

r.get('/results', (req, res) => {
  const body = `<div class="wrap" style="max-width:900px"><div class="crumbs"><a href="/">Home</a> › Results</div><h1>Results and testimonials</h1>
    <div class="card"><p style="margin-top:0">We only publish real results and real words from students, with their permission. Results from Catalyst Batch 1 will appear here after the exam.</p>
    <p class="muted small">Selected through Food Catalysts? Tell us on Telegram so we can feature you.</p><a class="btn" href="${esc(cfg.TELEGRAM_DISCUSSION_URL)}" target="_blank" rel="noopener">Share your result on Telegram</a></div></div>`;
  res.send(layout({ req, title: 'Results and Testimonials', description: 'Real results and testimonials from Food Catalysts students.', path: '/results', body, breadcrumbs: [['Results', '/results']], scripts: SCRIPTS }));
});

r.get('/faq', (req, res) => {
  const faq = faqList();
  const body = `<div class="wrap" style="max-width:900px"><div class="crumbs"><a href="/">Home</a> › FAQ</div><h1>Frequently asked questions</h1>${faqHtml(faq)}<p>Still have a question? <a href="/contact">Contact us</a>.</p></div>`;
  res.send(layout({ req, title: 'FAQ: Classes, Books, Mock Tests, Payment and Access', description: 'Answers about Catalyst Batch 1, study materials, mock tests, payment, upgrades and access validity.', path: '/faq', body, breadcrumbs: [['FAQ', '/faq']], jsonld: [faqLd(faq)], scripts: SCRIPTS }));
});

r.get('/contact', (req, res) => {
  const wa = getSetting('whatsapp').replace(/\D/g, '');
  const body = `<div class="wrap" style="max-width:900px"><div class="crumbs"><a href="/">Home</a> › Contact</div><h1>Contact us</h1><div class="grid">
    <div class="card"><h3 style="margin-top:0">${esc(getSetting('business_name'))}</h3><p>${esc(getSetting('business_address'))}</p><p>📧 ${esc(getSetting('support_email'))}<br>📞 ${esc(getSetting('support_phone'))}<br>🕘 ${esc(getSetting('support_hours'))}</p></div>
    <div class="card"><h3 style="margin-top:0">Fastest help</h3><p>Ask on Telegram, or send us a message on WhatsApp. For payment issues, include your order number or payment ID.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="${esc(cfg.TELEGRAM_DISCUSSION_URL)}" target="_blank" rel="noopener"><img class="telegram-icon" src="/icons/telegram.svg?v=2" alt="" width="20" height="20" loading="lazy"> Telegram</a>${wa ? `<a class="btn green" href="https://wa.me/${wa}" target="_blank" rel="noopener">💬 WhatsApp</a>` : ''}</div></div></div></div>`;
  res.send(layout({ req, title: 'Contact Food Catalysts', description: 'Contact Food Catalysts: address, e-mail, phone, support hours, Telegram and WhatsApp.', path: '/contact', body, breadcrumbs: [['Contact', '/contact']], scripts: SCRIPTS }));
});

// ---------------------------------------------------------------- legal pages (templates with [placeholders])
function legalText(slug) {
  const s = k => getSetting(k);
  const biz = s('business_name'), addr = s('business_address'), mail = s('support_email');
  const T = {
    terms: ['Terms & Conditions', `This website is run by **${biz}**, ${addr}. By creating an account or buying, you agree to these terms.

## Your licence
Everything you buy (classes, books, tests and solutions) is licensed to you for **personal study only**. You may not copy, download, record, screenshot, share, resell or upload any part of it. Your name and phone number are printed on every page you view, and access logs are kept.

## Your account
- One account is for one person. Only one device can be signed in at a time. Log out before signing in on another device.
- Sharing your login, or using tools to copy content, can lead to your account being blocked without refund.

## Validity
Access is valid for ${s('validity_text')}, or until the date shown in your dashboard for each product.

## Content changes
Classes, books and tests may be updated, re-ordered or improved. Release dates may change; we will announce changes on the dashboard and Telegram.

## Payments
Payments are processed by Razorpay. Prices are in Indian Rupees${s('gst_registered') === '1' ? ', inclusive of GST' : ''}. Refunds follow the [Refund & Cancellation Policy](/legal/refund).

## Governing law
These terms are governed by the laws of India. Courts in Tamil Nadu have jurisdiction.

Contact: ${mail}`],
    privacy: ['Privacy Policy', `**${biz}** collects only what is needed to run your account and orders.

## What we collect
Your name, e-mail, state (for invoices), your purchases, your test answers and scores, and basic device information used to enforce one active device at a time and stop account sharing.

## Why
To give you access to what you bought, send receipts and invoices, show your progress and rank, and prevent misuse.

## Who we share it with
- **Razorpay**, to process payments (we never see your card or UPI PIN).
- **Email provider**, if email notices are enabled.
- We do not sell your data.

## Deleting your data
Write to ${mail} from your registered e-mail or phone to ask for your data to be deleted. Records needed for tax and accounting are kept as the law requires.

## Grievance contact
${biz}, ${addr}, ${mail}`],
    refund: ['Refund & Cancellation Policy', `## Digital products (classes, books, mock tests)
- You can ask for a refund within **${s('refund_days')} days** of purchase if you have used less than **${s('refund_usage')}%** of the product.
- Refunds go back to the original payment method within **${s('refund_process_days')} working days** after approval.
- When a refund is issued, access to that product ends.

## Upgrades
When you upgrade, the amount you already paid is deducted. A refund of an upgrade covers only the amount paid for that upgrade.

## Failed payments
If money was deducted but your order shows as failed, the amount is normally reversed automatically by your bank. Write to ${mail} with the payment ID if it is not.

## How to ask
Write to ${mail} with your order number.`],
    disclaimer: ['Disclaimer', `## Guest lecturers
${s('faculty_disclaimer')}

## Exam information
Exam patterns, syllabus, dates and cut-offs shown on this website are taken from published notifications and summaries. Always check the latest official notification of the recruiting body before applying or preparing.

## Study material
Answers and explanations are prepared carefully from standard textbooks, Acts, Rules, Regulations and FSSAI publications. Where an official answer key appears doubtful, this is marked and the reason is given. If you find an error, please tell us at ${mail}.`],
    shipping: ['Shipping / Delivery Policy', `## Digital products
Access is **instant**. After payment, everything you bought appears in your dashboard on the website and the Android app. No physical item is shipped.

## Printed books
Printed books are not sold at present. If they are added later, dispatch time, courier partner, charges and tracking will be listed here and shown at checkout.`],
  };
  return T[slug];
}
r.get('/legal/:slug', (req, res, next) => {
  if (req.params.slug === 'contact') return res.redirect(301, '/contact');
  if (req.params.slug === 'pricing') {
    const ps = db.prepare("SELECT * FROM products WHERE active=1 AND slug IS NOT NULL ORDER BY ord").all();
    const body = `<div class="wrap" style="max-width:960px"><div class="crumbs"><a href="/">Home</a> › Pricing</div><h1>Pricing</h1><p class="muted">All prices are in Indian Rupees${getSetting('gst_registered') === '1' ? ', inclusive of GST' : ''}. Offer prices may change; the price shown at checkout is final.</p>
      <div class="compare"><table><tr><th>Product</th><th>MRP</th><th>Offer price</th><th>Validity</th></tr>${ps.map(p => `<tr><td style="text-align:left"><a href="${store.productUrl(p)}">${esc(p.title)}</a></td><td><s>${rp(p.mrp_paise || p.price_paise)}</s></td><td><b>${rp(p.price_paise)}</b></td><td>${esc(p.valid_until ? 'till ' + p.valid_until : getSetting('validity_text'))}</td></tr>`).join('')}</table></div></div>`;
    return res.send(layout({ req, title: 'Pricing', description: 'Prices of all Food Catalysts courses, books and test series.', path: '/legal/pricing', body, breadcrumbs: [['Pricing', '/legal/pricing']], scripts: SCRIPTS }));
  }
  const t = legalText(req.params.slug);
  if (!t) return next();
  const custom = db.prepare("SELECT body_md FROM pages WHERE kind='legal' AND slug=? AND published=1").get(req.params.slug);
  const body = `<div class="wrap" style="max-width:860px"><div class="crumbs"><a href="/">Home</a> › ${esc(t[0])}</div><article class="card md"><h1>${esc(t[0])}</h1>${marked.parse(custom ? custom.body_md : t[1])}
    <p class="small muted">Last updated: ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</p></article></div>`;
  res.send(layout({ req, title: t[0], description: `${t[0]} of ${getSetting('business_name')}.`, path: `/legal/${req.params.slug}`, body, breadcrumbs: [[t[0], `/legal/${req.params.slug}`]], scripts: SCRIPTS }));
});
r.get('/policies', (req, res) => res.redirect(301, '/legal/terms'));

// sample images uploaded for products
r.get('/media/s/:name', (req, res, next) => {
  if (!/^[a-f0-9]{16}\.(png|jpg)$/.test(req.params.name) || !db.prepare('SELECT 1 FROM products WHERE samples LIKE ?').get(`%${req.params.name}%`)) return next();
  res.set('Cache-Control', 'public, max-age=86400').sendFile(path.join(cfg.DATA_DIR, 'public', req.params.name));
});
r.get('/media/c/:name', (req, res, next) => {
  if (!/^[a-f0-9]{24}\.webp$/.test(req.params.name) || !db.prepare('SELECT 1 FROM products WHERE cover_image=?').get(req.params.name)) return next();
  res.type('webp').set('Cache-Control', 'public, max-age=86400').sendFile(path.join(cfg.DATA_DIR, 'public', req.params.name));
});

// ---------------------------------------------------------------- invoice / receipt (printable)
r.get('/invoice/:orderNo', (req, res) => {
  if (!req.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  const o = db.prepare("SELECT * FROM orders WHERE order_no=? AND status='paid'").get(req.params.orderNo);
  if (!o || (o.user_id !== req.user.id && req.user.role !== 'admin')) return res.status(404).send('Invoice not found.');
  const items = db.prepare('SELECT * FROM order_items WHERE order_id=?').all(o.id);
  const reg = getSetting('gst_registered') === '1';
  const rate = Number(getSetting('gst_rate')) || 18;
  const intra = (o.bill_state || '') === getSetting('home_state');
  const taxable = o.amount_paise - o.gst_paise;
  const dt = new Date(o.paid_at || o.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const body = `<div class="wrap" style="max-width:820px"><div class="noprint" style="display:flex;gap:8px;margin-bottom:12px"><button class="btn" data-print>🖨 Print / Save as PDF</button><a class="btn ghost" href="/orders">← My orders</a></div>
  <div class="card" style="padding:30px"><div style="display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap"><div style="display:flex;gap:12px;align-items:center"><img src="/fc_logo.png" alt="" width="56" height="56" style="border-radius:50%;background:var(--cream)"><div><b style="font:800 20px var(--head);color:var(--purple)">${esc(getSetting('business_name'))}</b><div class="small muted">${esc(getSetting('business_address'))}<br>${esc(getSetting('support_email'))}${reg && getSetting('gstin') ? '<br>GSTIN: ' + esc(getSetting('gstin')) : ''}</div></div></div>
    <div style="text-align:right"><h2 style="margin:0">${reg ? 'Tax Invoice' : 'Payment Receipt'}</h2><div class="small">No: <b>${esc(o.invoice_no || 'INV-' + o.order_no)}</b><br>Order: ${esc(o.order_no)}<br>Date: ${dt}<br>Payment ID: ${esc(o.rp_payment_id || '')}${o.mode === 'demo' ? '<br><b style="color:var(--red)">DEMO ORDER: not a real payment</b>' : ''}</div></div></div>
  <div style="margin:18px 0"><b>Billed to:</b> ${esc(o.bill_name || '')} · ${esc(o.bill_email || '')} · ${esc(o.bill_phone || '')}<br>State: ${esc(o.bill_state || '')}</div>
  <table><tr><th>Item</th><th style="text-align:right">Price</th><th style="text-align:right">Less</th><th style="text-align:right">Amount</th></tr>
  ${items.map(i => `<tr><td>${esc(i.title)}${i.kind !== 'item' ? ` <span class="small muted">(${i.kind === 'bump' ? 'checkout offer' : 'one-time offer'})</span>` : ''}</td><td style="text-align:right">${rp(i.price_paise)}</td><td style="text-align:right">${i.credit_paise + i.special_paise + i.discount_paise ? '−' + rp(i.credit_paise + i.special_paise + i.discount_paise) : ''}</td><td style="text-align:right">${rp(i.paid_paise)}</td></tr>`).join('')}
  ${reg ? `<tr><td colspan="3" style="text-align:right">Taxable value</td><td style="text-align:right">${rp(taxable)}</td></tr>${intra ? `<tr><td colspan="3" style="text-align:right">CGST ${rate / 2}%</td><td style="text-align:right">${rp(Math.floor(o.gst_paise / 2))}</td></tr><tr><td colspan="3" style="text-align:right">SGST ${rate / 2}%</td><td style="text-align:right">${rp(Math.ceil(o.gst_paise / 2))}</td></tr>` : `<tr><td colspan="3" style="text-align:right">IGST ${rate}%</td><td style="text-align:right">${rp(o.gst_paise)}</td></tr>`}` : ''}
  <tr><th colspan="3" style="text-align:right">Total paid</th><th style="text-align:right">${rp(o.amount_paise)}</th></tr></table>
  ${o.coupon ? `<div class="small" style="margin-top:8px">Coupon used: ${esc(o.coupon)}</div>` : ''}${o.refund_status ? `<div class="small" style="margin-top:8px;color:var(--red)">Refunded: ${rp(o.refund_paise)}</div>` : ''}
  <p class="small muted" style="margin-top:20px">${reg ? 'Prices are inclusive of GST.' : 'This is a receipt; it is not a GST tax invoice.'} This is a computer-generated document and needs no signature.</p></div></div>`;
  res.send(layout({ req, title: `Invoice ${o.order_no}`, path: `/invoice/${o.order_no}`, body, noindex: true, mobilebar: false, bodyClass: 'printable', scripts: SCRIPTS }));
});

module.exports = r;
