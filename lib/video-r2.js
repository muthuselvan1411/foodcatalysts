const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { R2StorageProvider } = require('./storage');
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
function files(dir, sub = '') {
  return fs.readdirSync(path.join(dir, sub), { withFileTypes: true }).flatMap(d => {
    const name = [sub, d.name].filter(Boolean).join('/');
    return d.isDirectory() ? files(dir, name) : name.endsWith('.m3u8') || name.endsWith('enc.key') || /(?:^|\/)seg\d+\.ts$/.test(name) ? [name] : [];
  });
}
async function uploadOutput(videoId, dir, storage = new R2StorageProvider()) {
  const names = files(dir).sort((a, b) => (a === 'index.m3u8' ? 2 : a.endsWith('.m3u8') ? 1 : 0) - (b === 'index.m3u8' ? 2 : b.endsWith('.m3u8') ? 1 : 0));
  for (const name of names) {
    const data = fs.readFileSync(path.join(dir, name)), key = `videos/${videoId}/v1/${name}`;
    const sha256 = hash(data);
    const type = name.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : name.endsWith('.ts') ? 'video/mp2t' : 'application/octet-stream';
    const old = await storage.getMetadata(key).catch(e => { if (e.name === 'NotFound' || e.$metadata?.httpStatusCode === 404) return null; throw e; });
    if (!old || old.size !== data.length || old.metadata?.sha256 !== sha256) await storage.upload(key, data, { contentType: type, metadata: { sha256 } });
    const actual = await storage.getMetadata(key);
    if (actual.size !== data.length || actual.metadata?.sha256 !== sha256) throw new Error(`R2 verification failed: ${name}`);
  }
  return names.length;
}
module.exports = { uploadOutput };
