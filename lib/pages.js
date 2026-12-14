// Renders one PDF page to an image and burns the reader's identity into it.
// The PDF file itself never leaves the server.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const cfg = require('./config');

// PDF pages are drawn with MuPDF (pure WebAssembly: works the same on Windows, Mac and Linux)
let mupdfP = null;
const getMupdf = () => (mupdfP = mupdfP || import('mupdf'));
const docs = new Map();   // bounded cache: opened PDFs can be large on a 4 GB VPS
async function openBook(book) {
  if (docs.has(book.id)) {
    const cached = docs.get(book.id);
    docs.delete(book.id);
    docs.set(book.id, cached);
    return cached;
  }
  const m = await getMupdf();
  const doc = m.Document.openDocument(fs.readFileSync(path.join(cfg.DATA_DIR, 'books', book.file)), 'application/pdf');
  docs.set(book.id, doc);
  if (docs.size > 2) docs.delete(docs.keys().next().value);
  return doc;
}
const inflight = new Map();
const MAX_SIDE = 3600;   // pixels: very large pages (posters, A3 scans) are drawn smaller so the server stays fast
// two sharpness levels: PAGE_DPI for phones and normal laptop view, PAGE_DPI_HD for big / high-density screens and zoom
function renderPlain(book, page, dpi = cfg.PAGE_DPI) {
  const dir = path.join(cfg.DATA_DIR, 'cache', `book${book.id}`);
  const out = path.join(dir, `p${page}-${dpi}.png`);
  if (fs.existsSync(out)) return Promise.resolve(out);
  if (inflight.has(out)) return inflight.get(out);
  const p = (async () => {
    fs.mkdirSync(dir, { recursive: true });
    const m = await getMupdf();
    const doc = await openBook(book);
    const pg = doc.loadPage(page - 1);
    const [x0, y0, x1, y1] = pg.getBounds();
    let s = dpi / 72;
    const side = Math.max(x1 - x0, y1 - y0) * s;
    if (side > MAX_SIDE) s *= MAX_SIDE / side;
    const pix = pg.toPixmap(m.Matrix.scale(s, s), m.ColorSpace.DeviceRGB, false, true);
    fs.writeFileSync(out, pix.asPNG());
    return out;
  })().finally(() => inflight.delete(out));
  inflight.set(out, p);
  return p;
}
function forgetBook(id) { docs.delete(id); }
// page images drawn by older versions (one size, "p12.png"): no longer used
function cleanOldCache() {
  const root = path.join(cfg.DATA_DIR, 'cache');
  if (!fs.existsSync(root)) return;
  for (const d of fs.readdirSync(root).filter(x => /^book\d+$/.test(x)))
    for (const f of fs.readdirSync(path.join(root, d)).filter(x => /^p\d+\.png$/.test(x))) fs.rmSync(path.join(root, d, f), { force: true });
}

const esc = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]));

function maskPhone(p) { return p.length > 6 ? p.slice(0, 2) + '•••' + p.slice(-4) : p; }

// Diagonal tiled watermark plus a footer licence strip, drawn into the pixels.
function watermarkSvg(w, h, user, stamp) {
  const k = Math.max(0.6, Math.min(w, h * 0.75) / 910);   // same look at every sharpness (910 px = A4 width at 110 DPI)
  const line = esc(`${user.name} · ${(user.phone && /^\d{10}$/.test(user.phone) ? maskPhone(user.phone) : user.email)} · ID ${user.id} · ${stamp}`);
  const rows = [];
  for (let y = -h; y < h * 2; y += 230 * k) {
    for (let x = -w; x < w * 2; x += 760 * k) {
      rows.push(`<text x="${Math.round(x)}" y="${Math.round(y)}">${line}</text>`);
    }
  }
  const foot = esc(`Licensed to ${user.name} (ID ${user.id}, ${user.email}) · ${stamp} · Sharing, copying or printing is prohibited and traceable`);
  const fh = Math.round(26 * k);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <g transform="rotate(-28 ${w / 2} ${h / 2})" font-family="DejaVu Sans, Arial, sans-serif" font-size="${Math.round(22 * k)}" font-weight="bold" fill="#1F2A44" fill-opacity="0.11">${rows.join('')}</g>
    <rect x="0" y="${h - fh}" width="${w}" height="${fh}" fill="#ffffff" fill-opacity="0.85"/>
    <text x="${w / 2}" y="${h - Math.round(9 * k)}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="${Math.round(13 * k)}" fill="#7a1f1f">${foot}</text>
  </svg>`);
}

// hd: the sharper level (big or high-density screens, zoom). Text stays crisp: high JPEG quality, full colour detail.
async function watermarkedPage(book, page, user, { hd = false } = {}) {
  const plain = await renderPlain(book, page, hd ? cfg.PAGE_DPI_HD : cfg.PAGE_DPI);
  const img = sharp(plain);
  const { width, height } = await img.metadata();
  const d = new Date();
  const stamp = d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return img.composite([{ input: watermarkSvg(width, height, user, stamp), top: 0, left: 0 }])
    .jpeg({ quality: cfg.PAGE_QUALITY, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer();
}

// Public sample page ("Look inside" on the buying page): no reader identity, a SAMPLE watermark instead.
// Cached as a JPEG; a smaller size than the reader so it cannot replace the paid book.
async function samplePage(book, page) {
  const out = path.join(cfg.DATA_DIR, 'cache', `book${book.id}`, `sample-p${page}.jpg`);
  if (fs.existsSync(out)) return fs.readFileSync(out);
  const plain = await renderPlain(book, page, cfg.PAGE_DPI);
  const img = sharp(plain).resize({ width: 1000, withoutEnlargement: true });
  const buf0 = await img.png().toBuffer();
  const { width: w, height: h } = await sharp(buf0).metadata();
  const k = Math.max(0.6, w / 910), rows = [];
  for (let y = -h; y < h * 2; y += 260 * k) for (let x = -w; x < w * 2; x += 620 * k) rows.push(`<text x="${Math.round(x)}" y="${Math.round(y)}">SAMPLE · FOOD CATALYSTS</text>`);
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <g transform="rotate(-30 ${w / 2} ${h / 2})" font-family="DejaVu Sans, Arial, sans-serif" font-size="${Math.round(30 * k)}" font-weight="bold" fill="#E8433A" fill-opacity="0.16">${rows.join('')}</g>
    <rect x="0" y="${h - Math.round(28 * k)}" width="${w}" height="${Math.round(28 * k)}" fill="#2B1745" fill-opacity="0.85"/>
    <text x="${w / 2}" y="${h - Math.round(9 * k)}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="${Math.round(14 * k)}" fill="#FBEBB0">Sample page ${page} · Food Catalysts · the full book is in the course</text></svg>`);
  const buf = await sharp(buf0).composite([{ input: svg, top: 0, left: 0 }]).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, buf);
  return buf;
}

async function pageCount(file) {
  const m = await getMupdf();
  return m.Document.openDocument(fs.readFileSync(file), 'application/pdf').countPages();
}

module.exports = { samplePage, watermarkedPage, pageCount, renderPlain, forgetBook, cleanOldCache };
