const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

test('processing job recovers after restart and records completion', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-job-'));
  process.env.DATA_DIR = data;
  const { db } = require('../lib/db');
  const sourceDir = path.join(data, 'video-uploads'); fs.mkdirSync(sourceDir);
  const source = path.join(sourceDir, '1.mp4');
  try {
    await promisify(execFile)(require('ffmpeg-static'), ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24', '-t', '1', '-c:v', 'libx264', '-preset', 'ultrafast', source], { timeout: 30000 });
    db.prepare("INSERT INTO videos(id,title,status,created_at) VALUES (1,'Recovered','processing',?)").run(Date.now());
    require('../lib/video'); // startup discovers the persistent source and creates a job
    let ready = false;
    for (let i = 0; i < 100; i++) {
      const v = db.prepare('SELECT status,error FROM videos WHERE id=1').get();
      if (v.status === 'ready') { ready = true; break; }
      if (v.status === 'failed') throw new Error(v.error);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, 'video became ready');
    assert.equal(db.prepare('SELECT state FROM video_jobs WHERE video_id=1').get().state, 'completed');
    assert.equal(fs.existsSync(source), true, 'original source retained');
    assert.match(fs.readFileSync(path.join(data, 'videos', '1', 'index.m3u8'), 'utf8'), /q360\/index\.m3u8/);
  } finally { db.db.close(); fs.rmSync(data, { recursive: true, force: true }); }
});
