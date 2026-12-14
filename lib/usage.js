// Lightweight estimate of bytes delivered by the protected HLS segment route.
// This excludes other site traffic and must not be confused with the VPS provider's meter.
const { db } = require('./db');
db.exec(`CREATE TABLE IF NOT EXISTS video_traffic_monthly (
  month TEXT PRIMARY KEY, bytes INTEGER NOT NULL DEFAULT 0
)`);

let pending = 0;
const month = () => new Date().toISOString().slice(0, 7);
function record(bytes) {
  if (Number.isSafeInteger(bytes) && bytes > 0) pending += bytes;
}
function flush() {
  if (!pending) return;
  const bytes = pending;
  db.prepare('INSERT INTO video_traffic_monthly(month,bytes) VALUES (?,?) ON CONFLICT(month) DO UPDATE SET bytes=bytes+excluded.bytes').run(month(), bytes);
  pending -= bytes;
}
function current() {
  const row = db.prepare('SELECT bytes FROM video_traffic_monthly WHERE month=?').get(month());
  return (row ? row.bytes : 0) + pending;
}
setInterval(() => { try { flush(); } catch (e) { console.error('Video traffic counter:', e.message); } }, 60000).unref();
module.exports = { record, flush, current };
