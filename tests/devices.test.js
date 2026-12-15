const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

test('another device must wait for logout; device history has no cap', async () => {
  const root = path.join(__dirname, '..'), data = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-device-'));
  const port = 39000 + Math.floor(Math.random() * 1000), base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, DATA_DIR: data, PORT: String(port), NODE_ENV: 'test', LIVE_SITE: 'false', MAX_DEVICES: '2', SINGLE_SESSION: 'false', GMAIL_ADDRESS: '', GMAIL_APP_PASSWORD: '', RESEND_API_KEY: '' };
  let server;
  function client(ua) {
    const jar = {};
    async function call(method, url, body) {
      const headers = { 'user-agent': ua, cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
      if (body) headers['content-type'] = 'application/json';
      const response = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
      for (const cookie of response.headers.getSetCookie()) { const [pair] = cookie.split(';'); const i = pair.indexOf('='); jar[pair.slice(0, i)] = pair.slice(i + 1); }
      return { status: response.status, data: await response.json() };
    }
    return { get: url => call('GET', url), post: (url, body) => call('POST', url, body) };
  }
  async function signIn(c, name) {
    assert.equal((await c.post('/api/account/email-otp/send', { email: 'device@example.com' })).status, 200);
    return c.post('/api/account/email-otp/verify', { email: 'device@example.com', code: '123456', mode: name ? 'signup' : 'login', ...(name ? { name, password: 'ExamplePass123!' } : {}) });
  }
  try {
    execFileSync(process.execPath, [path.join(root, 'scripts/first_run.js')], { env, stdio: 'ignore' });
    server = spawn(process.execPath, [path.join(root, 'server.js')], { env, stdio: 'ignore' });
    let ready = false;
    for (let i = 0; i < 100; i++) { try { ready = (await fetch(base + '/healthz')).ok; if (ready) break; } catch (_) {} await new Promise(resolve => setTimeout(resolve, 100)); }
    assert.ok(ready, 'server started');
    const loginPage = await (await fetch(base + '/login')).text();
    const signupPage = await (await fetch(base + '/signup')).text();
    assert.match(loginPage, /Welcome back/);
    assert.match(loginPage, /Log in with an email code/);
    assert.match(signupPage, /Create your account/);
    assert.match(signupPage, /Create password/);
    const unknown = client('Mozilla/5.0 (Linux; Android 14) Chrome/131.0');
    assert.equal((await unknown.post('/api/account/email-otp/send', { email: 'unknown@example.com' })).status, 200);
    assert.equal((await unknown.post('/api/account/email-otp/verify', { email: 'unknown@example.com', code: '123456', mode: 'login' })).status, 404);
    const adminA = client('Mozilla/5.0 (Windows NT 10.0) Chrome/131.0'), adminB = client('Mozilla/5.0 (Mac OS X) Safari/605.1');
    const adminLogin = { ident: 'admin@foodcatalysts.local', password: 'Admin@12345' };
    assert.equal((await adminA.post('/api/account/login', adminLogin)).status, 200);
    assert.equal((await adminB.post('/api/account/login', adminLogin)).status, 401);
    assert.equal((await adminA.post('/api/account/logout', {})).status, 200);
    assert.equal((await adminB.post('/api/account/login', adminLogin)).status, 200);
    const a = client('Mozilla/5.0 (Linux; Android 14) Chrome/131.0'), b = client('Mozilla/5.0 (Windows NT 10.0) Chrome/131.0'), c = client('Mozilla/5.0 (iPhone) Safari/604.1');
    assert.equal((await signIn(a, 'Device Student')).status, 200);
    assert.equal((await b.post('/api/account/login', { ident: 'device@example.com', password: 'ExamplePass123!' })).status, 401);
    assert.equal((await signIn(b)).status, 403);
    assert.equal((await a.get('/api/me/dashboard')).status, 200);
    assert.equal((await a.post('/api/account/logout', {})).status, 200);
    assert.equal((await b.post('/api/account/email-otp/verify', { email: 'device@example.com', code: '123456', mode: 'login' })).status, 200);
    assert.equal((await b.post('/api/account/login', { ident: 'device@example.com', password: 'ExamplePass123!' })).status, 200);
    assert.equal((await a.get('/api/me/dashboard')).status, 401);
    assert.equal((await b.get('/api/me/dashboard')).status, 200);
    const me = await b.get('/api/account/me');
    assert.equal(me.data.devices.length, 2);
    assert.equal(me.data.devices.filter(d => d.active).length, 1);
    assert.ok(me.data.devices.every(d => d.last_seen && d.last_ip));
    assert.equal((await signIn(c)).status, 403);
    assert.equal((await b.get('/api/me/dashboard')).status, 200);
    assert.equal((await b.post('/api/account/logout', {})).status, 200);
    assert.equal((await c.post('/api/account/email-otp/verify', { email: 'device@example.com', code: '123456', mode: 'login' })).status, 200);
    const after = await c.get('/api/account/me');
    assert.equal(after.data.devices.length, 3);
    assert.equal(after.data.devices.filter(d => d.active).length, 1);
    assert.equal(after.data.devices.find(d => d.active).current, true);
  } finally {
    if (server) server.kill();
    await new Promise(resolve => setTimeout(resolve, 200));
    fs.rmSync(data, { recursive: true, force: true });
  }
});
