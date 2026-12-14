// Persistent single-job HLS processing queue for the 2-core VPS.
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const cfg = require('./config');
const { db, now } = require('./db');
const { encodeAdaptive } = require('./adaptive-video');

const dirOf = id => path.join(cfg.DATA_DIR, 'videos', String(id));
const inputDir = path.join(cfg.DATA_DIR, 'video-uploads');
const inputOf = id => path.join(inputDir, `${id}.mp4`);
let running = false, activeProcess = null, activeVideo = null, shuttingDown = false, wakeTimer = null;

function enqueue(videoId, sourceKey = null) {
  const t = now();
  db.prepare(`INSERT INTO video_jobs(video_id,state,source_key,created_at,updated_at) VALUES (?,'pending',?,?,?)
    ON CONFLICT(video_id) DO UPDATE SET state='pending',source_key=COALESCE(excluded.source_key,video_jobs.source_key),progress_pct=0,retry_at=0,error=NULL,updated_at=excluded.updated_at`)
    .run(videoId, sourceKey, t, t);
  run();
}
function pendingCount() { return db.prepare("SELECT COUNT(*) c FROM video_jobs WHERE state IN ('pending','running')").get().c; }
function shutdown() { shuttingDown = true; clearTimeout(wakeTimer); if (activeProcess) activeProcess.kill('SIGTERM'); }
function cancel(videoId) {
  const job = db.prepare('SELECT state FROM video_jobs WHERE video_id=?').get(videoId);
  if (!job || !['pending', 'running'].includes(job.state)) return false;
  db.prepare("UPDATE video_jobs SET state='cancelled',error='Cancelled by admin',updated_at=?,lease_until=NULL WHERE video_id=?").run(now(), videoId);
  db.prepare("UPDATE videos SET status='failed',error='Processing cancelled by admin' WHERE id=?").run(videoId);
  if (activeVideo === videoId && activeProcess) activeProcess.kill('SIGTERM');
  return true;
}
function claim() {
  return db.transaction(() => {
    const job = db.prepare("SELECT video_id,attempts,source_key FROM video_jobs WHERE state='pending' AND retry_at<=? ORDER BY created_at LIMIT 1").get(now());
    if (!job) return null;
    db.prepare("UPDATE video_jobs SET state='running',attempts=attempts+1,lease_until=?,updated_at=? WHERE video_id=? AND state='pending'").run(now() + 60000, now(), job.video_id);
    return { videoId: job.video_id, attempts: job.attempts + 1, sourceKey: job.source_key };
  })();
}
function schedule() {
  clearTimeout(wakeTimer);
  if (shuttingDown || running) return;
  const next = db.prepare("SELECT MIN(retry_at) t FROM video_jobs WHERE state='pending'").get().t;
  if (next !== null) wakeTimer = setTimeout(run, Math.max(100, next - now())).unref();
}
async function run() {
  if (shuttingDown || running) return;
  const job = claim(); if (!job) { schedule(); return; }
  running = true; activeVideo = job.videoId;
  const { videoId, attempts, sourceKey } = job, input = inputOf(videoId), dir = dirOf(videoId);
  let lastWrite = 0;
  try {
    if (!fs.existsSync(input) && sourceKey) {
      const storage = new (require('./storage').R2StorageProvider)();
      const meta = await storage.getMetadata(sourceKey);
      const free = fs.statfsSync(cfg.DATA_DIR); if (free.bavail * free.bsize < meta.size * 3 + 512 * 1024 * 1024) throw new Error('Not enough free disk space to download and process video.');
      const partial = input + '.partial';
      try { await pipeline(await storage.download(sourceKey), fs.createWriteStream(partial));
        if (fs.statSync(partial).size !== meta.size) throw new Error('Source download size mismatch.');
        fs.renameSync(partial, input);
      } finally { fs.rmSync(partial, { force: true }); }
    }
    if (!fs.existsSync(input)) throw new Error('Uploaded source is missing.');
    const free = fs.statfsSync(cfg.DATA_DIR); if (free.bavail * free.bsize < fs.statSync(input).size * 2 + 512 * 1024 * 1024) throw new Error('Not enough free disk space for processing.');
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const result = await encodeAdaptive(videoId, input, dir, {
      active: process => { activeProcess = process; },
      onProgress: p => {
        if (now() - lastWrite < 3000) return; lastWrite = now();
        const m = String(p.time).match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
        const seconds = m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0;
        const pct = Math.min(99, Math.max(0, Math.round(100 * (p.index + seconds / Math.max(1, p.duration)) / p.total)));
        db.prepare("UPDATE video_jobs SET progress_pct=?,lease_until=?,updated_at=? WHERE video_id=? AND state='running'").run(pct, now() + 60000, now(), videoId);
      },
    });
    if (shuttingDown || db.prepare('SELECT state FROM video_jobs WHERE video_id=?').get(videoId).state === 'cancelled') return;
    if (sourceKey) await require('./video-r2').uploadOutput(videoId, dir);
    db.prepare("UPDATE videos SET status='ready',storage=?,duration_s=?,error=NULL WHERE id=?").run(sourceKey ? 'r2' : 'local', result.duration, videoId);
    db.prepare("UPDATE video_jobs SET state='completed',progress_pct=100,lease_until=NULL,error=NULL,updated_at=? WHERE video_id=?").run(now(), videoId);
  } catch (e) {
    if (!shuttingDown) {
      const state = db.prepare('SELECT state FROM video_jobs WHERE video_id=?').get(videoId)?.state;
      if (state !== 'cancelled') {
        const error = String(e.message).slice(0, 400);
        if (attempts < 3 && (fs.existsSync(input) || sourceKey)) {
          db.prepare("UPDATE video_jobs SET state='pending',retry_at=?,lease_until=NULL,error=?,updated_at=? WHERE video_id=?")
            .run(now() + Math.min(60000, 5000 * 2 ** (attempts - 1)), error, now(), videoId);
        } else {
          db.prepare("UPDATE video_jobs SET state='failed',lease_until=NULL,error=?,updated_at=? WHERE video_id=?").run(error, now(), videoId);
          db.prepare("UPDATE videos SET status='failed',error=? WHERE id=?").run(error, videoId);
        }
      }
    }
  } finally {
    activeProcess = null; activeVideo = null; running = false;
    if (!shuttingDown) run();
  }
}

// A process crash can leave a running lease. Only one site process is supported on this SQLite VPS.
fs.mkdirSync(inputDir, { recursive: true });
for (const v of db.prepare("SELECT id FROM videos WHERE status='processing' AND source='hls'").all()) {
  const existing = db.prepare('SELECT state,source_key FROM video_jobs WHERE video_id=?').get(v.id);
  const completedUpload = db.prepare("SELECT object_key FROM video_upload_sessions WHERE video_id=? AND state='completed'").get(v.id);
  if (fs.existsSync(inputOf(v.id)) || existing?.source_key || completedUpload?.object_key) {
    const job = existing;
    if (!job) enqueue(v.id, completedUpload?.object_key || null);
    else if (job.state === 'running') db.prepare("UPDATE video_jobs SET state='pending',lease_until=NULL,retry_at=0,updated_at=? WHERE video_id=?").run(now(), v.id);
  } else {
    db.prepare("UPDATE videos SET status='failed',error='Uploaded source missing after restart' WHERE id=?").run(v.id);
    db.prepare("UPDATE video_jobs SET state='failed',error='Uploaded source missing after restart',lease_until=NULL WHERE video_id=?").run(v.id);
  }
}
run();
module.exports = { enqueue, dirOf, inputOf, pendingCount, shutdown, cancel };
