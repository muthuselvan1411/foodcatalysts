// Shop buttons on every store page: Buy now, Add to cart, Add all, Look-inside gallery,
// the upsell pop-up and the payment window (real Razorpay, or the DEMO simulation).
(function () {
  const $ = (s, el = document) => el.querySelector(s);

  // ---- Buy now / Add to cart ----
  document.addEventListener('click', e => {
    const buy = e.target.closest('[data-buy]');
    if (buy) { e.preventDefault(); location.href = '/checkout?buy=' + encodeURIComponent(buy.dataset.buy); return; }
    const add = e.target.closest('[data-add]');
    if (add) { e.preventDefault(); FC.addToCart([add.dataset.add]); FC.toast('✓ Added to cart · <a href="/cart">View cart</a>'); bump(add); return; }
    const all = e.target.closest('[data-addall]');
    if (all) { e.preventDefault(); FC.addToCart(all.dataset.addall.split(',')); location.href = '/cart'; }
  });
  function bump(btn) { const n = document.getElementById('cartn'); if (n && n.animate) n.animate([{ transform: 'scale(1.6)' }, { transform: 'scale(1)' }], { duration: 350 }); btn.blur(); }

  // ---- Look inside: full-screen viewer with next / previous ----
  const gal = $('[data-gallery]'), lb = $('#lightbox'), tpl = $('#slides');
  if (gal && lb && tpl) {
    const slides = [...tpl.content.children];
    let i = 0;
    const show = k => { i = (k + slides.length) % slides.length; const s = slides[i]; $('.slot', lb).innerHTML = s.innerHTML; $('.cap', lb).textContent = `${s.dataset.cap} (${i + 1}/${slides.length})`; };
    gal.querySelectorAll('button').forEach(b => { b.onclick = () => { show(Number(b.dataset.i)); lb.classList.add('on'); }; });
    $('.prev', lb).onclick = () => show(i - 1); $('.next', lb).onclick = () => show(i + 1);
    const close = () => lb.classList.remove('on');
    $('.x', lb).onclick = close; lb.onclick = e => { if (e.target === lb) close(); };
    document.addEventListener('keydown', e => { if (!lb.classList.contains('on')) return; if (e.key === 'Escape') close(); if (e.key === 'ArrowLeft') show(i - 1); if (e.key === 'ArrowRight') show(i + 1); });
  }

  // ---- modal helper ----
  function modal(cls, html) {
    const m = document.createElement('div');
    m.className = 'modal on ' + cls;
    m.innerHTML = `<div class="box" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(m);
    return m;
  }

  // ---- upsell pop-up: "Wait! Get the bigger pack for only ₹__ more" ----
  FC.upsell = async function (slug) {
    let u = null;
    try { u = (await FC.api('/api/shop/upsell/' + encodeURIComponent(slug))).upsell; } catch (_) {}
    if (!u) return slug;
    return new Promise(resolve => {
      const m = modal('upsell', `<div class="uh"><div class="k">Wait! Upgrade and save</div><h3>${FC.esc(u.to.title)}</h3></div>
        <div class="ub"><p style="margin-top:0">You are buying <b>${FC.esc(u.from.title)}</b> (${FC.rupees(u.from.pay)}). Get <b>${FC.esc(u.to.title)}</b> for just</p>
        <div class="more">${FC.rupees(u.more)} more</div>
        <ul class="ticks small" style="margin:12px 0">${(u.extra || []).map(x => `<li>${FC.esc(x)}</li>`).join('')}</ul>
        <div class="small muted">Total ${FC.rupees(u.to.pay)}${u.to.mrp > u.to.pay ? ` <s>${FC.rupees(u.to.mrp)}</s>` : ''}. Everything in your item is included.</div>
        <button class="btn buy big" data-yes>Yes, upgrade</button><button class="btn ghost" data-no>No thanks, continue with my item</button></div>`);
      m.querySelector('[data-yes]').onclick = () => { m.remove(); resolve(u.to.slug); };
      m.querySelector('[data-no]').onclick = () => { m.remove(); resolve(slug); };
    });
  };

  // ---- payment window ----
  // o = answer from /api/shop/checkout
  FC.pay = function (o, { onClose } = {}) {
    if (o.paid) { location.href = '/order/success?o=' + encodeURIComponent(o.orderNo); return; }
    if (o.demo) return demoWindow(o, onClose);
    if (!window.Razorpay) { FC.toast('Payment window could not load. Check your internet and try again.'); onClose && onClose(); return; }
    const rz = new window.Razorpay({
      key: o.key, order_id: o.rpOrderId, amount: o.amount, currency: 'INR', name: o.name, description: o.description, image: o.image, prefill: o.prefill,
      theme: { color: '#2B1745' },
      handler: async resp => {
        try { await FC.api('/api/shop/verify', { method: 'POST', body: resp }); location.href = '/order/success?o=' + encodeURIComponent(o.orderNo); }
        catch (e) { location.href = '/order/failed?o=' + encodeURIComponent(o.orderNo) + '&why=verify'; }
      },
      modal: { ondismiss: () => { onClose && onClose(); } },
    });
    rz.on('payment.failed', resp => {
      const reason = resp.error && resp.error.description;
      const err = resp.error || {};
      FC.api('/api/shop/payment-attempt/' + encodeURIComponent(o.orderNo), { method: 'POST', body: {
        code: err.code, description: err.description, source: err.source, step: err.step, reason: err.reason,
        payment_id: err.metadata && err.metadata.payment_id,
      } }).catch(() => {});
      FC.toast(FC.esc(reason || 'This method did not complete. Try another payment method in the Razorpay window.'), 7000);
    });
    rz.open();
  };

  // DEMO look-alike of the Razorpay window, clearly labelled. The real Razorpay Checkout replaces it at launch.
  function demoWindow(o, onClose) {
    const methods = [['upi', '📱', 'UPI: Google Pay / PhonePe / Paytm'], ['qr', '🔳', 'Scan UPI QR code'], ['card', '💳', 'Debit / Credit card'], ['nb', '🏦', 'Net banking'], ['wallet', '👛', 'Wallet · EMI']];
    const m = modal('', `<div class="rzp" style="margin:0"><div class="demo">DEMO · NOT A REAL PAYMENT</div>
      <div class="rh"><img src="/fc_logo.png" alt=""><div><b>${FC.esc(o.name)}</b><span class="small" style="opacity:.8">${FC.esc((o.description || '').slice(0, 70))}</span></div></div>
      <div class="rb"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><span class="small muted">${FC.esc(o.prefill.contact || '')} · ${FC.esc(o.prefill.email || '')}</span><span class="amt">${FC.rupees(o.amount)}</span></div>
      <div class="small" style="font-weight:700;margin-bottom:6px">Preferred payment</div>
      ${methods.map(([k, i, t], n) => `<div class="m ${n === 0 ? 'on' : ''}" data-m="${k}"><i>${i}</i>${t}</div>`).join('')}
      <button class="btn green block big" data-ok style="margin-top:6px">Simulate success · Pay ${FC.rupees(o.amount)}</button>
      <button class="btn ghost block" data-fail style="margin-top:8px">Simulate failure</button>
      <button class="btn link block" data-x>Close</button>
      <div class="foot">🔒 Secured by Razorpay (simulated) · Order ${FC.esc(o.orderNo)}</div></div></div>`);
    m.querySelector('.box').style.padding = '0';
    m.querySelector('.box').classList.add('rzp');
    m.querySelectorAll('.m').forEach(x => { x.onclick = () => { m.querySelectorAll('.m').forEach(y => y.classList.remove('on')); x.classList.add('on'); }; });
    const go = async result => {
      m.querySelectorAll('button').forEach(b => { b.disabled = true; });
      try {
        const r = await FC.api('/api/shop/demo/' + encodeURIComponent(o.orderNo), { method: 'POST', body: { result, reason: result === 'failure' ? 'Payment declined by bank (demo)' : '' } });
        location.href = (r.ok ? '/order/success?o=' : '/order/failed?o=') + encodeURIComponent(o.orderNo);
      } catch (e) { FC.toast(FC.esc(e.message)); m.remove(); onClose && onClose(); }
    };
    m.querySelector('[data-ok]').onclick = () => go('success');
    m.querySelector('[data-fail]').onclick = () => go('failure');
    m.querySelector('[data-x]').onclick = () => { m.remove(); onClose && onClose(); };
  }
})();
