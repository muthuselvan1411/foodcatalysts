const express = require('express');
const { db, now, logEvent } = require('../lib/db');
const { requireUser, canReadBook, clientIp } = require('../lib/auth');
const { watermarkedPage } = require('../lib/pages');
const cfg = require('../lib/config');

const r = express.Router();

function isApp(req) { return (req.headers['user-agent'] || '').includes(cfg.APP_UA_TOKEN); }

r.get('/:id', requireUser, (req, res) => {
  const book = db.prepare('SELECT id,title,pages FROM books WHERE id=?').get(Number(req.params.id));
  if (!book) return res.status(404).json({ error: 'Book not found.' });
  if (!canReadBook(req.user, book.id, { demo: true })) return res.status(403).json({ error: 'You have not purchased this book.' });
  if (cfg.BOOK_APP_ONLY && !isApp(req) && req.user.role !== 'admin') return res.status(403).json({ error: 'This book opens only in the Food Catalysts Android app.', appOnly: true });
  const last = db.prepare('SELECT page FROM page_views WHERE user_id=? AND book_id=? ORDER BY ts DESC LIMIT 1').get(req.user.id, book.id);
  res.json({ book, lastPage: last ? last.page : 1, user: { name: req.user.name, id: req.user.id } });
});

// One page at a time, as a watermarked image. Never the PDF.
r.get('/:id/page/:n', requireUser, async (req, res) => {
  const id = Number(req.params.id), n = Number(req.params.n);
  // Only the viewer's fetch() may call this (blocks opening the image URL directly in a tab)
  if (req.headers['x-fc-viewer'] !== '1' || req.headers['sec-fetch-dest'] === 'document')
    return res.status(403).end();
  const book = db.prepare('SELECT * FROM books WHERE id=?').get(id);
  if (!book || !Number.isInteger(n) || n < 1 || n > book.pages) return res.status(404).end();
  if (!canReadBook(req.user, id, { demo: true })) return res.status(403).end();
  if (cfg.BOOK_APP_ONLY && !isApp(req) && req.user.role !== 'admin') return res.status(403).end();

  // Rate limits stop scripts/AI agents from pulling the whole book
  if (req.user.role !== 'admin') {
    const t = now();
    const perMin = db.prepare("SELECT COUNT(DISTINCT book_id||':'||page) c FROM page_views WHERE user_id=? AND ts>?").get(req.user.id, t - 60000).c;
    const perDay = db.prepare("SELECT COUNT(DISTINCT book_id||':'||page) c FROM page_views WHERE user_id=? AND ts>?").get(req.user.id, t - 86400000).c;
    if (perMin >= cfg.PAGES_PER_MINUTE || perDay >= cfg.PAGES_PER_DAY) {
      logEvent(req.user.id, 'rate_limited', `book ${id} page ${n} (min ${perMin}, day ${perDay})`, clientIp(req));
      return res.status(429).json({ error: perDay >= cfg.PAGES_PER_DAY ? 'Daily reading limit reached. Please continue tomorrow.' : 'You are turning pages too fast. Please wait a minute.' });
    }
  }
  try {
    const img = await watermarkedPage(book, n, req.user, { hd: req.query.hd === '1' });
    db.prepare('INSERT INTO page_views(user_id,book_id,page,ts) VALUES (?,?,?,?)').run(req.user.id, id, n, now());
    res.set({
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      'Pragma': 'no-cache',
      'Content-Disposition': 'inline; filename="protected"',
      'X-Robots-Tag': 'noindex, noarchive',
    });
    res.send(img);
  } catch (e) {
    console.error(e);
    res.status(500).end();
  }
});

module.exports = r;
