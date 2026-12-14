// Verify one copied HLS asset before switching its delivery path. Keeps original files for rollback.
// node scripts/activate_r2_video.js VIDEO_ID             verify only
// node scripts/activate_r2_video.js VIDEO_ID --apply     activate after staging playback tests
// node scripts/activate_r2_video.js VIDEO_ID --local     roll back to local files
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cfg = require('../lib/config');
const { db } = require('../lib/db');
const { R2StorageProvider } = require('../lib/storage');
function files(dir, sub = '') {
  return fs.readdirSync(path.join(dir, sub), { withFileTypes: true }).flatMap(d => {
    const name = [sub, d.name].filter(Boolean).join('/');
    return d.isDirectory() ? files(dir, name) : name === 'index.m3u8' || name.endsWith('/index.m3u8') || name === 'enc.key' || name.endsWith('/enc.key') || /(?:^|\/)seg\d+\.ts$/.test(name) ? [name] : [];
  });
}

async function main() {
  const id = Number(process.argv[2]);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Supply a positive video ID.');
  const video = db.prepare("SELECT id,title,status,source,storage FROM videos WHERE id=?").get(id);
  if (!video || video.source !== 'hls' || video.status !== 'ready') throw new Error('A ready HLS video is required.');
  if (process.argv.includes('--local')) {
    const dir = path.join(cfg.DATA_DIR, 'videos', String(id));
    if (!fs.existsSync(path.join(dir, 'index.m3u8')) || !fs.existsSync(path.join(dir, 'enc.key'))) throw new Error('Local playlist or key missing; rollback refused.');
    db.prepare("UPDATE videos SET storage='local' WHERE id=?").run(id);
    console.log(`Video ${id} now uses local files.`); return;
  }
  const dir = path.join(cfg.DATA_DIR, 'videos', String(id));
  const names = files(dir);
  if (!names.includes('index.m3u8') || !names.some(n => n.endsWith('enc.key')) || !names.some(n => n.endsWith('.ts'))) throw new Error('Local HLS asset is incomplete.');
  const storage = new R2StorageProvider();
  let checked = 0;
  for (const name of names) {
    let data = fs.readFileSync(path.join(dir, name));
    if (name === 'index.m3u8') data = Buffer.from(data.toString('utf8').replace('URI="KEYURI"', 'URI="enc.key"'));
    const expected = crypto.createHash('sha256').update(data).digest('hex');
    const actual = await storage.getMetadata(`videos/${id}/v1/${name}`);
    if (actual.size !== data.length || actual.metadata?.sha256 !== expected) throw new Error(`R2 mismatch: ${name}`);
    checked++;
  }
  const signed = await storage.createDownloadUrl(`videos/${id}/v1/${names.find(n => n.endsWith('.ts'))}`);
  if (!signed.startsWith('https://')) throw new Error('Could not sign R2 object URL.');
  console.log(`Verified ${checked} R2 objects for video ${id}. Current delivery: ${video.storage}.`);
  if (process.argv.includes('--apply')) {
    db.prepare("UPDATE videos SET storage='r2' WHERE id=?").run(id);
    console.log('R2 delivery activated. Local files retained for rollback.');
  } else console.log('Dry run only. Run with --apply after browser playback checks.');
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
