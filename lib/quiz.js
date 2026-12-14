// Free 30-day Telegram quiz: when each day's live quiz starts and ends (India time).
// The live quiz starts at QUIZ_TIME (e.g. "8:00 PM IST") and is treated as over QUIZ_LIVE_MINUTES later (default 30:
// 30 questions × 30 seconds, plus time to announce the toppers). After that the day's materials can be added and shown.
const cfg = require('./config');

function quizClock() {
  const m = String(cfg.QUIZ_TIME || '').match(/(\d{1,2})(?:[:.](\d{2}))?\s*(AM|PM)?/i);
  if (!m) return { h: 20, min: 0 };
  let h = Number(m[1]); const min = Number(m[2] || 0), ap = (m[3] || '').toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  return { h: Math.min(h, 23), min: Math.min(min, 59) };
}
const LIVE_MIN = () => Math.max(5, Number(process.env.QUIZ_LIVE_MINUTES) || 30);
const pad = n => String(n).padStart(2, '0');

function liveStart(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return null;
  const { h, min } = quizClock();
  return new Date(`${date}T${pad(h)}:${pad(min)}:00+05:30`).getTime();
}
function liveEnd(date) { const s = liveStart(date); return s == null ? null : s + LIVE_MIN() * 60000; }
// upcoming | live | ended
function dayState(date, at = Date.now()) {
  const s = liveStart(date); if (s == null) return 'upcoming';
  return at < s ? 'upcoming' : at < s + LIVE_MIN() * 60000 ? 'live' : 'ended';
}

// tests and videos attached to a day whose live quiz has not ended yet: hidden from students until then
function waiting(db) {
  const tests = new Set(), videos = new Set();
  for (const d of db.prepare('SELECT quiz_date, test_id, video_id FROM quiz_days WHERE test_id IS NOT NULL OR video_id IS NOT NULL').all()) {
    if (dayState(d.quiz_date) === 'ended') continue;
    if (d.test_id) tests.add(d.test_id);
    if (d.video_id) videos.add(d.video_id);
  }
  return { tests, videos };
}

module.exports = { liveStart, liveEnd, dayState, LIVE_MIN, waiting };
