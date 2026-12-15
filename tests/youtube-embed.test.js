const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

test('YouTube class embeds send the site origin required by YouTube', async () => {
  const root = path.join(__dirname, '..');
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-youtube-'));
  const port = 3943;
  const env = { ...process.env, DATA_DIR: data, PORT: String(port), NODE_ENV: 'test', LIVE_SITE: '' };
  execFileSync(process.execPath, [path.join(root, 'scripts/first_run.js')], { env, stdio: 'ignore' });
  process.env.DATA_DIR = data;
  process.env.NODE_ENV = 'test';
  const { db } = require('../lib/db');
  db.prepare("INSERT INTO links(category,title,url,ord) VALUES ('series','Embed test','https://www.youtube.com/watch?v=abcdefghijk',1)").run();
  const server = spawn(process.execPath, [path.join(root, 'server.js')], { env, stdio: 'ignore' });
  try {
    let response;
    for (let i = 0; i < 100; i++) { try { response = await fetch(`http://localhost:${port}/youtube-classes`); break; } catch {} await new Promise(r => setTimeout(r, 100)); }
    assert.equal(response?.status, 200);
    assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    const html = await response.text();
    assert.match(html, /youtube-nocookie\.com\/embed\/abcdefghijk/);
    assert.match(html, /<iframe[^>]+referrerpolicy="strict-origin-when-cross-origin"/);
  } finally {
    server.kill();
    await new Promise(r => server.once('close', r));
    db.db.close();
    fs.rmSync(data, { recursive: true, force: true });
  }
});
