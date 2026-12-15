// The shop: catalogue, bundles, upgrade prices, coupons, quotes, orders and access.
const { db, now, getSetting, logEvent } = require('./db');

const r100 = p => Math.round(p / 100) * 100;   // keep all discounts in whole rupees
const rupees = p => '₹' + Math.round(p / 100).toLocaleString('en-IN');
const istDate = (ts = Date.now()) => new Date(ts + 5.5 * 3600000).toISOString().slice(0, 10);
const setRaw = (k, v) => db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));
const rawSetting = k => { const r = db.prepare('SELECT value FROM settings WHERE key=?').get(k); return r ? r.value : null; };

// ---------------------------------------------------------------- catalogue
const bySlug = s => db.prepare('SELECT * FROM products WHERE slug=?').get(s);
const byId = id => db.prepare('SELECT * FROM products WHERE id=?').get(id);
const children = id => db.prepare('SELECT child_id FROM product_includes WHERE parent_id=?').all(id).map(r => r.child_id);

// ---------------------------------------------------------------- course plan (the order students follow)
// A course holds chapters (course_sections), a chapter may hold sub-chapters, and books / videos / tests can sit
// at the top or inside any chapter or sub-chapter. Items and chapters in the same place share one `ord` order.
const planErr = (msg, status = 400) => Object.assign(new Error(msg), { status });
const sectionsOf = pid => db.prepare('SELECT id,parent_id,title,note,ord FROM course_sections WHERE product_id=? ORDER BY ord, id').all(pid);
const sectionOf = (pid, sid) => (sid ? db.prepare('SELECT * FROM course_sections WHERE id=? AND product_id=?').get(Number(sid), pid) : null);
// next free place at the end of a chapter (sid) or of the top of the course (sid null)
function nextOrd(productId, sid) {
  const a = db.prepare('SELECT MAX(ord) m FROM product_items WHERE product_id=? AND section_id IS ?').get(productId, sid).m || 0;
  const b = db.prepare('SELECT MAX(ord) m FROM course_sections WHERE product_id=? AND parent_id IS ?').get(productId, sid).m || 0;
  return Math.max(a, b) + 1;
}
// add a book / video / test at the end of the course, or at the end of a chapter of that course
function addItem(productId, type, itemId, sectionId = null) {
  const s = sectionOf(productId, sectionId), sid = s ? s.id : null;
  db.prepare('INSERT OR IGNORE INTO product_items(product_id,item_type,item_id,ord,section_id) VALUES (?,?,?,?,?)').run(productId, type, itemId, nextOrd(productId, sid), sid);
}
// the books, videos and tests linked to a course, with their titles (not yet in plan order)
function itemRows(productId) {
  return db.prepare(`SELECT pi.item_type type, pi.item_id id, pi.ord, pi.section_id, pi.demo,
      CASE pi.item_type WHEN 'book' THEN b.title WHEN 'video' THEN v.title ELSE t.title END title,
      b.pages, v.status, v.free vfree, v.duration_s, t.published, t.free tfree, t.duration_min,
      (SELECT COUNT(*) FROM questions q WHERE q.test_id=t.id) questions
    FROM product_items pi
    LEFT JOIN books b ON pi.item_type='book' AND b.id=pi.item_id
    LEFT JOIN videos v ON pi.item_type='video' AND v.id=pi.item_id
    LEFT JOIN tests t ON pi.item_type='test' AND t.id=pi.item_id
    WHERE pi.product_id=? AND pi.item_type IN ('book','video','test')
      AND COALESCE(b.id, v.id, t.id) IS NOT NULL
    ORDER BY pi.ord, pi.rowid`).all(productId);
}
// the course as a tree: [{kind:'section', id, no:'2' or '2.1', title, note, children:[…]}, {kind:'item', type, id, title …}]
function courseTree(productId) {
  const secs = sectionsOf(productId);
  const nodes = new Map(secs.map(s => [s.id, { kind: 'section', id: s.id, parent_id: s.parent_id, title: s.title, note: s.note || '', ord: s.ord, children: [] }]));
  const top = [];
  const place = (parent, n) => (parent && nodes.has(parent) ? nodes.get(parent).children : top).push(n);
  for (const s of secs) place(s.parent_id, nodes.get(s.id));
  for (const x of itemRows(productId)) place(x.section_id, { kind: 'item', ...x });
  const tidy = (list, prefix) => {
    list.sort((a, b) => a.ord - b.ord);   // stable: equal places keep their saved order
    let n = 0;
    for (const x of list) if (x.kind === 'section') { x.no = prefix ? `${prefix}.${++n}` : String(++n); tidy(x.children, x.no); }
  };
  tidy(top, '');
  return top;
}
// every item in plan order (top to bottom, through chapters), each with `chapter`: e.g. "2.1 Sampling" (or '')
function courseContents(productId) {
  const out = [];
  const walk = (list, chap) => { for (const { kind, ...n } of list) kind === 'section' ? walk(n.children, `${n.no} ${n.title}`) : out.push({ ...n, chapter: chap }); };
  walk(courseTree(productId), '');
  return out;
}
// chapters and sub-chapters in order, for "put into" lists: [{id, no, title, depth, parent_id}]
function courseSections(productId) {
  const out = [];
  const walk = (list, depth) => { for (const n of list) if (n.kind === 'section') { out.push({ id: n.id, no: n.no, title: n.title, note: n.note, depth, parent_id: n.parent_id }); walk(n.children, depth + 1); } };
  walk(courseTree(productId), 0);
  return out;
}
// new chapter (parentId empty) or sub-chapter, at the end of where it goes
function addSection(productId, title, parentId = null) {
  title = String(title || '').trim().slice(0, 160);
  if (!title) throw planErr('Type a name for the chapter.');
  const parent = parentId ? sectionOf(productId, parentId) : null;
  if (parentId && !parent) throw planErr('That chapter is not in this course.', 404);
  if (parent && parent.parent_id) throw planErr('A sub-chapter cannot have its own sub-chapters. Add it to the main chapter instead.');
  const pid = parent ? parent.id : null;
  return Number(db.prepare('INSERT INTO course_sections(product_id,parent_id,title,ord) VALUES (?,?,?,?)').run(productId, pid, title, nextOrd(productId, pid)).lastInsertRowid);
}
function editSection(productId, sid, { title, note }) {
  const s = sectionOf(productId, sid);
  if (!s) throw planErr('That chapter is not in this course.', 404);
  const t = title === undefined ? s.title : String(title).trim().slice(0, 160);
  if (!t) throw planErr('Type a name for the chapter.');
  db.prepare('UPDATE course_sections SET title=?, note=? WHERE id=?').run(t, note === undefined ? s.note : (String(note).trim().slice(0, 160) || null), s.id);
}
// delete a chapter with its sub-chapters. keepItems: its books/videos/tests move up to where the chapter was
// (at the end there); otherwise they are taken out of this course (never deleted from the library).
function deleteSection(productId, sid, keepItems) {
  const s = sectionOf(productId, sid);
  if (!s) throw planErr('That chapter is not in this course (already deleted?).', 404);
  const ids = [s.id, ...db.prepare('SELECT id FROM course_sections WHERE parent_id=?').all(s.id).map(x => x.id)];
  const inside = courseContents(productId).filter(x => ids.includes(x.section_id));
  db.transaction(() => {
    if (keepItems) {
      let o = nextOrd(productId, s.parent_id);
      const mv = db.prepare('UPDATE product_items SET section_id=?, ord=? WHERE product_id=? AND item_type=? AND item_id=?');
      for (const x of inside) mv.run(s.parent_id, o++, productId, x.type, x.id);
    } else db.prepare(`DELETE FROM product_items WHERE product_id=? AND section_id IN (${ids.map(() => '?').join(',')})`).run(productId, ...ids);
    db.prepare('DELETE FROM course_sections WHERE id=?').run(s.id);   // its sub-chapters go with it
  })();
  return { title: s.title, items: inside.length, subs: ids.length - 1 };
}
// save the whole plan as arranged by the admin: tree = [{kind:'section', id, children:[…]} | {type, id}] top to bottom
function setCourseTree(productId, tree) {
  if (!Array.isArray(tree)) throw planErr('Send the course plan.');
  const known = new Set(sectionsOf(productId).map(s => s.id)), seen = new Set();
  const upS = db.prepare('UPDATE course_sections SET parent_id=?, ord=? WHERE id=? AND product_id=?');
  const upI = db.prepare('UPDATE product_items SET section_id=?, ord=? WHERE product_id=? AND item_type=? AND item_id=?');
  const walk = (list, parent, depth) => {
    if (!Array.isArray(list)) throw planErr('Send the course plan.');
    list.forEach((n, i) => {
      if (n && n.kind === 'section') {
        const id = Number(n.id);
        if (!known.has(id) || seen.has(id)) throw planErr('A chapter in the plan is not part of this course. Reload the page and try again.');
        if (depth > 1) throw planErr('A sub-chapter cannot go inside another sub-chapter.');
        seen.add(id); upS.run(parent, i + 1, id, productId); walk(n.children || [], id, depth + 1);
      } else if (n && ['book', 'video', 'test'].includes(n.type)) upI.run(parent, i + 1, productId, n.type, Number(n.id));
    });
  };
  db.transaction(() => walk(tree, null, 0))();
}
// The notes of one syllabus chapter (unit N): its volume products (kind 'book', unit_no N: "Chapter 1 · Vol 1",
// "Vol 2" …) with the PDFs mapped to each (Admin → Books "Unlocked by", or Courses → Manage). This is the ONE place
// that says which PDFs belong to a chapter: the student Library, the Chapters tab and /course all use it.
const unitNo = unit => { const m = String(unit || '').match(/(\d+)/); return m ? Number(m[1]) : null; };
function unitBooks(n) {
  if (!n) return [];
  return db.prepare("SELECT * FROM products WHERE kind='book' AND unit_no=? ORDER BY ord, id").all(n).map(p => ({
    product: p,
    books: db.prepare(`SELECT b.id, b.title, b.pages FROM product_items pi JOIN books b ON b.id=pi.item_id
      WHERE pi.product_id=? AND pi.item_type='book' ORDER BY pi.ord, b.id`).all(p.id),
  }));
}
const booksOf = pid => db.prepare(`SELECT b.id, b.title, b.pages FROM product_items pi JOIN books b ON b.id=pi.item_id
  WHERE pi.product_id=? AND pi.item_type='book' ORDER BY pi.ord, b.id`).all(pid);
// PYQ notes: PYQ Book (its Corrigendum PDF goes in the same product), Explanation Vol 1, 2, 3 … one entry per
// single PYQ product. A PDF attached to a set ("Vol 1, 2 and 3 (set)") is shown under the volume whose number its
// title carries ("Volume 2" → "Vol 2"); anything else stays under the set.
function pyqBooks() {
  const prods = db.prepare("SELECT * FROM products WHERE kind='pyq' ORDER BY ord, id").all();
  const vol = s => { const m = String(s).match(/\bvol(?:ume)?\.?\s*(\d+)/i); return m ? Number(m[1]) : null; };
  const isSet = p => children(p.id).length > 0;
  const out = prods.filter(p => !isSet(p)).map(p => ({ product: p, books: booksOf(p.id) }));
  const seen = new Set(out.flatMap(v => v.books.map(b => b.id)));
  for (const s of prods.filter(isSet)) {
    const kids = children(s.id), rest = [];
    for (const b of booksOf(s.id)) {
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      const n = vol(b.title), home = n && out.find(v => kids.includes(v.product.id) && vol(v.product.title) === n);
      if (home) home.books.push(b); else rest.push(b);
    }
    if (rest.length) out.push({ product: s, books: rest });
  }
  return out;
}
// where to buy a book product: its own page if on sale, else the cheapest on-sale course that includes it
function sellUrl(p) {
  if (p.active) return productUrl(p);
  const parents = db.prepare('SELECT p.* FROM product_includes i JOIN products p ON p.id=i.parent_id WHERE i.child_id=? AND p.active=1 ORDER BY p.price_paise').all(p.id);
  return parents.length ? productUrl(parents[0]) : '/materials';
}
// ---- sample material ("Look inside"): real pages of a PDF, chosen per course ----
const SAMPLE_MAX = 12;
// "3-5, 12, 40-41" → [3,4,5,12,40,41] (only pages that exist, at most SAMPLE_MAX)
function parsePages(s, max) {
  const out = [];
  for (const part of String(s || '').split(/[,\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) throw new Error(`"${part}" is not a page number. Write pages like 3-5, 12, 40.`);
    const a = Number(m[1]), b = Number(m[2] || m[1]);
    for (let i = Math.min(a, b); i <= Math.max(a, b) && out.length < SAMPLE_MAX; i++) if (i >= 1 && (!max || i <= max) && !out.includes(i)) out.push(i);
  }
  return out;
}
// the sample pages of one course: its own choice, else those of the courses clubbed inside it (in order),
// up to SAMPLE_MAX pages in all. Each: { product_id, book_id, page, book }
function courseSamples(productId) {
  const out = [], seen = new Set();
  // a course with its own sample stops there; one without looks inside its clubbed courses
  const visit = (pid, depth) => {
    if (seen.has(pid) || out.length >= SAMPLE_MAX || depth > 4) return;
    seen.add(pid);
    const p = byId(pid);
    const b = p && p.sample_book_id ? db.prepare('SELECT id,title,pages FROM books WHERE id=?').get(p.sample_book_id) : null;
    if (b) {
      let pages = []; try { pages = parsePages(p.sample_pages, b.pages); } catch (_) {}
      const before = out.length, cap = depth ? 3 : SAMPLE_MAX;   // a bundle shows up to 3 pages of each book inside
      for (const n of pages) if (out.length < SAMPLE_MAX && out.length - before < cap && !out.some(x => x.book_id === b.id && x.page === n)) out.push({ product_id: pid, book_id: b.id, page: n, book: b.title });
      if (out.length > before) return;
    }
    for (const r of db.prepare('SELECT i.child_id FROM product_includes i JOIN products p ON p.id=i.child_id WHERE i.parent_id=? ORDER BY p.ord, p.id').all(pid)) visit(r.child_id, depth + 1);
  };
  visit(productId, 0);
  return out;
}
// the free demos of a course and of every course clubbed inside it (ready ones only), for its buying page
function courseDemos(productId) {
  const seen = new Set(), out = [];
  for (const id of [productId, ...descendants(productId)])
    for (const x of courseContents(id)) {
      const k = x.type + ':' + x.id;
      if (!x.demo || seen.has(k) || (x.type === 'video' && x.status !== 'ready') || (x.type === 'test' && !x.published)) continue;
      seen.add(k); out.push(x);
    }
  return out;
}
// everything a buyer of this course gets, with clubbed courses counted in (each book / video / test once)
function courseTotals(productId) {
  const ids = [productId, ...descendants(productId)];
  const rows = db.prepare(`SELECT DISTINCT item_type, item_id FROM product_items WHERE product_id IN (${ids.map(() => '?').join(',')})`).all(...ids);
  const n = t => rows.filter(r => r.item_type === t).length;
  return { books: n('book'), videos: n('video'), tests: n('test'), courses: ids.length - 1, wide: [...new Set(rows.filter(r => !['book', 'video', 'test'].includes(r.item_type)).map(r => r.item_type))] };
}
// save a new order: list of {type, id} in the order wanted (older flat form; chapters are not changed)
function setCourseOrder(productId, list) {
  const up = db.prepare('UPDATE product_items SET ord=? WHERE product_id=? AND item_type=? AND item_id=?');
  db.transaction(() => { list.forEach((x, i) => up.run(i + 1, productId, String(x.type), Number(x.id))); })();
}

// every product contained in this one (recursively), not including itself
function descendants(id, seen = new Set()) {
  for (const c of children(id)) if (!seen.has(c)) { seen.add(c); descendants(c, seen); }
  return seen;
}

// products a user has access to right now, with everything inside bundles
function ownedIds(userId) {
  const direct = db.prepare(`SELECT product_id FROM entitlements WHERE user_id=? AND revoked=0 AND (expires_at IS NULL OR expires_at > ?)`).all(userId, now()).map(r => r.product_id);
  const all = new Set(direct);
  for (const id of direct) for (const d of descendants(id)) all.add(d);
  return all;
}

// how much the user has actually paid for each product (for "pay only the difference")
function paidMap(userId) {
  const m = new Map();
  for (const r of db.prepare(`SELECT oi.product_id, SUM(oi.paid_paise) s FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE o.user_id=? AND o.status='paid' AND COALESCE(o.refund_status,'')<>'refunded' GROUP BY oi.product_id`).all(userId)) m.set(r.product_id, r.s || 0);
  return m;
}

// price for this user: list price, already-paid credit, and the upgrade price
function priceFor(userId, p, ctx) {
  const out = { price: p.price_paise, mrp: p.mrp_paise || p.price_paise, credit: 0, owned: false, ownedParts: 0, partsTotal: 0 };
  if (!userId) { out.pay = out.price; return out; }
  ctx = ctx || { owned: ownedIds(userId), paid: paidMap(userId) };
  if (ctx.owned.has(p.id)) { out.owned = true; out.pay = 0; return out; }
  const desc = descendants(p.id);
  out.partsTotal = desc.size;
  for (const d of desc) {
    if (ctx.owned.has(d)) out.ownedParts++;
    out.credit += ctx.paid.get(d) || 0;
  }
  // a part that came inside a bigger pack the user owns, paid as part of that pack, is counted once via that pack
  out.credit = Math.min(out.credit, out.price);
  out.pay = out.price - out.credit;
  return out;
}

function publicProduct(p, userId, ctx) {
  const pr = priceFor(userId, p, ctx);
  return { id: p.id, slug: p.slug, kind: p.kind, title: p.title, tagline: p.tagline, badge: p.badge, color: p.color, unit_no: p.unit_no, chapter: p.chapter,
    price: pr.price, mrp: pr.mrp, credit: pr.credit, pay: pr.pay, owned: pr.owned, url: productUrl(p), buyable: !!p.buyable };
}

function productUrl(p) {
  if (!p.slug) return `/courses/${p.id}`;
  if (p.kind === 'batch') return '/catalyst-batch-1';
  return `/p/${p.slug}`;
}

// ---------------------------------------------------------------- coupons
function checkCoupon(code, userId, lines) {
  if (!code) return { ok: false };
  const c = db.prepare('SELECT * FROM coupons WHERE code=? COLLATE NOCASE').get(String(code).trim());
  const bad = msg => ({ ok: false, error: msg });
  if (!c || !c.active) return bad('This coupon code is not valid.');
  const today = istDate();
  if (c.starts && today < c.starts) return bad('This coupon is not active yet.');
  if (c.expires && today > c.expires) return bad('This coupon has expired.');
  if (c.max_uses && c.used >= c.max_uses) return bad('This coupon has been fully used.');
  if (userId && c.per_user) {
    const n = db.prepare("SELECT COUNT(*) n FROM orders WHERE user_id=? AND status='paid' AND coupon=? COLLATE NOCASE").get(userId, c.code).n;
    if (n >= c.per_user) return bad('You have already used this coupon.');
  }
  const allow = (c.products || '').split(',').map(s => s.trim()).filter(Boolean);
  const eligible = lines.filter(l => !allow.length || allow.includes(l.slug));
  const base = eligible.reduce((s, l) => s + l.net, 0);
  if (!base) return bad('This coupon does not apply to the items in your cart.');
  if (c.min_paise && base < c.min_paise) return bad(`This coupon needs an order of at least ${rupees(c.min_paise)}.`);
  let off = c.kind === 'flat' ? c.value * 100 : r100(base * c.value / 100);
  if (c.max_off_paise) off = Math.min(off, r100(c.max_off_paise));
  off = Math.min(off, base);
  return { ok: true, code: c.code, off, eligible: eligible.map(l => l.slug), label: c.kind === 'flat' ? `${rupees(c.value * 100)} off` : `${c.value}% off` };
}

// ---------------------------------------------------------------- quote (cart → priced order)
// items: [{slug, kind:'item'|'bump'|'oto'}]
function quote(userId, slugs, opts = {}) {
  const ctx = userId ? { owned: ownedIds(userId), paid: paidMap(userId) } : { owned: new Set(), paid: new Map() };
  const notes = [];
  let products = [];
  for (const s of [...new Set((slugs || []).map(String))]) {
    const p = bySlug(s);
    if (!p || !p.active || !p.buyable) { notes.push(`An item is no longer available and was removed.`); continue; }
    products.push(p);
  }
  // remove items already inside another item in the cart
  const inside = new Set();
  for (const p of products) for (const d of descendants(p.id)) inside.add(d);
  products = products.filter(p => { if (inside.has(p.id)) { notes.push(`"${p.title}" is already included in another item in your cart, so it was removed.`); return false; } return true; });
  products = products.filter(p => { if (ctx.owned.has(p.id)) { notes.push(`You already own "${p.title}".`); return false; } return true; });

  const lines = products.map(p => {
    const pr = priceFor(userId, p, ctx);
    return { slug: p.slug, product_id: p.id, title: p.title, kind: 'item', mrp: pr.mrp, price: pr.price, credit: pr.credit, special: 0, net: pr.pay, color: p.color, url: productUrl(p) };
  });

  // order bump: one low-price add-on, offered only on the checkout page
  let bump = null;
  const cartIds = new Set(products.map(p => p.id));
  for (const p of products) {
    const b = p.bump_id && byId(p.bump_id);
    if (!b || !b.active || cartIds.has(b.id) || inside.has(b.id) || ctx.owned.has(b.id)) continue;
    if ([...cartIds].some(id => descendants(id).has(b.id))) continue;
    const pr = priceFor(userId, b, ctx);
    const special = r100(pr.pay * (p.bump_pct || 40) / 100);
    bump = { slug: b.slug, product_id: b.id, title: b.title, pct: p.bump_pct || 40, mrp: pr.mrp, price: pr.price, credit: pr.credit, special, net: pr.pay - special };
    break;
  }
  if (bump && opts.bump) lines.push({ ...bump, kind: 'bump' });

  // one-time offer from the success page (price fixed by the server, valid for a short time)
  if (opts.oto) {
    const o = otoFor(userId, opts.oto);
    if (o) lines.push({ slug: o.slug, product_id: o.product_id, title: o.title, kind: 'oto', mrp: o.mrp, price: o.price, credit: o.credit, special: o.special, net: o.net });
  }

  const coupon = opts.coupon ? checkCoupon(opts.coupon, userId, lines) : null;
  const subtotal = lines.reduce((s, l) => s + l.price, 0);
  const credit = lines.reduce((s, l) => s + l.credit, 0);
  const special = lines.reduce((s, l) => s + l.special, 0);
  const discount = coupon && coupon.ok ? coupon.off : 0;
  const total = Math.max(0, subtotal - credit - special - discount);
  const mrp = lines.reduce((s, l) => s + (l.mrp || l.price), 0);
  const gstReg = getSetting('gst_registered') === '1';
  const rate = Number(getSetting('gst_rate')) || 18;
  const gst = gstReg ? total - Math.round(total / (1 + rate / 100)) : 0;
  // allocate the coupon to the eligible lines (so refunds and upgrade credits stay exact)
  if (discount) {
    const el = lines.filter(l => coupon.eligible.includes(l.slug));
    const base = el.reduce((s, l) => s + l.net, 0);
    let left = discount;
    el.forEach((l, i) => { const share = i === el.length - 1 ? left : r100(discount * l.net / base); l.discount = share; left -= share; });
  }
  for (const l of lines) { l.discount = l.discount || 0; l.paid = l.net - l.discount; }
  return { lines, notes, bump: opts.bump ? null : bump, bumpAdded: !!(opts.bump && bump), coupon, subtotal, credit, special, discount, total, mrp, saving: mrp - total, gst, gstRate: gstReg ? rate : 0 };
}

// ---------------------------------------------------------------- upsell pop-up
function upsellFor(userId, slug) {
  const p = bySlug(slug);
  if (!p || !p.upgrade_to) return null;
  const t = byId(p.upgrade_to);
  if (!t || !t.active || !t.buyable) return null;
  const ctx = userId ? { owned: ownedIds(userId), paid: paidMap(userId) } : { owned: new Set(), paid: new Map() };
  if (ctx.owned.has(t.id)) return null;
  const cur = priceFor(userId, p, ctx), up = priceFor(userId, t, ctx);
  const more = up.pay - cur.pay;
  if (more <= 0) return null;
  // what the bigger pack adds
  const extra = (t.features_md || '').split('\n').filter(Boolean).slice(0, 4);
  return { from: { slug: p.slug, title: p.title, pay: cur.pay }, to: { slug: t.slug, title: t.title, pay: up.pay, mrp: up.mrp, url: productUrl(t) }, more, extra };
}

// ---------------------------------------------------------------- one-time offer (success page)
function otoFor(userId, orderNo) {
  const o = db.prepare("SELECT * FROM orders WHERE order_no=? AND user_id=? AND status='paid'").get(orderNo, userId);
  if (!o || !o.oto_until || o.oto_until < now()) return null;
  if (db.prepare("SELECT 1 FROM orders WHERE parent_order=? AND status='paid'").get(o.id)) return null;
  const p = bySlug(getSetting('oto_slug'));
  if (!p || !p.active) return null;
  const pr = priceFor(userId, p);
  if (pr.owned || pr.pay <= 0) return null;
  const special = r100(pr.pay * (Number(getSetting('oto_pct')) || 40) / 100);
  return { order_id: o.id, until: o.oto_until, slug: p.slug, product_id: p.id, title: p.title, tagline: p.tagline, mrp: pr.mrp, price: pr.price, credit: pr.credit, special, net: pr.pay - special, pct: Number(getSetting('oto_pct')) || 40 };
}

// ---------------------------------------------------------------- orders
function createOrder(user, q, bill, mode, parentOrderId) {
  const first = q.lines[0];
  const tx = db.transaction(() => {
    const info = db.prepare(`INSERT INTO orders(user_id,product_id,amount_paise,status,created_at,subtotal_paise,credit_paise,discount_paise,coupon,gst_paise,bill_name,bill_email,bill_phone,bill_state,mode,parent_order)
      VALUES (?,?,?,'created',?,?,?,?,?,?,?,?,?,?,?,?)`).run(user.id, first.product_id, q.total, now(), q.subtotal, q.credit + q.special, q.discount,
      q.coupon && q.coupon.ok ? q.coupon.code : null, q.gst, bill.name, bill.email, bill.phone, bill.state, mode, parentOrderId || null);
    const id = Number(info.lastInsertRowid);
    const no = getSetting('order_prefix') + String(id).padStart(5, '0');
    db.prepare('UPDATE orders SET order_no=? WHERE id=?').run(no, id);
    const ins = db.prepare('INSERT INTO order_items(order_id,product_id,title,mrp_paise,price_paise,credit_paise,special_paise,discount_paise,paid_paise,kind) VALUES (?,?,?,?,?,?,?,?,?,?)');
    for (const l of q.lines) ins.run(id, l.product_id, l.title, l.mrp, l.price, l.credit, l.special, l.discount, l.paid, l.kind);
    return { id, order_no: no };
  });
  return tx();
}

function grantProduct(userId, productId, source, ref) {
  if (ref && db.prepare('SELECT 1 FROM entitlements WHERE ref=? AND product_id=?').get(ref, productId)) return;
  const p = byId(productId);
  let exp = p && p.validity_days ? now() + p.validity_days * 86400000 : null;
  if (p && p.valid_until) exp = new Date(p.valid_until + 'T23:59:59+05:30').getTime();
  db.prepare('INSERT INTO entitlements(user_id,product_id,source,ref,created_at,expires_at) VALUES (?,?,?,?,?,?)').run(userId, productId, source, ref || null, now(), exp);
}

// mark an order paid and unlock everything in it (safe to call twice: browser + webhook)
function fulfil(orderId, paymentId, source) {
  const tx = db.transaction(() => {
    const o = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
    if (!o || o.status === 'paid') return o;
    const items = db.prepare('SELECT * FROM order_items WHERE order_id=?').all(o.id);
    const oto = Number(getSetting('oto_minutes')) || 30;
    db.prepare("UPDATE orders SET status='paid', rp_payment_id=?, paid_at=?, oto_until=?, invoice_no=? WHERE id=?")
      .run(paymentId, now(), o.parent_order ? null : now() + oto * 60000, 'INV-' + o.order_no, o.id);
    if (items.length) for (const it of items) grantProduct(o.user_id, it.product_id, source, `${paymentId}#${it.product_id}`);
    else grantProduct(o.user_id, o.product_id, source, paymentId);   // orders made before the cart existed
    if (o.coupon) db.prepare('UPDATE coupons SET used=used+1 WHERE code=? COLLATE NOCASE').run(o.coupon);
    logEvent(o.user_id, 'order_paid', `${o.order_no} ${rupees(o.amount_paise)} ${source}`);
    return db.prepare('SELECT * FROM orders WHERE id=?').get(o.id);
  });
  return tx();
}

function failOrder(orderId, reason) {
  db.prepare("UPDATE orders SET status='failed', fail_reason=? WHERE id=? AND status<>'paid'").run(String(reason || 'Payment not completed').slice(0, 200), orderId);
}

// Record each provider refund once. Access closes only after the full order is refunded.
function refundOrder(orderId, amountPaise, note, refundId) {
  db.exec('CREATE TABLE IF NOT EXISTS order_refunds (refund_id TEXT PRIMARY KEY, order_id INTEGER NOT NULL, amount_paise INTEGER NOT NULL, created_at INTEGER NOT NULL)');
  return db.transaction(() => {
    const o = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
    if (!o || o.status !== 'paid') throw new Error('Only paid orders can be refunded.');
    if (refundId && db.prepare('SELECT 1 FROM order_refunds WHERE refund_id=?').get(refundId)) return o;
    const amount = amountPaise == null ? o.amount_paise - (o.refund_paise || 0) : Number(amountPaise);
    if (!Number.isInteger(amount) || amount <= 0 || amount > o.amount_paise - (o.refund_paise || 0)) throw new Error('Invalid refund amount.');
    const total = (o.refund_paise || 0) + amount;
    if (refundId) db.prepare('INSERT INTO order_refunds (refund_id,order_id,amount_paise,created_at) VALUES (?,?,?,?)').run(refundId, o.id, amount, now());
    db.prepare('UPDATE orders SET refund_paise=?, refund_status=? WHERE id=?').run(total, total === o.amount_paise ? 'refunded' : 'partial', o.id);
    if (total === o.amount_paise) {
      const items = db.prepare('SELECT product_id FROM order_items WHERE order_id=?').all(o.id).map(r => r.product_id);
      const ids = items.length ? items : [o.product_id];
      for (const pid of ids) db.prepare('UPDATE entitlements SET revoked=1 WHERE user_id=? AND product_id=? AND (ref LIKE ? OR ref=?)').run(o.user_id, pid, `${o.rp_payment_id}#%`, o.rp_payment_id);
    }
    logEvent(o.user_id, 'order_refunded', `${o.order_no} ${amount} paise ${note || ''}`);
    return db.prepare('SELECT * FROM orders WHERE id=?').get(o.id);
  })();
}

// ---------------------------------------------------------------- seed the starting catalogue once
// updated counts: 57 PYQ papers, 6,800+ PYQs, 100+ mocks, 80+ classes (runs once on older databases)
function contentV2() {
  if (rawSetting('content_v2')) return;
  const R = [['About 10 years: 2014–2024\n', ''], [', 2014–2024', ''], ['\n10|years', ''], ['70+', '100+'], ['4,500+', '6,800+'], ['43 papers', '57 papers'], ['43|papers', '57|papers'], ['43 question papers', '57 question papers'], ['31+', '80+']];
  db.transaction(() => {
    for (const p of db.prepare('SELECT id, tagline, description, features_md, stats FROM products').all()) {
      const f = v => (v == null ? v : R.reduce((s, [a, b]) => s.split(a).join(b), v));
      db.prepare('UPDATE products SET tagline=?, description=?, features_md=?, stats=? WHERE id=?').run(f(p.tagline), f(p.description), f(p.features_md), f(p.stats), p.id);
    }
    for (const k of ['numbers', 'home_sub', 'classes_count']) { const v = rawSetting(k); if (v != null) setRaw(k, R.reduce((s, [a, b]) => s.split(a).join(b), v)); }
    setRaw('content_v2', '1');
  })();
}
// faculty instead of a single teacher (older databases that saved the old home title)
function contentV3() {
  if (rawSetting('content_v3')) return;
  if (rawSetting('home_title') === 'Crack TN FSO 2027 with a serving Food Safety Officer.') db.prepare("DELETE FROM settings WHERE key='home_title'").run();
  db.prepare("DELETE FROM settings WHERE key IN ('teacher_name','teacher_title','teacher_bio')").run();
  setRaw('content_v3', '1');
}

// the batch tagline must not present one officer as the teacher (owner's rule); only the untouched old text is changed
function contentV4() {
  if (rawSetting('content_v4')) return;
  const OLD = 'Complete TN FSO 2027 course by a serving Food Safety Officer', NEW = 'Complete TN FSO 2027 course with guest lectures from serving Food Safety Officers';
  db.prepare('UPDATE products SET tagline=? WHERE tagline=?').run(NEW, OLD);
  db.prepare('UPDATE products SET description=? WHERE description=?').run(NEW, OLD);
  setRaw('content_v4', '1');
}

// Shop layout from 14 Dec 2026 (owner's plan). Runs once, on new and existing databases.
//  · Materials: Complete Book Module (Ch 1–10 + PYQ Book + Explanations) on top, then 4 sections: PYQ books,
//    FSS Act & Rules (Ch 1 Part 1), FSS Regulations (Ch 3 book), FSSAI (Ch 2 book).
//  · Mock tests: sold only as the whole Complete Mock Test Series (topic, chapter, full-portion and PYQ mocks).
//  · Video classes: only inside Catalyst Batch 1 (unit packs are no longer sold).
// Products taken off sale are only HIDDEN: anyone who bought them keeps access, and bundles still contain them.
const NOT_SOLD_ALONE = ['unit-1', 'unit-2', 'unit-3', 'unit-4', 'unit-5', 'unit-6', 'unit-7', 'unit-8', 'unit-9', 'unit-10',
  'material-set', 'ch1-set', 'ch4-set', 'ch10-set', 'ch1-v2', 'ch3-v1', 'ch3-v2', 'ch3-v3', 'ch3-v4', 'ch3-v5', 'ch3-v6', 'ch3-v7', 'ch3-v8', 'ch3-v9',
  'ch4-v1', 'ch4-v2', 'ch4-v3', 'ch5', 'ch6', 'ch7', 'ch8', 'ch9', 'ch10-v1', 'ch10-v2', 'full-mocks', 'chapter-mocks', 'pyq-expl-set'];
function contentV5() {
  if (rawSetting('content_v5') || !bySlug('catalyst-batch-1')) return;
  db.transaction(() => {
    const id = s => (bySlug(s) || {}).id;
    const include = (parent, child) => { if (id(parent) && id(child)) db.prepare('INSERT OR IGNORE INTO product_includes(parent_id,child_id) VALUES (?,?)').run(id(parent), id(child)); };
    const set = (slug, col, v) => { if (id(slug)) db.prepare(`UPDATE products SET ${col}=? WHERE id=?`).run(v, id(slug)); };
    // 1. the combined book module (sample price; the owner sets real prices in Admin)
    if (!bySlug('book-module')) {
      db.prepare(`INSERT INTO products(title,description,price_paise,mrp_paise,validity_days,active,created_at,slug,kind,tagline,badge,ord,stats,features_md,color)
        VALUES (?,?,?,?,365,1,?,?,?,?,?,?,?,?,?)`).run('Complete Book Module: Chapters 1–10 + PYQ Book + Explanations',
        'Every subject book (Chapters 1–10), the PYQ Book with its Corrigendum and the PYQ Explanation Books', 449900, 1059500, now(), 'book-module', 'materials',
        'Every subject book (Chapters 1–10), the PYQ Book with its Corrigendum and the PYQ Explanation Books', 'Best value for books', 0,
        '26|books\n10|chapters\n6,800+|PYQs',
        'All 22 subject books, Chapters 1–10\nPYQ Book – Edition 2 + Corrigendum book\nPYQ Explanation Books Vol 1, 2 and 3\nSyllabus-mapped, colour-coded, PYQs beside every topic\nMuch cheaper than buying the books one by one', '#1E9E6A');
    }
    include('book-module', 'material-set'); include('book-module', 'pyq-combo');
    include('catalyst-batch-1', 'book-module');
    // 2. what is no longer sold on its own
    for (const s of NOT_SOLD_ALONE) set(s, 'active', 0);
    // 3. one mock product: the whole series, now with PYQ mocks (tests marked "PYQ mock" in Admin → Tests)
    if (id('test-series')) db.prepare("INSERT OR IGNORE INTO product_items(product_id,item_type,item_id) VALUES (?,'test_series',4)").run(id('test-series'));
    const ts = bySlug('test-series');
    if (ts && ts.title === 'Complete Test Series (all mocks)') {
      db.prepare('UPDATE products SET title=?, tagline=?, description=?, features_md=?, stats=?, badge=? WHERE id=?').run('Complete Mock Test Series (all mocks)',
        'Topic-wise, chapter-wise, full-portion and PYQ mocks in one series', 'Topic-wise, chapter-wise, full-portion and PYQ mocks in one series',
        'Topic-wise mocks after every class\nChapter-wise mocks: 5 per chapter × 10 chapters\n20 full-portion mocks in the TN MRB pattern\nPYQ mocks: previous papers on the exam screen\nRank, percentile and full solutions', '100+|mocks\n9,000+|questions\n4|kinds of mocks', 'Only way to buy mocks', ts.id);
    }
    // 4. the PYQ Book gets its Corrigendum free (upload the PDF into the "PYQ Book" course in Admin → Courses)
    const pb = bySlug('pyq-book');
    if (pb && !/Corrigendum/i.test(pb.features_md || '')) set('pyq-book', 'features_md', (pb.features_md ? pb.features_md + '\n' : '') + 'Corrigendum book included free');
    // 5. the main course: same title; its list now says classes come only here
    const OLD_F = 'All classes for Units 1–10\nAll 22 subject books\nPYQ Book (Edition 2) + PYQ Explanation Vol 1–3\n100+ mock tests: topic, chapter and 20 full mocks\nPrivate Telegram doubt group\nLive doubt sessions';
    if ((bySlug('catalyst-batch-1').features_md || '') === OLD_F) set('catalyst-batch-1', 'features_md',
      'Video classes for Chapters 1–10 (only in this course)\nComplete Book Module: all 22 subject books + PYQ Book + Corrigendum + Explanation Vol 1–3\nComplete Mock Test Series: topic, chapter, full-portion and PYQ mocks\nPrivate Telegram doubt group\nLive doubt sessions');
    // 6. "better value" and "bought together" now point at products that are on sale
    const up = { 'ch1-v1': 'book-module', 'ch2-v1': 'book-module', 'ch3-set': 'book-module', 'pyq-book': 'pyq-combo', 'pyq-expl-1': 'pyq-combo', 'pyq-expl-2': 'pyq-combo', 'pyq-expl-3': 'pyq-combo',
      'pyq-combo': 'book-module', 'book-module': 'catalyst-batch-1', 'test-series': 'catalyst-batch-1' };
    for (const [s, t] of Object.entries(up)) if (id(t)) set(s, 'upgrade_to', id(t));
    const fbt = { 'ch1-v1': 'test-series,pyq-book', 'ch2-v1': 'test-series,pyq-book', 'ch3-set': 'test-series,pyq-book', 'pyq-book': 'pyq-expl-1,test-series',
      'pyq-expl-1': 'pyq-book,test-series', 'pyq-expl-2': 'pyq-book,test-series', 'pyq-expl-3': 'pyq-book,test-series' };
    for (const [s, v] of Object.entries(fbt)) { const p = bySlug(s); if (p && (p.fbt || '').split(',').some(x => NOT_SOLD_ALONE.includes(x.trim()))) set(s, 'fbt', v); }
    for (const s of ['ch1-v1', 'ch2-v1', 'ch3-set', 'book-module', 'pyq-book', 'pyq-expl-1', 'pyq-expl-2', 'pyq-expl-3', 'pyq-combo']) {
      const p = bySlug(s), b = p && p.bump_id ? byId(p.bump_id) : null;
      if (p && (!p.bump_id || (b && !b.active))) { if (id('test-series')) db.prepare('UPDATE products SET bump_id=?, bump_pct=40 WHERE id=?').run(id('test-series'), p.id); }
    }
    const tsp = bySlug('test-series'), tb = tsp && tsp.bump_id ? byId(tsp.bump_id) : null;
    if (tsp && tb && !tb.active && id('pyq-combo')) db.prepare('UPDATE products SET bump_id=? WHERE id=?').run(id('pyq-combo'), tsp.id);
    // 7. the one-time offer after payment pointed at the 20-mock series, which is no longer sold alone
    if (rawSetting('oto_slug') === 'full-mocks') setRaw('oto_slug', 'test-series');
    setRaw('content_v5', '1');
  })();
}

// ---------------------------------------------------------------- mock types (owner's plan, 14 Dec 2026)
// Every mock is one of four types, and topic / chapter mocks belong to a chapter (unit_no):
//   topic   = topic / section-wise mocks inside a chapter (e.g. "Unit 1 Mock 1 – Sec 1–3")
//   chapter = chapter-wise mock (the whole chapter)
//   full    = full-portion mock (exam pattern)
//   pyq     = PYQ mock (a previous paper)
// test_series item ids: full 1, chapter 2, topic 3, pyq 4 (lib/auth.js canTakeTest).
const MOCK_TYPES = [
  ['topic', 3, 'Topic / section-wise mocks', 'topic-mocks'], ['chapter', 2, 'Chapter-wise mocks', 'chapter-mocks'],
  ['full', 1, 'Full portion mocks', 'full-mocks'], ['pyq', 4, 'PYQ mocks', 'pyq-mocks']];
// a sensible type + chapter from the test's title (used when the admin leaves "Mock type" on Auto)
function guessMockMeta(title, kind) {
  const t = String(title || ''), unit = (t.match(/\b(?:unit|chapter|ch)\s*[-.:]?\s*(\d{1,2})\b/i) || [])[1];
  const u = unit && Number(unit) >= 1 && Number(unit) <= 12 ? Number(unit) : null;
  if (kind === 'quiz') return { series: null, unit_no: null };
  if (kind === 'pyq' || /\b(pyq|previous year)\b/i.test(t)) return { series: 'pyq', unit_no: null };
  if (/\bfull[\s-]*(portion|length|syllabus|mock)/i.test(t) || kind === 'full') return { series: 'full', unit_no: null };
  if (/chapter[\s-]*(wise\s*)?mock|whole chapter|full chapter/i.test(t) && u) return { series: 'chapter', unit_no: u };
  if (u && /\b(mock|test|sec(tion)?s?|topic|rules?)\b/i.test(t)) return { series: 'topic', unit_no: u };
  return { series: null, unit_no: null };
}
// Tests without a type get one guessed from the title (so they land in the right chapter / type for students).
// Mocks are sold ONLY as the Complete Mock Test Series (owner, 14 Dec 2026). It opens all four types:
// test_series 3 (topic) and 4 (pyq) directly, 1 and 2 through its included full-mocks / chapter-mocks (hidden).
function contentV6() {
  if (rawSetting('content_v6') || !bySlug('test-series')) return;
  db.transaction(() => {
    for (const t of db.prepare('SELECT id,title,kind FROM tests WHERE series IS NULL').all()) {
      const g = guessMockMeta(t.title, t.kind);
      if (g.series) db.prepare('UPDATE tests SET series=?, unit_no=COALESCE(unit_no, ?) WHERE id=?').run(g.series, g.unit_no, t.id);
    }
    setRaw('content_v6', '1');
  })();
}
// An earlier build of contentV6 (same day) put the mock types on sale one by one; the owner decided against it.
// Hide any single mock product again (anyone who bought one keeps access) and restore the series badge.
function contentV7() {
  if (rawSetting('content_v7') || !bySlug('test-series')) return;
  db.transaction(() => {
    for (const [, , , slug] of MOCK_TYPES) { const p = bySlug(slug); if (p) db.prepare('UPDATE products SET active=0 WHERE id=?').run(p.id); }
    const ts = bySlug('test-series');
    if (ts.badge === 'Best value: all 4 mock types') db.prepare("UPDATE products SET badge='Only way to buy mocks' WHERE id=?").run(ts.id);
    setRaw('content_v7', '1');
  })();
}

function seedStore() {
  if (rawSetting('store_seeded')) { contentV2(); contentV3(); contentV4(); contentV5(); contentV6(); contentV7(); return; }
  const { P, BUMPS, COUPONS } = require('../scripts/store_catalog');
  const tx = db.transaction(() => {
    const ins = db.prepare(`INSERT INTO products(title,description,price_paise,mrp_paise,validity_days,active,created_at,slug,kind,tagline,badge,ord,unit_no,chapter,stats,features_md,fbt,color,body_md)
      VALUES (?,?,?,?,365,1,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    P.forEach(([slug, kind, title, price, mrp, x], i) => {
      if (bySlug(slug)) return;
      ins.run(title, x.tagline || '', price * 100, mrp * 100, now(), slug, kind, x.tagline || '', x.badge || null, i + 1, x.unit_no || null, x.chapter || null,
        x.stats || null, x.features_md || null, x.fbt || null, x.color || null, x.body_md || null);
    });
    for (const [slug, kind, , , , x] of P) {
      const p = bySlug(slug);
      if (x.upgrade_to) { const t = bySlug(x.upgrade_to); if (t) db.prepare('UPDATE products SET upgrade_to=? WHERE id=?').run(t.id, p.id); }
      const b = BUMPS[kind]; if (b) { const t = bySlug(b[0]); if (t && t.id !== p.id) db.prepare('UPDATE products SET bump_id=?, bump_pct=? WHERE id=?').run(t.id, b[1], p.id); }
      for (const c of x.includes || []) { const ch = bySlug(c); if (ch) db.prepare('INSERT OR IGNORE INTO product_includes(parent_id,child_id) VALUES (?,?)').run(p.id, ch.id); }
      for (const [t, id] of x.items || []) db.prepare('INSERT OR IGNORE INTO product_items(product_id,item_type,item_id) VALUES (?,?,?)').run(p.id, t, id);
      if (x.book_match) {
        const b = db.prepare("SELECT id FROM books WHERE title LIKE '%Explanation%' AND title LIKE ?").get(`%${x.book_match}%`);
        if (b) db.prepare("INSERT OR IGNORE INTO product_items(product_id,item_type,item_id) VALUES (?,'book',?)").run(p.id, b.id);
      }
    }
    // the earlier course page (Food Feeds partnership, faculty, past results) moves onto Catalyst Batch 1
    const batch = bySlug('catalyst-batch-1');
    const legacy = db.prepare("SELECT * FROM products WHERE slug IS NULL AND (partner IS NOT NULL OR faculty_md IS NOT NULL OR highlights_md IS NOT NULL) ORDER BY id LIMIT 1").get();
    if (legacy && batch) {
      db.prepare('UPDATE products SET partner=?, partner_logo=?, faculty_md=?, highlights_md=?, image=? WHERE id=?').run(legacy.partner, legacy.partner_logo, legacy.faculty_md, legacy.highlights_md, legacy.image, batch.id);
    }
    db.prepare("UPDATE products SET active=0, kind='legacy' WHERE slug IS NULL").run();
    const insC = db.prepare('INSERT OR IGNORE INTO coupons(code,kind,value,min_paise,expires,max_uses,note,created_at) VALUES (?,?,?,?,?,?,?,?)');
    for (const c of COUPONS) insC.run(...c, now());
    if (!db.prepare('SELECT 1 FROM announcements').get()) {
      db.prepare('INSERT INTO announcements(title,body,link,pinned,created_at) VALUES (?,?,?,1,?)').run('Free 30-day quiz challenge is live', 'Every day at 8 PM on Telegram. The day’s MCQs and explanation video are added here afterwards.', '/free-quiz', now());
    }
    setRaw('store_seeded', istDate());
  });
  tx();
  try { require('../scripts/sample_mock')(); } catch (e) { console.log('Sample mock not added:', e.message); }
  contentV2();
  contentV3();
  contentV5();
  contentV6();
  contentV7();
}

module.exports = { SAMPLE_MAX, parsePages, courseSamples, MOCK_TYPES, guessMockMeta, pyqBooks, sellUrl, unitNo, unitBooks, courseDemos, courseTotals, addItem, courseContents, courseTree, courseSections, addSection, editSection, deleteSection, setCourseTree, setCourseOrder,rupees, istDate, bySlug, byId, descendants, ownedIds, paidMap, priceFor, publicProduct, productUrl, checkCoupon, quote, upsellFor, otoFor,
  createOrder, fulfil, failOrder, refundOrder, grantProduct, seedStore, children };
