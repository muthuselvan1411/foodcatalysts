// Shop API: catalogue, cart quote, upsell, checkout, payment (real Razorpay or a DEMO simulation), orders.
const express = require('express');
const crypto = require('crypto');
const { db, now, getSetting, logEvent } = require('../lib/db');
const { requireUser, clientIp } = require('../lib/auth');
const store = require('../lib/store');
const cfg = require('../lib/config');

const r = express.Router();

// DEMO payments run only while no real Razorpay keys are set, so they can never be used on the live site.
const demoPay = () => !cfg.LIVE_SITE && !cfg.RAZORPAY_KEY_ID && getSetting('demo_payments') === '1';
const payMode = () => (cfg.RAZORPAY_KEY_ID ? 'live' : demoPay() ? 'demo' : 'off');

const INDIAN_STATES = ['Tamil Nadu', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'];

const uid = req => (req.user ? req.user.id : null);
const lines = s => String(s || '').split('\n').map(x => x.trim()).filter(Boolean);

r.get('/config', (req, res) => {
  const saved = req.user ? db.prepare('SELECT state FROM users WHERE id=?').get(req.user.id) : null;
  res.json({ mode: payMode(), testMode: /^rzp_test_/.test(cfg.RAZORPAY_KEY_ID), states: INDIAN_STATES, homeState: getSetting('home_state'), myState: saved && saved.state, gst: getSetting('gst_registered') === '1', user: req.user || null });
});

r.get('/catalog', (req, res) => {
  const ctx = req.user ? { owned: store.ownedIds(req.user.id), paid: store.paidMap(req.user.id) } : undefined;
  const ps = db.prepare('SELECT * FROM products WHERE active=1 AND slug IS NOT NULL ORDER BY ord, id').all();
  res.json({ products: ps.map(p => store.publicProduct(p, uid(req), ctx)) });
});

r.get('/product/:slug', (req, res) => {
  const p = store.bySlug(req.params.slug);
  if (!p || !p.active) return res.status(404).json({ error: 'Not found.' });
  const ctx = req.user ? { owned: store.ownedIds(req.user.id), paid: store.paidMap(req.user.id) } : undefined;
  const fbt = (p.fbt || '').split(',').map(s => store.bySlug(s.trim())).filter(x => x && x.active).map(x => store.publicProduct(x, uid(req), ctx));
  res.json({ product: { ...store.publicProduct(p, uid(req), ctx), features: lines(p.features_md) }, fbt, upsell: store.upsellFor(uid(req), p.slug) });
});

r.get('/upsell/:slug', (req, res) => res.json({ upsell: store.upsellFor(uid(req), req.params.slug) }));

// cart → prices (the browser never decides a price)
r.post('/quote', (req, res) => {
  const b = req.body || {};
  const q = store.quote(uid(req), Array.isArray(b.items) ? b.items.slice(0, 40) : [], { coupon: b.coupon, bump: !!b.bump, oto: b.oto });
  res.json({ quote: q, mode: payMode() });
});

async function razorpay(pathname, body) {
  const auth = Buffer.from(`${cfg.RAZORPAY_KEY_ID}:${cfg.RAZORPAY_KEY_SECRET}`).toString('base64');
  const resp = await fetch('https://api.razorpay.com/v1' + pathname, {
    method: 'POST', headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  const data = await resp.json();
  if (!resp.ok) throw new Error((data.error && data.error.description) || 'Razorpay error');
  return data;
}

// checkout: create our order, then a Razorpay order (or the DEMO window)
const recent = new Map();
r.post('/checkout', requireUser, async (req, res) => {
  const b = req.body || {}, bill = b.bill || {};
  const t = now(), k = req.user.id, arr = (recent.get(k) || []).filter(x => t - x < 600000);
  if (arr.length > 15) return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
  arr.push(t); recent.set(k, arr);
  if (!b.agree) return res.status(400).json({ error: 'Please tick "I agree to the Terms and Refund Policy".' });
  const name = String(bill.name || req.user.name).trim().slice(0, 80);
  const email = String(bill.email || req.user.email).trim().toLowerCase().slice(0, 120);
  const saved = db.prepare('SELECT state FROM users WHERE id=?').get(req.user.id);
  const state = INDIAN_STATES.includes(bill.state) ? bill.state : (saved && INDIAN_STATES.includes(saved.state) ? saved.state : null);
  const contact = String(bill.phone || (/^\d{10}$/.test(req.user.phone) ? req.user.phone : '')).replace(/\D/g, '');
  if (contact && !/^[6-9]\d{9}$/.test(contact)) return res.status(400).json({ error: 'Enter a valid 10-digit mobile number for payment, or leave it empty.' });
  if (!name) return res.status(400).json({ error: 'Enter your name.' });
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a valid e-mail for the receipt.' });
  if (!state) return res.status(400).json({ error: 'Select your state (needed for the invoice).' });
  const mode = payMode();
  if (mode === 'off') return res.status(503).json({ error: 'Online payment is not switched on yet. Please contact Food Catalysts on Telegram.' });
  // Razorpay TEST keys accept fake test cards: on the live website only admins may use them (to try the flow)
  if (cfg.LIVE_SITE && /^rzp_test_/.test(cfg.RAZORPAY_KEY_ID) && req.user.role !== 'admin')
    return res.status(503).json({ error: 'Online payment opens soon. Please contact Food Catalysts on Telegram.' });

  const q = store.quote(req.user.id, Array.isArray(b.items) ? b.items.slice(0, 40) : [], { coupon: b.coupon, bump: !!b.bump, oto: b.oto });
  if (!q.lines.length) return res.status(400).json({ error: q.notes[0] || 'Your cart is empty.' });
  if (b.coupon && !(q.coupon && q.coupon.ok)) return res.status(400).json({ error: (q.coupon && q.coupon.error) || 'Coupon not valid.' });
  if (typeof b.expectTotal === 'number' && b.expectTotal !== q.total) return res.status(409).json({ error: 'The price changed. Please check the new total.', quote: q });
  db.prepare('UPDATE users SET state=? WHERE id=?').run(state, req.user.id);

  const otoParent = b.oto ? (store.otoFor(req.user.id, b.oto) || {}).order_id : null;
  const o = store.createOrder(req.user, q, { name, email, phone: contact, state }, mode, otoParent);
  db.prepare('UPDATE orders SET source=? WHERE id=?').run(b.oto ? 'oto' : 'checkout', o.id);
  logEvent(req.user.id, 'order_created', `${o.order_no} ${store.rupees(q.total)} ${mode}`, clientIp(req));

  if (q.total === 0) { store.fulfil(o.id, 'free-' + o.order_no, 'upgrade-credit'); return res.json({ orderNo: o.order_no, paid: true }); }
  if (mode === 'demo') return res.json({ orderNo: o.order_no, demo: true, amount: q.total, name: cfg.SITE_NAME, description: q.lines.map(l => l.title).join(' + '), prefill: { name, email, ...(contact ? { contact } : {}) } });
  try {
    const ro = await razorpay('/orders', { amount: q.total, currency: 'INR', receipt: o.order_no, notes: { order_no: o.order_no, user_id: String(req.user.id), products: q.lines.map(l => l.slug).join(',').slice(0, 250) } });
    db.prepare('UPDATE orders SET rp_order_id=? WHERE id=?').run(ro.id, o.id);
    res.json({ orderNo: o.order_no, key: cfg.RAZORPAY_KEY_ID, rpOrderId: ro.id, amount: q.total, name: cfg.SITE_NAME, description: q.lines.map(l => l.title).join(' + ').slice(0, 250),
      image: require('../lib/checkout-logo').checkoutLogo(cfg.BASE_URL), prefill: { name, email, ...(contact ? { contact } : {}) } });
  } catch (e) {
    store.failOrder(o.id, e.message);
    const network = e.message === 'fetch failed' || e.name === 'TimeoutError';
    if (network) console.error('Razorpay order request failed:', e.cause?.code || e.name);
    res.status(502).json({ error: network ? 'Could not connect to Razorpay. Check the server internet connection and try again.' : 'Could not start the payment: ' + e.message, orderNo: o.order_no });
  }
});

// real Razorpay: check the signature on the server, then unlock
r.post('/verify', requireUser, (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
  const o = db.prepare('SELECT * FROM orders WHERE rp_order_id=? AND user_id=?').get(String(razorpay_order_id || ''), req.user.id);
  if (!o) return res.status(404).json({ error: 'Order not found.' });
  const expected = crypto.createHmac('sha256', cfg.RAZORPAY_KEY_SECRET).update(`${razorpay_order_id}|${razorpay_payment_id}`).digest('hex');
  const ok = typeof razorpay_signature === 'string' && razorpay_signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(razorpay_signature));
  if (!ok) { logEvent(req.user.id, 'payment_bad_signature', o.order_no, clientIp(req)); return res.status(400).json({ error: 'Payment could not be verified.', orderNo: o.order_no }); }
  store.fulfil(o.id, String(razorpay_payment_id), 'razorpay');
  res.json({ ok: true, orderNo: o.order_no });
});

// DEMO window buttons: "Simulate success" / "Simulate failure"
r.post('/demo/:orderNo', requireUser, (req, res) => {
  if (!demoPay()) return res.status(403).json({ error: 'Demo payments are switched off.' });
  const o = db.prepare("SELECT * FROM orders WHERE order_no=? AND user_id=? AND mode='demo'").get(req.params.orderNo, req.user.id);
  if (!o) return res.status(404).json({ error: 'Order not found.' });
  const result = (req.body || {}).result;
  if (result === 'success') { store.fulfil(o.id, 'pay_DEMO' + crypto.randomBytes(6).toString('hex'), 'demo'); return res.json({ ok: true, orderNo: o.order_no }); }
  store.failOrder(o.id, String((req.body || {}).reason || 'Payment cancelled (demo)'));
  res.json({ ok: false, orderNo: o.order_no });
});

r.post('/failed/:orderNo', requireUser, (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE order_no=? AND user_id=?').get(req.params.orderNo, req.user.id);
  if (!o) return res.status(404).json({ error: 'Order not found.' });
  // Older cached checkout scripts call this after a method fails. Razorpay may still offer
  // another method, so a browser event must not decide the final order status.
  logEvent(req.user.id, 'razorpay_browser_failure', `${o.order_no} ${String((req.body || {}).reason || '').slice(0, 160)}`, clientIp(req));
  res.json({ ok: true });
});

// Record the safe fields from Razorpay's browser failure event. An individual method can fail
// while Checkout remains open for a retry, so this must not change the order status.
r.post('/payment-attempt/:orderNo', requireUser, (req, res) => {
  const o = db.prepare('SELECT id FROM orders WHERE order_no=? AND user_id=?').get(req.params.orderNo, req.user.id);
  if (!o) return res.status(404).json({ error: 'Order not found.' });
  const b = req.body || {};
  const safe = Object.fromEntries(['code', 'description', 'source', 'step', 'reason', 'payment_id'].map(k => [k, String(b[k] || '').slice(0, 160)]));
  logEvent(req.user.id, 'razorpay_method_failed', `${req.params.orderNo} ${JSON.stringify(safe)}`, clientIp(req));
  res.json({ ok: true });
});

function orderView(o) {
  const items = db.prepare('SELECT oi.*, p.slug, p.kind pkind FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE order_id=?').all(o.id);
  return { orderNo: o.order_no, status: o.status, amount: o.amount_paise, subtotal: o.subtotal_paise, credit: o.credit_paise, discount: o.discount_paise, coupon: o.coupon, gst: o.gst_paise,
    paymentId: o.rp_payment_id, mode: o.mode, testMode: /^rzp_test_/.test(cfg.RAZORPAY_KEY_ID), created: o.created_at, paidAt: o.paid_at, failReason: o.fail_reason, invoiceNo: o.invoice_no, refund: o.refund_status, refundAmount: o.refund_paise,
    items: items.map(i => ({ title: i.title, slug: i.slug, kind: i.kind, price: i.price_paise, mrp: i.mrp_paise, credit: i.credit_paise, special: i.special_paise, discount: i.discount_paise, paid: i.paid_paise })) };
}

r.get('/order/:orderNo', requireUser, (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE order_no=? AND user_id=?').get(req.params.orderNo, req.user.id);
  if (!o) return res.status(404).json({ error: 'Order not found.' });
  const out = orderView(o);
  if (o.status === 'paid') {
    out.oto = store.otoFor(req.user.id, o.order_no);
    out.groupUrl = getSetting('private_group_url');
  }
  // retry the same cart after a failure
  if (o.status !== 'paid') out.retry = { items: out.items.filter(i => i.kind === 'item').map(i => i.slug), coupon: o.coupon };
  out.mode = payMode();
  res.json(out);
});

r.get('/my/orders', requireUser, (req, res) => {
  const os = db.prepare("SELECT * FROM orders WHERE user_id=? AND order_no IS NOT NULL AND status IN ('paid','failed','created') ORDER BY id DESC LIMIT 100").all(req.user.id);
  res.json({ orders: os.map(orderView) });
});

module.exports = { router: r, demoPay, payMode, orderView, INDIAN_STATES };
