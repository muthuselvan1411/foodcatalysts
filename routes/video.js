// Recorded classes (encrypted HLS or VdoCipher DRM) and live doubt sessions (Google Meet / Zoom links).
const express = require('express');
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const { db, now, logEvent } = require('../lib/db');
const { requireUser, canWatch, hasAnyPaid, hasProduct, clientIp } = require('../lib/auth');
const { dirOf } = require('../lib/video');
const cfg = require('../lib/config');
const quiz = require('../lib/quiz');

const r = express.Router();
r.use(requireUser);
let r2Storage;
function r2() { return r2Storage || (r2Storage = new (require('../lib/storage').R2StorageProvider)()); }
const r2Key = (id, name) => `videos/${id}/v1/${name}`;
const signedGet = (id, name) => r2().createDownloadUrl(r2Key(id, name), { expiresIn: Number(process.env.R2_GET_URL_TTL || 90) });
async function sendR2Media(res, video, name, type) {
  if (cfg.LIVE_SITE) { res.set('Cache-Control', 'no-store'); return res.redirect(307, await signedGet(video.id, name)); }
  // Local LAN origins change with Wi-Fi networks. Keep development playback same-origin.
  res.set({ 'Content-Type': type, 'Cache-Control': 'no-store' });
  try { await pipeline(await r2().download(r2Key(video.id, name)), res); }
  catch (error) {
    if (!res.headersSent) res.status(502).json({ error: 'Video storage is temporarily unavailable.' });
    else res.destroy(error);
  }
}
const qualityOk = (id, quality) => /^q\d{2,4}$/.test(quality) && !!db.prepare('SELECT 1 FROM video_renditions WHERE video_id=? AND height=?').get(id, Number(quality.slice(1)));
async function playlistText(v, name) {
  if (v.storage !== 'r2') return fs.readFileSync(path.join(dirOf(v.id), name), 'utf8');
  const chunks = []; let size = 0;
  for await (const chunk of await r2().download(r2Key(v.id, name))) {
    size += chunk.length; if (size > 1024 * 1024) throw new Error('Video playlist is too large.'); chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}


function getVideo(req, res) {
  const v = db.prepare('SELECT * FROM videos WHERE id=?').get(Number(req.params.id));
  if (!v || v.status !== 'ready') { res.status(404).json({ error: 'Video not found.' }); return null; }
  if (!canWatch(req.user, v, { demo: true })) { res.status(403).json({ error: 'Buy the course to watch this class.' }); return null; }
  // a free quiz day's explanation video opens only after that day's live quiz (admins can preview)
  if (req.user.role !== 'admin' && quiz.waiting(db).videos.has(v.id)) { res.status(404).json({ error: 'This explanation video opens after the live quiz on Telegram.' }); return null; }
  return v;
}
const notDocument = req => req.headers['sec-fetch-dest'] !== 'document';

// list of classes, grouped by chapter
r.get('/list', (req, res) => {
  const vids = db.prepare(`SELECT v.id, v.title, v.duration_s, v.free, v.status, v.chapter_id, c.unit, c.title AS chapter, c.ord AS cord
    FROM videos v LEFT JOIN chapters c ON c.id=v.chapter_id WHERE v.status='ready' ORDER BY COALESCE(c.ord, 9999), c.id, v.ord, v.id`).all();
  const hold = req.user.role === 'admin' ? new Set() : quiz.waiting(db).videos;
  for (const v of vids) v.access = canWatch(req.user, v) && !hold.has(v.id);
  const chapters = db.prepare('SELECT id, unit, title FROM chapters ORDER BY ord, id').all();
  // units whose classes this student has bought (so an empty unit can say "will be uploaded soon" to buyers only)
  const ids = [...require('../lib/store').ownedIds(req.user.id)];
  const rows = ids.length ? db.prepare(`SELECT item_type, item_id FROM product_items WHERE item_type IN ('unit_videos','all_videos') AND product_id IN (${ids.map(() => '?').join(',')})`).all(...ids) : [];
  const allUnits = req.user.role === 'admin' || rows.some(x => x.item_type === 'all_videos');
  const units = new Set(rows.filter(x => x.item_type === 'unit_videos').map(x => x.item_id));
  for (const c of chapters) { const m = String(c.unit).match(/(\d+)/); c.mine = allUnits || (m && units.has(Number(m[1]))); }
  res.json({ videos: vids, chapters });
});

r.get('/:id', (req, res) => {
  const v = getVideo(req, res); if (!v) return;
  const last = db.prepare("SELECT detail FROM events WHERE user_id=? AND kind='video_view' AND detail LIKE ? ORDER BY id DESC LIMIT 1").get(req.user.id, `video ${v.id}%`);
  logEvent(req.user.id, 'video_view', `video ${v.id}`, clientIp(req));
  res.json({ id: v.id, title: v.title, source: v.source, duration_s: v.duration_s, viewer: { name: req.user.name, id: req.user.id, phone: req.user.phone.slice(0, 2) + '•••' + req.user.phone.slice(-4) }, seen: !!last });
});

r.get('/:id/progress', (req, res) => {
  const v = getVideo(req, res); if (!v) return;
  const p = db.prepare("SELECT value,done,duration_s,watched_s,updated_at FROM progress WHERE user_id=? AND kind='video' AND item_id=?").get(req.user.id, v.id);
  res.json({ position: p?.value || 0, done: !!p?.done, duration: p?.duration_s || v.duration_s || 0, watched: p?.watched_s || 0, updatedAt: p?.updated_at || null });
});
r.post('/:id/progress', (req, res) => {
  const v = getVideo(req, res); if (!v) return;
  const b = req.body || {};
  const duration = Math.round(Number(b.duration)), position = Math.round(Number(b.position)), played = Number(b.played);
  if (!Number.isFinite(duration) || duration <= 0 || duration > 86400 || !Number.isFinite(position) || position < 0 || position > duration + 2 ||
      !Number.isFinite(played) || played < 0 || played > 60) return res.status(400).json({ error: 'Invalid playback progress.' });
  const old = db.prepare("SELECT watched_s,done,updated_at FROM progress WHERE user_id=? AND kind='video' AND item_id=?").get(req.user.id, v.id);
  const allowed = old ? Math.max(0, (now() - old.updated_at) / 1000 * 2.5 + 2) : 60;
  const watched = Math.min(duration, (old?.watched_s || 0) + Math.min(played, allowed));
  const done = !!old?.done || (!!b.ended && watched >= duration * 0.8);
  const saveAt = position >= duration - 5 && done ? 0 : Math.min(position, duration);
  db.prepare(`INSERT INTO progress(user_id,kind,item_id,value,done,updated_at,duration_s,watched_s) VALUES (?,'video',?,?,?,?,?,?)
    ON CONFLICT(user_id,kind,item_id) DO UPDATE SET value=excluded.value,done=excluded.done,updated_at=excluded.updated_at,duration_s=excluded.duration_s,watched_s=excluded.watched_s`)
    .run(req.user.id, v.id, saveAt, done ? 1 : 0, now(), duration, watched);
  res.json({ ok: true, done, position: saveAt });
});

// --- self-hosted encrypted HLS ---
r.get('/:id/index.m3u8', async (req, res) => {
  if (!notDocument(req)) return res.status(403).end();
  const v = getVideo(req, res); if (!v || v.source !== 'hls') return;
  const original = await playlistText(v, 'index.m3u8');
  const pl = original
    .replace('URI="KEYURI"', `URI="/api/video/${v.id}/key"`)
    .replace('URI="enc.key"', `URI="/api/video/${v.id}/key"`)
    .replace(/^(seg\d+\.ts)$/gm, `/api/video/${v.id}/seg/$1`)
    .replace(/^(q\d{2,4}\/index\.m3u8)$/gm, `/api/video/${v.id}/hls/$1`);
  res.set({ 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' }).send(pl);
});

// Adaptive renditions use the same session and entitlement checks as legacy videos.
r.get('/:id/hls/:quality/index.m3u8', async (req, res) => {
  if (!notDocument(req)) return res.status(403).end();
  const v = getVideo(req, res); if (!v || v.source !== 'hls') return;
  if (!qualityOk(v.id, req.params.quality)) return res.status(404).end();
  const quality = req.params.quality;
  const pl = (await playlistText(v, `${quality}/index.m3u8`))
    .replace('URI="enc.key"', `URI="/api/video/${v.id}/hls/${quality}/key"`)
    .replace(/^(seg\d+\.ts)$/gm, `/api/video/${v.id}/hls/${quality}/seg/$1`);
  res.set({ 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' }).send(pl);
});
r.get('/:id/hls/:quality/key', async (req, res) => {
  if (!notDocument(req)) return res.status(403).end();
  const v = getVideo(req, res); if (!v || v.source !== 'hls') return;
  if (!qualityOk(v.id, req.params.quality)) return res.status(404).end();
  const name = `${req.params.quality}/enc.key`;
  if (v.storage === 'r2') return sendR2Media(res, v, name, 'application/octet-stream');
  res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' }).send(fs.readFileSync(path.join(dirOf(v.id), name)));
});
r.get('/:id/hls/:quality/seg/:name', async (req, res) => {
  if (!notDocument(req) || !/^seg\d+\.ts$/.test(req.params.name)) return res.status(403).end();
  const v = getVideo(req, res); if (!v || v.source !== 'hls') return;
  if (!qualityOk(v.id, req.params.quality)) return res.status(404).end();
  const name = `${req.params.quality}/${req.params.name}`;
  if (v.storage === 'r2') return sendR2Media(res, v, name, 'video/mp2t');
  res.on('finish', () => { if (res.statusCode >= 200 && res.statusCode < 300) require('../lib/usage').record(Number(res.getHeader('Content-Length'))); });
  res.set({ 'Content-Type': 'video/mp2t', 'Cache-Control': 'private, max-age=3600' });
  res.sendFile(path.join(dirOf(v.id), name));
});

const keyHits = new Map();
r.get('/:id/key', async (req, res) => {
  if (!notDocument(req)) return res.status(403).end();
  const v = getVideo(req, res); if (!v || v.source !== 'hls') return;
  // limit key requests: a normal player needs it once per load
  const k = req.user.id, t = now();
  const arr = (keyHits.get(k) || []).filter(x => t - x < 3600000); arr.push(t); keyHits.set(k, arr);
  if (arr.length > 60 && req.user.role !== 'admin') { logEvent(req.user.id, 'rate_limited', `video key ${v.id}`, clientIp(req)); return res.status(429).end(); }
  if (v.storage === 'r2') return sendR2Media(res, v, 'enc.key', 'application/octet-stream');
  res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' }).send(fs.readFileSync(path.join(dirOf(v.id), 'enc.key')));
});

r.get('/:id/seg/:name', async (req, res) => {
  if (!notDocument(req) || !/^seg\d+\.ts$/.test(req.params.name)) return res.status(403).end();
  const v = getVideo(req, res); if (!v || v.source !== 'hls') return;
  if (v.storage === 'r2') return sendR2Media(res, v, req.params.name, 'video/mp2t');
  res.on('finish', () => {
    if (res.statusCode >= 200 && res.statusCode < 300) require('../lib/usage').record(Number(res.getHeader('Content-Length')));
  });
  res.set({ 'Content-Type': 'video/mp2t', 'Cache-Control': 'private, max-age=3600' });
  res.sendFile(path.join(dirOf(v.id), req.params.name));
});

// --- VdoCipher DRM (optional) ---
r.post('/:id/otp', async (req, res) => {
  const v = getVideo(req, res); if (!v || v.source !== 'vdocipher') return;
  if (!cfg.VDOCIPHER_API_SECRET) return res.status(503).json({ error: 'Video service not configured.' });
  const annotate = JSON.stringify([{ type: 'rtext', text: `${req.user.name} · ID ${req.user.id} · ${req.user.email}`, alpha: '0.55', color: '0xFFFFFF', size: '14', interval: '6000' }]);
  try {
    const resp = await fetch(`https://dev.vdocipher.com/api/videos/${encodeURIComponent(v.vdo_id)}/otp`, {
      method: 'POST', headers: { Authorization: 'Apisecret ' + cfg.VDOCIPHER_API_SECRET, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ttl: 300, annotate }),
    });
    const d = await resp.json();
    if (!resp.ok) throw new Error(d.message || 'Video service error');
    res.json({ otp: d.otp, playbackInfo: d.playbackInfo });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// --- live doubt sessions ---
function sessionVisible(user, s) { return s.product_id ? hasProduct(user, s.product_id) : hasAnyPaid(user); }

r.get('/live/list', (req, res) => {
  const t = now();
  const rows = db.prepare('SELECT id,title,starts_at,duration_min,platform,product_id,recording_video_id FROM live_sessions WHERE starts_at > ? ORDER BY starts_at').all(t - 30 * 86400000);
  res.json({ sessions: rows.filter(s => sessionVisible(req.user, s)).map(s => ({ ...s, joinOpensAt: s.starts_at - cfg.LIVE_JOIN_EARLY_MIN * 60000, endsAt: s.starts_at + s.duration_min * 60000 })), serverNow: t });
});

r.get('/live/:id/join', (req, res) => {
  const s = db.prepare('SELECT * FROM live_sessions WHERE id=?').get(Number(req.params.id));
  if (!s || !sessionVisible(req.user, s)) return res.status(404).json({ error: 'Session not found.' });
  const t = now();
  if (t < s.starts_at - cfg.LIVE_JOIN_EARLY_MIN * 60000) return res.status(409).json({ error: `The join link opens ${cfg.LIVE_JOIN_EARLY_MIN} minutes before the class.` });
  if (t > s.starts_at + s.duration_min * 60000 + 30 * 60000) return res.status(410).json({ error: 'This session has ended.' });
  logEvent(req.user.id, 'live_join', `session ${s.id}`, clientIp(req));
  res.json({ link: s.link });
});

module.exports = r;
