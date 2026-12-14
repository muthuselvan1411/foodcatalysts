(async () => {
  const me = await FC.topbar('/');
  const msg = document.getElementById('msg');
  const { products, payments } = await FC.api('/api/account/catalog');
  const owned = new Set((me.products || []).map(p => p.id));
  const box = document.getElementById('products');
  box.innerHTML = '';   // replace the server-rendered cards with interactive ones
  if (!products.length) box.innerHTML = '<div class="card muted">Courses will be listed here soon.</div>';
  for (const p of products) {
    const d = document.createElement('div');
    d.className = 'card';
    d.innerHTML = `<h2 style="margin-top:0"><a href="${p.url}" style="text-decoration:none">${FC.esc(p.title)}</a></h2>${p.partner ? `<div class="pill" style="background:#f3e6d3;color:#6b4423">🤝 ${FC.esc(p.partner)}</div>` : ''}<div class="muted small">${FC.esc(p.description || '')}</div>
      <ul class="small">${p.items.map(i => `<li>${FC.esc(i.title || i.item_type)}</li>`).join('')}</ul>
      <div class="price">${FC.rupees(p.price_paise)}</div><div class="small muted">${p.validity_days ? `Valid for ${p.validity_days} days` : 'Lifetime access'}</div>
      <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap"><a class="btn ghost" href="${p.url}">Details &amp; results</a></div>`;
    const btn = document.createElement('button');
    btn.className = 'btn green';
    if (owned.has(p.id)) { btn.textContent = 'Purchased ✓'; btn.disabled = true; }
    else {
      btn.textContent = 'Buy now';
      btn.onclick = async () => {
        if (!me.user) { location.href = '/register?next=/'; return; }
        if (!payments) { FC.show(msg, 'Online payment is not set up yet. Please contact Food Catalysts on Telegram to buy.'); return; }
        try {
          btn.disabled = true;
          const o = await FC.api('/api/pay/order', { method: 'POST', body: { productId: p.id } });
          const rz = new Razorpay({
            key: o.key, order_id: o.orderId, amount: o.amount, currency: 'INR', name: o.name, description: o.description, prefill: o.prefill,
            theme: { color: '#2B1B4E' },
            handler: async (resp) => {
              try { await FC.api('/api/pay/verify', { method: 'POST', body: resp }); FC.show(msg, 'Payment successful. Your course is unlocked.', 'ok'); setTimeout(() => location.href = '/dashboard', 1200); }
              catch (e) { FC.show(msg, e.message + ' If money was deducted, it will be activated automatically within a few minutes.'); }
            },
            modal: { ondismiss: () => { btn.disabled = false; } },
          });
          rz.open();
        } catch (e) { FC.show(msg, e.message); btn.disabled = false; }
      };
    }
    d.lastElementChild.prepend(btn);
    box.appendChild(d);
  }
})();
