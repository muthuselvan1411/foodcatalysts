// Success page (with the one-time offer) and failed page.
(async () => {
  const box = document.getElementById('box'), msg = document.getElementById('msg');
  const no = FC.qs('o');
  await FC.requireLogin();
  let o;
  try { o = await FC.api('/api/shop/order/' + encodeURIComponent(no || '')); } catch (e) { box.innerHTML = `<p>${FC.esc(e.message)}</p><a class="btn" href="/orders">My orders</a>`; return; }
  const failedPage = document.body.dataset.page === 'order-failed';
  if (o.status === 'paid' && failedPage) { location.replace('/order/success?o=' + encodeURIComponent(no)); return; }
  if (o.status === 'created' && failedPage) {
    box.innerHTML = `<h1 style="margin:0">Payment not confirmed</h1><p>Order #${FC.esc(o.orderNo)}</p>
      <p class="muted">Razorpay has not confirmed this payment yet. Check its status in My Orders before starting another attempt.</p>
      <div style="display:grid;gap:8px"><a class="btn buy big" href="/orders">View my orders</a><a class="btn ghost" href="/checkout?items=${encodeURIComponent((o.retry?.items || []).join(','))}">Try a new checkout</a></div>`;
    return;
  }
  if (o.status !== 'paid' && !failedPage) {
    if (o.status === 'failed') { location.replace('/order/failed?o=' + encodeURIComponent(no)); return; }
    box.innerHTML = `<h2>Payment pending</h2><p>We are waiting for confirmation from the bank. This page refreshes automatically.</p>`;
    setTimeout(() => location.reload(), 5000); return;
  }
  if (o.status === 'paid') {
    // bought from the cart: empty those items
    try { const paid = JSON.parse(sessionStorage.getItem('fc_paid_from_cart') || '[]'); if (paid.length) { FC.setCart(FC.cart().filter(x => !paid.includes(x))); sessionStorage.removeItem('fc_paid_from_cart'); } } catch (_) {}
    box.classList.add('success-card');
    box.innerHTML = `<div class="success-hero">
      <div class="success-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none"><path d="m13 25 8 8 15-17" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
      <span class="success-eyebrow">Payment confirmed</span>
      <h1>You're all set.</h1>
      <p>Your learning materials are ready in your dashboard.</p>
    </div>
    <div class="success-details"><div class="success-section-title">Order details</div>
      <div class="success-meta"><span>Order number</span><strong>#${FC.esc(o.orderNo)}</strong></div>
      ${o.paymentId ? `<div class="success-meta"><span>Payment ID</span><span class="success-payment-id">${FC.esc(o.paymentId)}</span></div>` : ''}
      ${o.mode === 'demo' ? '<div class="success-demo">Test order. No real payment was collected.</div>' : ''}
      <div class="success-items">${o.items.map(i => `<div class="success-item"><span>${FC.esc(i.title)}</span><strong>${FC.rupees(i.paid)}</strong></div>`).join('')}</div>
      <div class="success-total"><span>Total paid</span><strong>${FC.rupees(o.amount)}</strong></div>
    </div>
    <div class="success-actions"><a class="btn buy big" href="/dashboard">Start learning</a><a class="btn ghost" href="/invoice/${encodeURIComponent(o.orderNo)}">Download invoice</a><a class="btn link" href="/orders">View my orders</a></div>
    ${o.groupUrl ? `<a class="success-telegram" href="${FC.esc(o.groupUrl)}" target="_blank" rel="noopener"><img class="telegram-icon" src="/icons/telegram.svg?v=2" alt="" width="20" height="20">Join the private Telegram group</a>` : ''}
    <div id="oto"></div>`;
    const x = o.oto;
    if (x) {
      const el = document.getElementById('oto');
      el.innerHTML = `<div class="oto"><span class="k">ONE-TIME OFFER · <span id="otocd">--:--</span></span><h3 style="margin:10px 0 4px">Because you joined: add ${FC.esc(x.title)}</h3>
        <div class="small muted">${FC.esc(x.tagline || '')}</div><div class="prices" style="justify-content:center;margin:10px 0"><b>${FC.rupees(x.net)}</b><s>${FC.rupees(x.price)}</s><span class="save">${x.pct}% off</span></div>
        <button class="btn buy block" id="otoyes">Add with 1 click</button><button class="btn link block" id="otono">No thanks</button><div class="small muted">Only on this page. Valid for the time shown.</div></div>`;
      const cd = document.getElementById('otocd');
      const tick = () => { const left = Math.max(0, x.until - Date.now()); cd.textContent = `${String(Math.floor(left / 60000)).padStart(2, '0')}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`; if (!left) el.innerHTML = ''; };
      tick(); setInterval(tick, 1000);
      document.getElementById('otono').onclick = () => { el.innerHTML = ''; };
      document.getElementById('otoyes').onclick = async e => {
        e.target.disabled = true;
        try {
          const cfg = await FC.api('/api/shop/config');
          if (cfg.mode === 'live' && !window.Razorpay) await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
          const r = await FC.api('/api/shop/checkout', { method: 'POST', body: { items: [], oto: o.orderNo, agree: true, bill: {} } });
          FC.pay(r, { onClose: () => { e.target.disabled = false; } });
        } catch (err) { FC.show(msg, err.message); e.target.disabled = false; }
      };
    }
    return;
  }
  // failed / not completed
  const retry = o.retry || {};
  const again = '/checkout?items=' + encodeURIComponent((retry.items || []).join(',')) + (retry.coupon ? '&coupon=' + encodeURIComponent(retry.coupon) : '');
  box.innerHTML = `<div class="failmark">!</div><h1 style="margin:0">Payment not completed</h1>
    <p>Order #${FC.esc(o.orderNo)}${o.failReason ? ` · ${FC.esc(o.failReason)}` : ''}</p>
    <p class="muted">The payment was not completed. If an amount was debited, check its status with your bank or Razorpay and contact us with the order number if needed.</p>
    ${o.testMode ? '<p class="small" style="background:#f2f6ff;border:1px solid #c9d8fa;border-radius:10px;padding:12px;color:#23395d">Razorpay test mode: this was a simulated payment. Test QR codes cannot collect real money.</p>' : ''}
    <div style="display:grid;gap:8px"><a class="btn buy big" href="${again}">Return to checkout</a><a class="btn ghost" href="/orders">View my orders</a><a class="btn link" href="/contact">Contact support</a></div>`;
})();
