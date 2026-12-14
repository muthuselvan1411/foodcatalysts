// Checkout: login → (upsell pop-up) → order summary, coupon, order bump, details → payment window.
(async () => {
  const $ = id => document.getElementById(id);
  const msg = $('msg');
  const params = new URLSearchParams(location.search);
  const me = await FC.me();
  if (!me.user) { location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search); return; }

  // which items: "Buy now" (one item, with the upsell pop-up), a retry, or the cart
  let items, fromCart = false;
  if (params.get('buy')) {
    const chosen = await FC.upsell(params.get('buy'));
    items = [chosen];
    history.replaceState(null, '', '/checkout?items=' + encodeURIComponent(chosen));
  } else if (params.get('items')) items = params.get('items').split(',').filter(Boolean);
  else { items = FC.cart(); fromCart = true; }
  if (!items.length) { location.href = '/cart'; return; }

  const cfg = await FC.api('/api/shop/config');
  if (cfg.testMode) $('testnote').hidden = false;
  let coupon = params.get('coupon') || '', bump = false, q = null;
  $('bn').value = me.user.name || ''; $('be').value = me.user.email || ''; $('bp').value = /^\d{10}$/.test(me.user.phone || '') ? me.user.phone : '';
  $('bs').insertAdjacentHTML('beforeend', cfg.states.map(s => `<option ${s === (cfg.myState || cfg.homeState) ? 'selected' : ''}>${FC.esc(s)}</option>`).join(''));
  if (cfg.mode === 'demo') $('demonote').hidden = false;
  if (cfg.mode === 'live' && !window.Razorpay) { const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.async = true; document.head.appendChild(s); }
  if (cfg.mode === 'off') FC.show(msg, 'Online payment is not switched on yet. Please contact Food Catalysts on Telegram to buy.');

  async function refresh() {
    const r = await FC.api('/api/shop/quote', { method: 'POST', body: { items, coupon, bump } });
    q = r.quote;
    if (!q.lines.length) { $('co').hidden = true; FC.show(msg, (q.notes[0] || 'Nothing to pay for.') + ' '); msg.insertAdjacentHTML('beforeend', '<a href="/dashboard">Go to my dashboard</a>'); return; }
    $('co').hidden = false;
    $('lines').innerHTML = q.lines.map(l => `<div class="line"><div class="sw" style="--c:${FC.esc(l.color || '#2B1745')}"></div><div class="t"><b>${FC.esc(l.title)}</b>
      ${l.kind === 'bump' ? `<span class="pill red">Checkout offer ${l.special ? '−' + FC.rupees(l.special) : ''}</span>` : ''}${l.credit ? `<span class="small" style="color:var(--green)">Upgrade: ${FC.rupees(l.credit)} already paid is deducted</span>` : ''}</div>
      <div class="pr">${l.mrp > l.net ? `<s>${FC.rupees(l.mrp)}</s>` : ''}<b>${FC.rupees(l.net)}</b></div></div>`).join('');
    $('notes').innerHTML = q.notes.length ? `<div class="small muted" style="margin-top:8px">${q.notes.map(FC.esc).join('<br>')}</div>` : '';
    const b = q.bump || (q.bumpAdded ? q.lines.find(l => l.kind === 'bump') : null);
    $('bump').hidden = !b;
    if (b) {
      $('bumpchk').checked = !!q.bumpAdded;
      $('bumptxt').innerHTML = `<b>Yes! Add ${FC.esc(b.title)} at ${b.pct || Math.round(b.special * 100 / b.price)}% off</b>, only on this page: <b>+${FC.rupees(b.net)}</b> <s class="muted">${FC.rupees(b.price)}</s>`;
    }
    const c = q.coupon;
    $('cpmsg').innerHTML = c ? (c.ok ? `<span style="color:var(--green);font-weight:700">✓ ${FC.esc(c.code)} applied: ${FC.esc(c.label)} (−${FC.rupees(c.off)})</span> <button class="btn link small" id="cprm">Remove</button>` : `<span style="color:#b3261e">${FC.esc(c.error)}</span>`) : '';
    if ($('cprm')) $('cprm').onclick = () => { coupon = ''; $('cp').value = ''; refresh(); };
    $('rows').innerHTML = `<div class="sumrow"><span>Price</span><span>${FC.rupees(q.subtotal)}</span></div>
      ${q.credit ? `<div class="sumrow green"><span>Already paid (upgrade)</span><span>−${FC.rupees(q.credit)}</span></div>` : ''}
      ${q.special ? `<div class="sumrow green"><span>Checkout offer</span><span>−${FC.rupees(q.special)}</span></div>` : ''}
      ${q.discount ? `<div class="sumrow green"><span>Coupon ${FC.esc(q.coupon.code)}</span><span>−${FC.rupees(q.discount)}</span></div>` : ''}
      ${q.gst ? `<div class="sumrow small muted"><span>GST ${q.gstRate}% (included)</span><span>${FC.rupees(q.gst)}</span></div>` : ''}
      <div class="sumrow total"><span>Total</span><span>${FC.rupees(q.total)}</span></div>
      <div class="small" style="color:var(--green);font-weight:700">You save ${FC.rupees(q.saving)} on MRP</div>`;
    $('pay').textContent = q.total ? `Pay ${FC.rupees(q.total)} securely` : 'Confirm (nothing to pay)';
  }
  $('cp').value = coupon;
  $('cpb').onclick = () => { coupon = $('cp').value.trim().toUpperCase(); refresh(); };
  $('cp').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('cpb').click(); } };
  $('bumpchk').onchange = () => { bump = $('bumpchk').checked; refresh(); };
  try { await refresh(); } catch (e) { FC.show(msg, e.message); }

  $('pay').onclick = async () => {
    msg.className = 'msg';
    if (!$('agree').checked) { FC.show(msg, 'Please tick "I agree to the Terms & Conditions and the Refund Policy".'); $('agree').focus(); return; }
    if (!$('bs').value) { FC.show(msg, 'Select your state.'); $('bs').focus(); return; }
    $('pay').disabled = true;
    try {
      const o = await FC.api('/api/shop/checkout', { method: 'POST', body: { items, coupon: q.coupon && q.coupon.ok ? coupon : '', bump, agree: true, expectTotal: q.total,
        bill: { name: $('bn').value, email: $('be').value, phone: $('bp').value, state: $('bs').value } } });
      if (fromCart) sessionStorage.setItem('fc_paid_from_cart', JSON.stringify(items));
      FC.pay(o, { onClose: () => { $('pay').disabled = false; FC.show(msg, 'Payment window closed. Check My Orders if you submitted a payment, or try again.'); } });
    } catch (e) { FC.show(msg, e.message); $('pay').disabled = false; if (/price changed/i.test(e.message)) refresh(); }
  };
})();
