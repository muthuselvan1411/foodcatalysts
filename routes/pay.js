// Razorpay webhook: a back-up so access unlocks even if the student closes the browser mid-payment.
// Razorpay Dashboard → Webhooks → URL https://YOUR-DOMAIN/api/pay/webhook
// Events: payment.captured, order.paid, payment.failed, refund.processed
const express = require('express');
const crypto = require('crypto');
const { db } = require('../lib/db');
const store = require('../lib/store');
const cfg = require('../lib/config');

const r = express.Router();

const grant = (userId, productId, source, ref) => store.grantProduct(userId, productId, source, ref);

r.post('/webhook', express.raw({ type: '*/*' }), (req, res) => {
  if (!cfg.RAZORPAY_WEBHOOK_SECRET) return res.status(503).end();
  const sig = String(req.headers['x-razorpay-signature'] || '');
  const expected = crypto.createHmac('sha256', cfg.RAZORPAY_WEBHOOK_SECRET).update(req.body).digest('hex');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return res.status(400).end();
  let ev;
  try { ev = JSON.parse(req.body.toString()); } catch (_) { return res.status(400).end(); }
  const pay = ev.payload && ev.payload.payment && ev.payload.payment.entity;
  if ((ev.event === 'payment.captured' || ev.event === 'order.paid') && pay) {
    const o = db.prepare('SELECT * FROM orders WHERE rp_order_id=?').get(pay.order_id);
    if (o && o.amount_paise === pay.amount) store.fulfil(o.id, pay.id, 'razorpay');
  } else if (ev.event === 'payment.failed' && pay) {
    const o = db.prepare('SELECT * FROM orders WHERE rp_order_id=?').get(pay.order_id);
    if (o) store.failOrder(o.id, pay.error_description || 'Payment failed');
  } else if (ev.event === 'refund.processed') {
    const rf = ev.payload.refund && ev.payload.refund.entity;
    const o = rf && db.prepare('SELECT * FROM orders WHERE rp_payment_id=?').get(rf.payment_id);
    if (o && o.refund_status !== 'refunded') { try { store.refundOrder(o.id, rf.amount, 'Razorpay refund ' + rf.id); } catch (_) {} }
  }
  res.json({ ok: true });
});

module.exports = { router: r, grant };
