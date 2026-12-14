const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

test('new HLS encodes three encrypted renditions without upscaling', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-adaptive-'));
  process.env.DATA_DIR = root;
  const { db } = require('../lib/db');
  const { encodeAdaptive } = require('../lib/adaptive-video');
  const ffmpeg = require('ffmpeg-static');
  const input = path.join(root, 'source.mp4'), output = path.join(root, 'videos', '1');
  try {
    await promisify(execFile)(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=24', '-t', '1', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', input], { timeout: 30000 });
    db.prepare("INSERT INTO videos(id,title,status,created_at) VALUES (1,'Test','processing',?)").run(Date.now());
    fs.mkdirSync(output, { recursive: true });
    const result = await encodeAdaptive(1, input, output);
    assert.deepEqual(result.variants.map(v => v.height), [360, 480, 720]);
    const master = fs.readFileSync(path.join(output, 'index.m3u8'), 'utf8');
    assert.match(master, /q360\/index\.m3u8/); assert.match(master, /q720\/index\.m3u8/);
    for (const height of [360, 480, 720]) {
      const dir = path.join(output, `q${height}`);
      assert.equal(fs.statSync(path.join(dir, 'enc.key')).size, 16);
      assert.match(fs.readFileSync(path.join(dir, 'index.m3u8'), 'utf8'), /#EXT-X-ENDLIST/);
      assert.ok(fs.readdirSync(dir).some(n => /^seg\d+\.ts$/.test(n)));
    }
    assert.notDeepEqual(fs.readFileSync(path.join(output, 'q360', 'enc.key')), fs.readFileSync(path.join(output, 'q480', 'enc.key')));
    assert.equal(db.prepare('SELECT COUNT(*) c FROM video_renditions WHERE video_id=1').get().c, 3);
    assert.equal(fs.existsSync(input), true);
  } finally { db.db.close(); fs.rmSync(root, { recursive: true, force: true }); }
});
