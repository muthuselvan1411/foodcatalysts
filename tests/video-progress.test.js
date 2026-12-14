const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

test('seek to end does not complete a lecture without watched time', async () => {
  const root = path.join(__dirname, '..'), data = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-progress-'));
  const port = 40500 + Math.floor(Math.random() * 500), base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, DATA_DIR: data, PORT: String(port), NODE_ENV: 'test', LIVE_SITE: 'false' };
  let server;
  try {
    execFileSync(process.execPath, [path.join(root, 'scripts/first_run.js')], { env, stdio: 'ignore' });
    const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(path.join(data, 'platform.db'));
    db.prepare("INSERT INTO videos(id,title,status,source,duration_s,created_at) VALUES (100,'Test','ready','hls',100,?)").run(Date.now()); db.close();
    const dir = path.join(data, 'videos', '100'); fs.mkdirSync(path.join(dir, 'q360'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.m3u8'), '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=500000,RESOLUTION=640x360\nq360/index.m3u8\n');
    fs.writeFileSync(path.join(dir, 'q360', 'index.m3u8'), '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="enc.key"\n#EXTINF:6,\nseg00000.ts\n#EXT-X-ENDLIST\n');
    fs.writeFileSync(path.join(dir, 'q360', 'enc.key'), Buffer.alloc(16, 1)); fs.writeFileSync(path.join(dir, 'q360', 'seg00000.ts'), Buffer.from('segment'));
    server = spawn(process.execPath, [path.join(root, 'server.js')], { env, stdio: 'ignore' });
    for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch (_) {} await new Promise(r => setTimeout(r, 100)); }
    let cookie = '';
    async function call(method, url, body) {
      const r = await fetch(base + url, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
      for (const c of r.headers.getSetCookie()) cookie += (cookie ? '; ' : '') + c.split(';')[0];
      return { status: r.status, data: await r.json() };
    }
    assert.equal((await call('POST', '/api/account/login', { ident: 'admin@foodcatalysts.local', password: 'Admin@12345' })).status, 200);
    const d = new DatabaseSync(path.join(data, 'platform.db'));
    d.prepare('INSERT INTO video_renditions(video_id,height,width,bitrate,size_bytes,segment_count) VALUES (100,360,640,500000,7,1)').run(); d.close();
    const master = await fetch(base + '/api/video/100/index.m3u8', { headers: { cookie } });
    assert.equal(master.status, 200); assert.match(await master.text(), /\/api\/video\/100\/hls\/q360\/index\.m3u8/);
    const variant = await fetch(base + '/api/video/100/hls/q360/index.m3u8', { headers: { cookie } });
    assert.equal(variant.status, 200); assert.match(await variant.text(), /\/api\/video\/100\/hls\/q360\/seg\/seg00000\.ts/);
    assert.equal((await fetch(base + '/api/video/100/hls/q360/key', { headers: { cookie } })).status, 200);
    assert.equal((await call('POST', '/api/video/100/progress', { position: 99, duration: 100, played: 0, ended: true })).data.done, false);
    const p = await call('GET', '/api/video/100/progress'); assert.equal(p.data.position, 99); assert.equal(p.data.done, false);
  } finally { if (server) server.kill(); await new Promise(r => setTimeout(r, 200)); fs.rmSync(data, { recursive: true, force: true }); }
});
