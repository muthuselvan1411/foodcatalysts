// Inventory existing HLS and optionally copy it to private R2. Never deletes source or switches playback.
// node scripts/migrate_media.js             dry run
// node scripts/migrate_media.js --apply     requires R2 credentials and uploads verified objects
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cfg = require('../lib/config');
const { db } = require('../lib/db');
const { R2StorageProvider } = require('../lib/storage');

const apply = process.argv.includes('--apply');
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
function type(name) { return name.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : name.endsWith('.ts') ? 'video/mp2t' : 'application/octet-stream'; }
function files(dir, sub = '') {
  return fs.readdirSync(path.join(dir, sub), { withFileTypes: true }).flatMap(d => {
    const name = [sub, d.name].filter(Boolean).join('/');
    return d.isDirectory() ? files(dir, name) : name === 'index.m3u8' || name.endsWith('/index.m3u8') || name === 'enc.key' || name.endsWith('/enc.key') || /(?:^|\/)seg\d+\.ts$/.test(name) ? [name] : [];
  });
}
async function run() {
  const storage = apply ? new R2StorageProvider() : null;
  const report = { mode: apply ? 'copy' : 'dry-run', videos: [], totalBytes: 0, uploaded: 0, skipped: 0, errors: [] };
  for (const v of db.prepare("SELECT id,title FROM videos WHERE source='hls' AND status='ready' ORDER BY id").all()) {
    const dir = path.join(cfg.DATA_DIR, 'videos', String(v.id));
    const names = fs.existsSync(dir) ? files(dir).sort((a, b) => (a === 'index.m3u8' ? 2 : a.endsWith('index.m3u8') ? 1 : 0) - (b === 'index.m3u8' ? 2 : b.endsWith('index.m3u8') ? 1 : 0) || a.localeCompare(b)) : [];
    if (!names.includes('index.m3u8') || !names.some(n => n.endsWith('enc.key')) || !names.some(n => n.endsWith('.ts'))) { report.errors.push(`video ${v.id}: missing playlist, key or segments`); continue; }
    const entry = { id: v.id, title: v.title, objects: names.length, bytes: 0 };
    for (const name of names) {
      if (name.endsWith('index.m3u8') && report.errors.some(x => x.startsWith(`videos/${v.id}/v1/`) || x.startsWith(`video ${v.id}:`))) { report.errors.push(`video ${v.id}: playlist withheld after earlier error`); break; }
      const file = path.join(dir, name), key = `videos/${v.id}/v1/${name}`;
      let data = fs.readFileSync(file);
      if (name === 'index.m3u8') {
        const playlist = data.toString('utf8');
        data = Buffer.from(playlist.replace('URI="KEYURI"', 'URI="enc.key"'));
      }
      const sha256 = hash(data); entry.bytes += data.length; report.totalBytes += data.length;
      if (!storage) continue;
      try {
        const old = await storage.getMetadata(key).catch(e => { if (e.name === 'NotFound' || e.$metadata?.httpStatusCode === 404) return null; throw e; });
        if (old && old.size === data.length && old.metadata?.sha256 === sha256) { report.skipped++; continue; }
        await storage.upload(key, data, { contentType: type(name), metadata: { sha256 } });
        const got = await storage.getMetadata(key);
        if (got.size !== data.length || got.metadata?.sha256 !== sha256) throw new Error('uploaded object verification failed');
        report.uploaded++;
      } catch (e) { report.errors.push(`${key}: ${e.message}`); }
    }
    report.videos.push(entry);
  }
  console.log(JSON.stringify(report, null, 2));
  if (report.errors.length) process.exitCode = 1;
}
run().catch(e => { console.error('Migration stopped:', e.message); process.exitCode = 1; });
