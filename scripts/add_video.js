// Adds a video from a file already on the server (handy for big files or many videos).
// Usage: node scripts/add_video.js path/to/video.mp4 "Title" [--free] [--day N] [--chapter "Unit 5"]
// The site must NOT be running this same job at the same time; processing runs right here and the script waits.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { db, now } = require('../lib/db');
const { enqueue } = require('../lib/video');

const [file, title, ...rest] = process.argv.slice(2);
if (!file || !title || !fs.existsSync(file)) { console.log('Usage: node scripts/add_video.js video.mp4 "Title" [--free] [--day N] [--chapter "Unit 5"]'); process.exit(1); }
const flag = n => rest.includes(n);
const val = n => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : null; };
const ch = val('--chapter') ? db.prepare('SELECT id FROM chapters WHERE unit=?').get(val('--chapter')) : null;
const id = Number(db.prepare("INSERT INTO videos(title,chapter_id,source,status,free,created_at) VALUES (?,?,'hls','processing',?,?)").run(title, ch ? ch.id : null, flag('--free') ? 1 : 0, now()).lastInsertRowid);
const tmp = path.join(os.tmpdir(), `fcvid_${id}.mp4`);
fs.copyFileSync(file, tmp);              // the original stays where it is
if (val('--day')) db.prepare('UPDATE quiz_days SET video_id=? WHERE day=?').run(id, Number(val('--day')));
console.log(`Processing video ${id}: ${title} …`);
enqueue(id, tmp);
const t = setInterval(() => {
  const v = db.prepare('SELECT status, error, duration_s FROM videos WHERE id=?').get(id);
  if (v.status !== 'processing') { clearInterval(t); console.log(v.status === 'ready' ? `Ready (${Math.round(v.duration_s / 60)} min).` : 'Failed: ' + v.error); process.exit(v.status === 'ready' ? 0 : 1); }
}, 2000);
