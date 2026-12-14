(async () => {
  await FC.requireLogin();
  const { orders } = await FC.api('/api/shop/my/orders');
  const e = FC.esc, R = FC.rupees;
  const st = o => o.refund ? '<span class="pill red">Refunded</span>' : o.status === 'paid' ? '<span class="pill free">Paid</span>' : o.status === 'failed' ? '<span class="pill red">Not completed</span>' : '<span class="pill locked">Pending</span>';
  document.getElementById('box').innerHTML = orders.length ? orders.map(o => `<div class="card" style="margin-bottom:12px">
    <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><div><b style="font-family:var(--head);color:var(--purple)">Order #${e(o.orderNo)}</b> ${st(o)}${o.mode === 'demo' ? ' <span class="pill">DEMO</span>' : ''}
      <div class="small muted">${FC.date(o.created)}${o.paymentId ? ' · Payment ID ' + e(o.paymentId) : ''}${o.coupon ? ' · Coupon ' + e(o.coupon) : ''}</div></div>
      <div style="display:flex;gap:8px;align-items:center"><b style="font:800 20px var(--head);color:var(--purple)">${R(o.amount)}</b>
      ${o.status === 'paid' ? `<a class="btn small" href="/invoice/${encodeURIComponent(o.orderNo)}">${o.refund ? 'Receipt' : 'Download invoice'}</a>` : `<a class="btn small ghost" href="/order/failed?o=${encodeURIComponent(o.orderNo)}">Try again</a>`}</div></div>
    <ul class="small" style="margin:10px 0 0">${o.items.map(i => `<li>${e(i.title)}${i.kind !== 'item' ? ` <span class="muted">(${i.kind === 'bump' ? 'checkout offer' : 'one-time offer'})</span>` : ''}: ${R(i.paid)}</li>`).join('')}</ul>
    ${o.refund ? `<div class="small" style="color:#b3261e;margin-top:6px">Refund of ${R(o.refundAmount)} issued. Access to these items has ended.</div>` : ''}</div>`).join('')
    : '<div class="card"><p style="margin-top:0">No orders yet.</p><a class="btn buy" href="/catalyst-batch-1">See Catalyst Batch 1</a></div>';
})().catch(e => FC.show(document.getElementById('msg'), e.message));
