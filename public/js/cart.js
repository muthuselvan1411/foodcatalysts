(async () => {
  const $ = id => document.getElementById(id);
  async function render() {
    const items = FC.cart();
    if (!items.length) {
      $('lines').innerHTML = `<div style="text-align:center;padding:30px 10px"><div style="font-size:48px">🛒</div><h2 style="margin:6px 0">Your cart is empty</h2><p class="muted">Start with the complete course, or pick books and mocks.</p>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><a class="btn buy" href="/catalyst-batch-1">Catalyst Batch 1</a><a class="btn ghost" href="/materials">Materials</a><a class="btn ghost" href="/materials#pyq">PYQ Books</a><a class="btn ghost" href="/mock-tests">Mock Tests</a></div></div>`;
      $('sum').hidden = true; return;
    }
    const { quote: q } = await FC.api('/api/shop/quote', { method: 'POST', body: { items } });
    // keep only what is still valid in the cart
    const keep = q.lines.map(l => l.slug);
    if (keep.length !== items.length) FC.setCart(keep);
    $('lines').innerHTML = (q.notes.length ? `<div class="msg ok" style="display:block">${q.notes.map(FC.esc).join('<br>')}</div>` : '') +
      q.lines.map(l => `<div class="line"><div class="sw" style="--c:${FC.esc(l.color || '#2B1745')}"></div><div class="t"><a href="${l.url}" style="text-decoration:none"><b>${FC.esc(l.title)}</b></a>
        ${l.credit ? `<span class="small" style="color:var(--green)">Upgrade: ${FC.rupees(l.credit)} you already paid is deducted</span>` : ''}<button class="btn link small" data-rm="${FC.esc(l.slug)}" style="padding-left:0">Remove</button></div>
        <div class="pr">${l.mrp > l.net ? `<s>${FC.rupees(l.mrp)}</s>` : ''}<b>${FC.rupees(l.net)}</b></div></div>`).join('') +
      `<div style="margin-top:12px"><a href="/materials" class="small">+ Add more books</a> · <a href="/compare" class="small">Compare plans</a></div>`;
    $('rows').innerHTML = `<div class="sumrow"><span>Price (MRP)</span><span>${FC.rupees(q.mrp)}</span></div>
      <div class="sumrow green"><span>Offer discount</span><span>−${FC.rupees(q.mrp - q.subtotal)}</span></div>
      ${q.credit ? `<div class="sumrow green"><span>Already paid (upgrade)</span><span>−${FC.rupees(q.credit)}</span></div>` : ''}
      <div class="sumrow total"><span>Total</span><span>${FC.rupees(q.total)}</span></div><div class="small" style="color:var(--green);font-weight:700">You save ${FC.rupees(q.saving)}</div>
      <div class="small muted">Have a coupon? Apply it on the next page.</div>`;
    $('sum').hidden = false;
    document.querySelectorAll('[data-rm]').forEach(b => { b.onclick = () => { FC.setCart(FC.cart().filter(x => x !== b.dataset.rm)); render(); }; });
  }
  try { await render(); } catch (e) { FC.show($('msg'), e.message); }
})();
