const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-webhook-'));
const port = 3942;
const base = `http://localhost:${port}`;
const secret = 'test-webhook-secret';
const env = { ...process.env, DATA_DIR: data, PORT: String(port), NODE_ENV: 'test', LIVE_SITE: '', RAZORPAY_KEY_ID: '', RAZORPAY_WEBHOOK_SECRET: secret, STORAGE_PROVIDER: 'local' };

test('signed payment and refund webhooks record one purchase and exact refunds', async () => {
  execFileSync(process.execPath, [path.join(root, 'scripts/first_run.js')], { env, stdio: 'ignore' });
  const server = spawn(process.execPath, [path.join(root, 'server.js')], { env, stdio: 'ignore' });
  const jar = {};
  const call = async (url, body) => {
    const response = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') }, body: JSON.stringify(body) });
    for (const c of response.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    return { status: response.status, body: await response.json() };
  };
  const webhook = async (event, payload, signed = true) => {
    const body = JSON.stringify({ event, payload });
    const signature = signed ? crypto.createHmac('sha256', secret).update(body).digest('hex') : 'bad';
    return fetch(base + '/api/pay/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': signature }, body });
  };
  let db;
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) { try { if ((await fetch(base)).ok) { ready = true; break; } } catch {} await new Promise(r => setTimeout(r, 100)); }
    assert.ok(ready, 'test server starts');
    assert.equal((await call('/api/account/email-otp/send', { email: 'webhook@example.com' })).status, 200);
    assert.equal((await call('/api/account/email-otp/verify', { email: 'webhook@example.com', code: '123456', mode: 'signup', name: 'Webhook Buyer', password: 'WebhookPass123!' })).status, 200);
    const checkout = await call('/api/shop/checkout', { agree: true, items: ['ch1-v1'], bill: { name: 'Webhook Buyer', email: 'webhook@example.com', state: 'Tamil Nadu' } });
    assert.equal(checkout.status, 200);
    process.env.DATA_DIR = data;
    process.env.NODE_ENV = 'test';
    ({ db } = require('../lib/db'));
    const order = db.prepare('SELECT * FROM orders WHERE order_no=?').get(checkout.body.orderNo);
    assert.ok(order && order.amount_paise > 0);
    db.prepare("UPDATE orders SET mode='live', rp_order_id='order_webhook_test' WHERE id=?").run(order.id);
    const payment = { payment: { entity: { order_id: 'order_webhook_test', id: 'pay_webhook_test', amount: order.amount_paise } } };
    assert.equal((await webhook('payment.captured', payment, false)).status, 400);
    assert.equal(db.prepare('SELECT status FROM orders WHERE id=?').get(order.id).status, 'created');
    assert.equal((await webhook('payment.captured', payment)).status, 200);
    assert.equal((await webhook('payment.captured', payment)).status, 200);
    assert.equal(db.prepare('SELECT status FROM orders WHERE id=?').get(order.id).status, 'paid');
    assert.equal(db.prepare('SELECT COUNT(*) n FROM entitlements WHERE user_id=? AND ref LIKE ?').get(order.user_id, 'pay_webhook_test#%').n, 1);
    const partial = { refund: { entity: { id: 'rf_webhook_partial', payment_id: 'pay_webhook_test', amount: 100 } } };
    assert.equal((await webhook('refund.processed', partial)).status, 200);
    assert.equal((await webhook('refund.processed', partial)).status, 200);
    let state = db.prepare('SELECT refund_status,refund_paise FROM orders WHERE id=?').get(order.id);
    assert.deepEqual({ ...state }, { refund_status: 'partial', refund_paise: 100 });
    assert.equal(db.prepare('SELECT revoked FROM entitlements WHERE user_id=? AND ref LIKE ?').get(order.user_id, 'pay_webhook_test#%').revoked, 0);
    const rest = { refund: { entity: { id: 'rf_webhook_rest', payment_id: 'pay_webhook_test', amount: order.amount_paise - 100 } } };
    assert.equal((await webhook('refund.processed', rest)).status, 200);
    state = db.prepare('SELECT refund_status,refund_paise FROM orders WHERE id=?').get(order.id);
    assert.deepEqual({ ...state }, { refund_status: 'refunded', refund_paise: order.amount_paise });
    assert.equal(db.prepare('SELECT revoked FROM entitlements WHERE user_id=? AND ref LIKE ?').get(order.user_id, 'pay_webhook_test#%').revoked, 1);
  } finally {
    server.kill();
    await new Promise(r => server.once('close', r));
    if (db) db.db.close();
    fs.rmSync(data, { recursive: true, force: true });
  }
});
