// Admin → Store tabs: products & prices, coupons, orders & refunds, reports, settings & website text, announcements.
window.FCAdminStore = function ({ tabs, P, ok, err }) {
  const e = FC.esc, R = p => '₹' + Math.round((p || 0) / 100).toLocaleString('en-IN'), rs = p => (p ? Math.round(p / 100) : '');
  const api = (u, o) => FC.api('/api/admin/store' + u, o);
  const KL = { batch: 'Complete course', unit: 'Unit class pack', materials: 'Material set', chapter_set: 'Chapter set', book: 'Single book', pyq: 'PYQ book', pyq_combo: 'PYQ combo', mock: 'Mock series', test_series: 'Test series' };
  const ITL = { book: 'Book PDF', test: 'One test', video: 'One video', all_books: 'All books', all_tests: 'All tests', all_videos: 'All videos', test_series: 'Mock series (1 full, 2 chapter, 3 topic)', unit_tests: 'Unit mocks (unit no.)', unit_videos: 'Unit classes (unit no.)' };

  // ---------------- products and prices: one editable list
  tabs.store = async (editId) => {
    const d = await api('/products');
    if (editId !== undefined) return editProduct(d, editId);
    P.innerHTML = `<div class="card" style="margin-bottom:14px"><b>All prices in one list.</b> <span class="small muted">Change MRP and offer prices, then press Save. The site updates at once. Every price shows MRP (struck out) → offer price → "You save". Bundle "upgrade" prices are worked out automatically from what each student already paid.</span></div>
      <div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap"><button class="btn green" id="savep">💾 Save all prices</button><button class="btn ghost" id="newp">+ New product</button></div>
      <div class="card" style="padding:0;overflow:auto"><table><tr><th>Order</th><th>Product</th><th>Type</th><th>MRP ₹</th><th>Offer ₹</th><th>Saving</th><th>Sold</th><th>On sale</th><th></th></tr>
      ${d.products.map(p => `<tr data-id="${p.id}"><td><input name="ord" value="${p.ord}" style="width:56px;min-height:34px;padding:4px"></td><td><a href="${p.kind === 'batch' ? '/catalyst-batch-1' : '/p/' + e(p.slug)}" target="_blank">${e(p.title)}</a></td><td class="small">${KL[p.kind] || e(p.kind)}</td>
        <td><input name="mrp" value="${rs(p.mrp_paise)}" style="width:90px;min-height:34px;padding:4px"></td><td><input name="price" value="${rs(p.price_paise)}" style="width:90px;min-height:34px;padding:4px"></td>
        <td class="small">${p.mrp_paise > p.price_paise ? R(p.mrp_paise - p.price_paise) : '—'}</td><td>${p.sold}</td><td><input type="checkbox" name="active" ${p.active ? 'checked' : ''} style="width:20px;min-height:0"></td><td><button class="btn small ghost" data-edit="${p.id}">Edit</button></td></tr>`).join('')}</table></div>`;
    P.querySelector('#savep').onclick = async () => {
      const rows = [...P.querySelectorAll('tr[data-id]')].map(tr => ({ id: tr.dataset.id, ord: tr.querySelector('[name=ord]').value, mrp: tr.querySelector('[name=mrp]').value, price: tr.querySelector('[name=price]').value, active: tr.querySelector('[name=active]').checked }));
      try { await api('/prices', { method: 'POST', body: { rows } }); ok('Prices saved. The website shows the new prices now.'); } catch (x) { err(x); }
    };
    P.querySelector('#newp').onclick = () => tabs.store(0);
    P.querySelectorAll('[data-edit]').forEach(b => { b.onclick = () => tabs.store(Number(b.dataset.edit)); });
  };

  function editProduct(d, id) {
    const p = d.products.find(x => x.id === id) || { kind: 'book', active: 1, buyable: 1, includes: [], items: [], ord: 99 };
    const opt = (sel, list) => `<option value="">—</option>${list.map(x => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${e(x.title)}</option>`).join('')}`;
    const others = d.products.filter(x => x.id !== id);
    const has = (t, i) => p.items.some(x => x.item_type === t && Number(x.item_id) === Number(i));
    P.innerHTML = `<button class="btn small ghost" id="back">← Back to the price list</button>
    <form class="card" id="pf" style="margin-top:12px"><h2 style="margin-top:0">${id ? 'Edit: ' + e(p.title) : 'New product'}</h2><input type="hidden" name="id" value="${id || ''}">
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:0 16px">
        <div><label>Title</label><input name="title" value="${e(p.title || '')}" required></div>
        <div><label>Web address (slug)</label><input name="slug" value="${e(p.slug || '')}" placeholder="e.g. ch5" required></div>
        <div><label>Type</label><select name="kind">${d.kinds.map(k => `<option value="${k}" ${k === p.kind ? 'selected' : ''}>${KL[k]}</option>`).join('')}</select></div>
        <div><label>MRP ₹</label><input name="mrp" value="${rs(p.mrp_paise)}"></div><div><label>Offer price ₹</label><input name="price" value="${rs(p.price_paise)}" required></div>
        <div><label>Badge (optional)</label><input name="badge" value="${e(p.badge || '')}" placeholder="Best value"></div>
        <div><label>Validity (days)</label><input name="validity_days" value="${p.validity_days ?? ''}" placeholder="365"></div><div><label>…or valid until (date)</label><input type="date" name="valid_until" value="${e(p.valid_until || '')}"></div>
        <div><label>Unit no. / Chapter</label><div style="display:flex;gap:6px"><input name="unit_no" value="${p.unit_no ?? ''}" placeholder="5" style="width:70px"><input name="chapter" value="${e(p.chapter || '')}" placeholder="Chapter 5"></div></div>
        <div><label>Card colour</label><input type="color" name="color" value="${e(p.color || '#2B1745')}" style="height:44px;padding:4px"></div><div><label>List order</label><input name="ord" value="${p.ord ?? 0}"></div>
        <div><label>On sale</label><select name="active"><option value="1" ${p.active ? 'selected' : ''}>Yes</option><option value="0" ${!p.active ? 'selected' : ''}>No (hidden)</option></select></div>
      </div>
      <label>One-line description</label><input name="tagline" value="${e(p.tagline || '')}">
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:0 16px">
        <div><label>What you get (one point per line)</label><textarea name="features_md" rows="5">${e(p.features_md || '')}</textarea></div>
        <div><label>Number boxes (one per line: number|label)</label><textarea name="stats" rows="5" placeholder="276|pages">${e(p.stats || '')}</textarea></div></div>
      <label>Extra text on the product page (Markdown, optional)</label><textarea name="body_md" rows="3">${e(p.body_md || '')}</textarea>
      <h3>Upsell rules</h3><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:0 16px">
        <div><label>Upgrade pop-up offers</label><select name="upgrade_to">${opt(p.upgrade_to, others)}</select></div>
        <div><label>Checkout order bump</label><select name="bump_id">${opt(p.bump_id, others)}</select></div><div><label>Order bump discount %</label><input name="bump_pct" value="${p.bump_pct ?? 40}"></div>
        <div><label>Frequently bought together (slugs, comma)</label><input name="fbt" value="${e(p.fbt || '')}" placeholder="chapter-mocks,pyq-expl-1"></div></div>
      <h3>What this product contains</h3><p class="small muted">Tick the smaller products inside this bundle (buyers get them all, and anyone who already paid for them gets the upgrade price). Then tick the actual books, mocks and classes it unlocks.</p>
      <details><summary><b>Products inside this bundle (${p.includes.length})</b></summary><div style="columns:2;margin-top:8px">${others.map(x => `<label style="font-weight:400;margin:3px 0;display:flex;gap:6px"><input type="checkbox" class="inc" value="${x.id}" ${p.includes.includes(x.id) ? 'checked' : ''} style="width:18px;min-height:0">${e(x.title)}</label>`).join('')}</div></details>
      <details open style="margin-top:8px"><summary><b>Unlocks</b></summary><div style="margin-top:8px">
        <div class="small"><b>Book PDFs:</b> ${d.books.map(b => `<label style="font-weight:400;display:inline-flex;gap:6px;margin:3px 10px 3px 0"><input type="checkbox" class="it" data-t="book" value="${b.id}" ${has('book', b.id) ? 'checked' : ''} style="width:18px;min-height:0">${e(b.title)}</label>`).join('') || 'none uploaded yet'}</div>
        <div class="small" style="margin-top:6px"><b>Mock series:</b> ${[[1, 'Full mocks'], [2, 'Chapter mocks'], [3, 'Topic mocks']].map(([n, l]) => `<label style="font-weight:400;display:inline-flex;gap:6px;margin:3px 10px 3px 0"><input type="checkbox" class="it" data-t="test_series" value="${n}" ${has('test_series', n) ? 'checked' : ''} style="width:18px;min-height:0">${l}</label>`).join('')}</div>
        <div class="small" style="margin-top:6px"><b>Unit:</b> classes of unit <input class="it-num" data-t="unit_videos" value="${(p.items.find(x => x.item_type === 'unit_videos') || {}).item_id || ''}" style="width:60px;min-height:30px;padding:3px"> · mocks of unit <input class="it-num" data-t="unit_tests" value="${(p.items.find(x => x.item_type === 'unit_tests') || {}).item_id || ''}" style="width:60px;min-height:30px;padding:3px"></div>
        <div class="small muted" style="margin-top:6px">Tests are put into a series (full / chapter / topic) and a unit in the Tests tab.</div></div></details>
      <h3>Sample pages for "Look inside"</h3><div class="small muted">${p.samples ? p.samples.split(',').length + ' image(s) uploaded.' : 'No images uploaded.'} Easier: Courses → Manage → <b>Sample material</b> shows real PDF pages with a SAMPLE watermark, made by the site. Images uploaded here are shown after those.</div>
      <input type="file" name="samples" accept="image/png,image/jpeg" multiple style="margin-top:6px">${p.samples ? '<label style="font-weight:400;display:flex;gap:6px;margin-top:6px"><input type="checkbox" name="clear_samples" value="1" style="width:18px;min-height:0">Remove the current sample images</label>' : ''}
      ${p.kind === 'batch' ? `<h3>Partner, faculty and past results (Batch page only)</h3><label>Partner line</label><input name="partner" value="${e(p.partner || '')}"><label>Faculty (Markdown)</label><textarea name="faculty_md" rows="5">${e(p.faculty_md || '')}</textarea><label>Our legacy (Markdown)</label><textarea name="highlights_md" rows="4">${e(p.highlights_md || '')}</textarea>` : ''}
      <div style="margin-top:16px;display:flex;gap:8px"><button class="btn green">Save product</button>${id ? `<a class="btn ghost" target="_blank" href="${p.kind === 'batch' ? '/catalyst-batch-1' : '/p/' + e(p.slug)}">View page</a>` : ''}</div></form>`;
    P.querySelector('#back').onclick = () => tabs.store();
    P.querySelector('#pf').onsubmit = async ev => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      f.set('includes', JSON.stringify([...P.querySelectorAll('.inc:checked')].map(x => Number(x.value))));
      const items = [...P.querySelectorAll('.it:checked')].map(x => ({ item_type: x.dataset.t, item_id: Number(x.value) }));
      P.querySelectorAll('.it-num').forEach(x => { if (x.value) items.push({ item_type: x.dataset.t, item_id: Number(x.value) }); });
      for (const it of p.items) if (!['book', 'test_series', 'unit_videos', 'unit_tests'].includes(it.item_type)) items.push(it);   // keep other links
      f.set('items', JSON.stringify(items));
      try { const r = await FC.api('/api/admin/store/product', { method: 'POST', body: f }); ok('Saved. ' + r.url); tabs.store(r.id); } catch (x) { err(x); }
    };
  }

  // ---------------- coupons
  tabs.coupons = async () => {
    const { coupons } = await api('/coupons');
    const form = (c = {}) => `<form class="card cf" style="margin-bottom:10px"><input type="hidden" name="id" value="${c.id || ''}"><div class="filters">
      <div><label>Code</label><input name="code" value="${e(c.code || '')}" placeholder="TELEGRAM10" required></div>
      <div><label>Type</label><select name="kind"><option value="pct" ${c.kind !== 'flat' ? 'selected' : ''}>% off</option><option value="flat" ${c.kind === 'flat' ? 'selected' : ''}>₹ off</option></select></div>
      <div><label>Value</label><input name="value" value="${c.value || ''}" required></div><div><label>Min order ₹</label><input name="min" value="${rs(c.min_paise)}"></div>
      <div><label>Max discount ₹ (for %)</label><input name="max_off" value="${rs(c.max_off_paise)}"></div></div><div class="filters">
      <div><label>Starts</label><input type="date" name="starts" value="${e(c.starts || '')}"></div><div><label>Expires</label><input type="date" name="expires" value="${e(c.expires || '')}"></div>
      <div><label>Usage limit</label><input name="max_uses" value="${c.max_uses || ''}" placeholder="no limit"></div><div><label>Per student</label><input name="per_user" value="${c.per_user || 1}"></div>
      <div><label>Only for products (slugs)</label><input name="products" value="${e(c.products || '')}" placeholder="all products"></div></div>
      <div class="filters"><div style="flex:3"><label>Note</label><input name="note" value="${e(c.note || '')}"></div><div><label>Active</label><select name="active"><option value="1" ${c.active !== 0 ? 'selected' : ''}>Yes</option><option value="0" ${c.active === 0 ? 'selected' : ''}>No</option></select></div></div>
      <div style="display:flex;justify-content:space-between;align-items:center"><span class="small muted">${c.id ? `Used ${c.used} time(s)` : ''}</span><button class="btn small green">${c.id ? 'Save' : 'Create coupon'}</button></div></form>`;
    P.innerHTML = `<p class="small muted">Coupons appear in the "Have a coupon?" box on checkout. Keep offers honest: real expiry dates and real limits.</p><h2>New coupon</h2>${form()}<h2>Coupons</h2>${coupons.map(form).join('') || '<div class="muted">None yet.</div>'}`;
    P.querySelectorAll('.cf').forEach(f => { f.onsubmit = async ev => { ev.preventDefault(); try { await api('/coupons', { method: 'POST', body: Object.fromEntries(new FormData(f)) }); ok('Coupon saved.'); tabs.coupons(); } catch (x) { err(x); } }; });
  };

  // ---------------- orders and refunds
  tabs.orders = async (q = '', status = 'paid', mode = '') => {
    const { orders } = await api(`/orders?q=${encodeURIComponent(q)}&status=${status}&mode=${mode}`);
    const count = s => orders.filter(o => o.status === s).length;
    P.innerHTML = `<div class="admin-order-toolbar"><input id="oq" type="search" aria-label="Search orders" placeholder="Search order, student, email or payment ID" value="${e(q)}"><select id="os" aria-label="Payment status"><option value="">All statuses</option>${['paid', 'created', 'failed'].map(s => `<option value="${s}" ${s === status ? 'selected' : ''}>${s === 'paid' ? 'Paid' : s === 'created' ? 'Awaiting payment' : 'Failed'}</option>`).join('')}</select>
      <select id="om" aria-label="Payment mode"><option value="">All payments</option><option value="live" ${mode === 'live' ? 'selected' : ''}>Live only</option><option value="demo" ${mode === 'demo' ? 'selected' : ''}>Demo only</option></select><button class="btn" id="ogo">Search</button></div>
      <div class="admin-order-summary"><span>${orders.length} order${orders.length === 1 ? '' : 's'} shown</span>${status === '' ? `<span>${count('paid')} paid</span><span>${count('created')} awaiting payment</span><span>${count('failed')} failed</span>` : ''}<span>Latest 300 matching orders</span></div>
      <div class="admin-order-list"><div class="admin-order-row head"><span>Order</span><span>Student</span><span>Items purchased</span><span>Amount</span><span>Status</span><span>Actions</span></div>
      ${orders.map(o => `<article class="admin-order-row"><div><strong>${e(o.order_no)}</strong><div class="admin-order-meta muted">${FC.date(o.created_at)}${o.mode === 'demo' ? ' · Demo' : ''}</div><div class="admin-order-meta muted">${e(o.rp_payment_id || '')}</div></div>
        <div class="admin-order-customer"><strong>${e(o.name)}</strong><div class="admin-order-meta muted">${e(o.email || '')}</div></div>
        <div class="admin-order-items">${o.items.map(i => `<strong>${e(i.title)}</strong>${i.kind !== 'item' ? `<div class="admin-order-meta muted">${e(i.kind)}</div>` : ''}`).join('')}${o.coupon ? `<div class="admin-order-meta muted">Coupon ${e(o.coupon)}</div>` : ''}</div>
        <div><strong>${R(o.amount_paise)}</strong></div>
        <div class="admin-order-status">${o.refund_status ? `<span class="pill red">${e(o.refund_status)}</span><div class="admin-order-meta muted">${R(o.refund_paise || 0)} refunded</div>` : `<span class="pill ${o.status === 'paid' ? 'free' : 'locked'}">${o.status === 'created' ? 'Awaiting' : e(o.status)}</span>`}${o.fail_reason ? `<div class="admin-order-meta muted">${e(o.fail_reason)}</div>` : ''}</div>
        <div class="admin-order-action">${o.status === 'paid' ? `<a class="btn small ghost" target="_blank" rel="noopener" href="/invoice/${encodeURIComponent(o.order_no)}">Invoice</a>${o.amount_paise > (o.refund_paise || 0) ? `<button class="btn small ghost" data-rf="${o.id}" data-amt="${rs(o.amount_paise - (o.refund_paise || 0))}">Refund</button>` : ''}` : ''}</div></article>`).join('') || '<div class="admin-order-empty">No orders match these filters.</div>'}</div>
      <p class="small muted">Partial refunds keep access active. Full refunds remove access from that order.</p>`;
    const go = () => tabs.orders(P.querySelector('#oq').value, P.querySelector('#os').value, P.querySelector('#om').value);
    P.querySelector('#ogo').onclick = go;
    P.querySelector('#oq').onkeydown = event => { if (event.key === 'Enter') go(); };
    P.querySelectorAll('[data-rf]').forEach(b => { b.onclick = async () => {
      const amt = prompt('Refund amount in ₹ (remaining balance shown). A full refund removes access for this order.', b.dataset.amt);
      if (amt === null) return;
      try { const result = await api(`/orders/${b.dataset.rf}/refund`, { method: 'POST', body: { amount: amt } }); ok(result.refund_status === 'refunded' ? 'Full refund recorded. Access removed.' : 'Partial refund recorded. Access remains active.'); go(); } catch (x) { err(x); }
    }; });
  };

  // ---------------- reports
  tabs.reports = async (demo = false) => {
    const d = await api('/reports' + (demo ? '?demo=1' : ''));
    const max = Math.max(1, ...d.daily.map(x => x.s));
    P.innerHTML = `<div style="display:flex;gap:8px;margin-bottom:12px"><button class="btn small ${demo ? 'ghost' : ''}" id="rl">Live sales</button><button class="btn small ${demo ? '' : 'ghost'}" id="rd">Demo orders</button></div>
      <div class="grid">${[['Paid orders', d.upsell.paidOrders], ['Order bumps taken', `${d.upsell.bumps.c} · ${R(d.upsell.bumps.s)}`], ['One-time offers taken', `${d.upsell.otos.c} · ${R(d.upsell.otos.s)}`], ['Upgrades (paid the difference)', d.upsell.upgrades], ['Checkout → paid (30 days)', `${d.funnel.paid} of ${d.funnel.started}`]]
        .map(([k, v]) => `<div class="card stat"><b>${v}</b><span class="muted small">${k}</span></div>`).join('')}</div>
      <h2>Daily sales (30 days)</h2><div class="card">${d.daily.map(x => `<div style="display:flex;gap:10px;align-items:center;margin:4px 0"><span class="small" style="width:90px">${x.d}</span><div class="prog" style="flex:1"><i style="width:${Math.round(100 * x.s / max)}%"></i></div><span class="small" style="width:120px;text-align:right">${R(x.s)} · ${x.n}</span></div>`).join('') || '<div class="muted">No sales yet.</div>'}</div>
      <h2>Revenue by product</h2><div class="card" style="padding:0"><table><tr><th>Product</th><th>Sold</th><th>Revenue</th></tr>${d.byProduct.map(x => `<tr><td>${e(x.title)}</td><td>${x.n}</td><td>${R(x.s)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">None yet.</td></tr>'}</table></div>
      <h2>Coupon usage</h2><div class="card" style="padding:0"><table><tr><th>Coupon</th><th>Orders</th><th>Discount given</th><th>Revenue</th></tr>${d.coupons.map(x => `<tr><td>${e(x.coupon)}</td><td>${x.n}</td><td>${R(x.off)}</td><td>${R(x.s)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">None yet.</td></tr>'}</table></div>
      <h2>Mock participation</h2><div class="card" style="padding:0"><table><tr><th>Test</th><th>Attempts</th><th>Students</th><th>Average score</th></tr>${d.mocks.map(x => `<tr><td>${e(x.title)}</td><td>${x.n}</td><td>${x.u}</td><td>${x.avg ?? '—'}</td></tr>`).join('')}</table></div>`;
    P.querySelector('#rl').onclick = () => tabs.reports(false); P.querySelector('#rd').onclick = () => tabs.reports(true);
  };

  // ---------------- settings and website text
  tabs.settings = async () => {
    const d = await api('/settings');
    const field = it => {
      const long = String(it.value).length > 90 || ['class_plan', 'faculty', 'faculty_disclaimer', 'faculty_more', 'home_sub', 'promo_text', 'schedule_text', 'business_address'].includes(it.key);
      const help = { early_bird_ends: 'Date and time in IST, e.g. 2027-01-10T23:59. Leave empty to hide the countdown. It must be a real deadline.', demo_payments: '1 = simulated payment window (works only while no Razorpay keys are set). 0 = off.',
         numbers: 'Home number strip: number|label|number|label…', oto_slug: 'Product (slug) offered on the success page', gst_registered: '1 = GST tax invoice with CGST/SGST/IGST; 0 = receipt without GST',
        courses_menu_label: 'Name of the students\' courses page in their menu, e.g. "My Courses", "My Batches", "My Programs".',
        whatsapp: 'Number with country code, e.g. 919876543210 (shows a WhatsApp help button)', class_plan: 'One class per line: unit | class title | flags. Flags: free = free preview; n=≈22 = class count shown for that unit.' }[it.key];
      return `<label>${e(it.key.replace(/_/g, ' '))}</label>${long ? `<textarea name="${e(it.key)}" rows="${it.key === 'class_plan' ? 16 : it.key === 'faculty' ? 6 : 3}">${e(it.value)}</textarea>` : `<input name="${e(it.key)}" value="${e(it.value)}">`}${help ? `<div class="small muted">${e(help)}</div>` : ''}`;
    };
    P.innerHTML = `<div class="card" style="margin-bottom:12px;background:${d.live.razorpay ? '#ecfdf3' : '#fff4d6'}"><b>Payments:</b> ${d.live.razorpay ? 'Razorpay keys are set: real payments are on, demo payments are off.' : 'No Razorpay keys yet: the demo payment window is used. Add keys in the .env file to go live (DEPLOY.md).'}
      <br><b>Login:</b> Students use email and password.</div>
      <form id="sf">${d.groups.map(g => `<div class="card" style="margin-bottom:12px"><h3 style="margin-top:0">${e(g.group)}</h3>${g.items.map(field).join('')}</div>`).join('')}<button class="btn green">Save settings</button></form>`;
    P.querySelector('#sf').onsubmit = async ev => { ev.preventDefault(); try { await api('/settings', { method: 'POST', body: { values: Object.fromEntries(new FormData(ev.target)) } }); ok('Saved. The website uses the new text now.'); } catch (x) { err(x); } };
  };

  // ---------------- announcements
  tabs.ann = async () => {
    const { items } = await api('/announcements');
    const form = (a = {}) => `<form class="card af" style="margin-bottom:10px"><input type="hidden" name="id" value="${a.id || ''}"><div class="filters"><div style="flex:2"><label>Title</label><input name="title" value="${e(a.title || '')}" required></div><div><label>Link (optional)</label><input name="link" value="${e(a.link || '')}" placeholder="/classes"></div></div>
      <label>Message</label><textarea name="body" rows="2">${e(a.body || '')}</textarea><div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px"><label style="font-weight:400;display:flex;gap:6px;margin:0"><input type="checkbox" name="pinned" ${a.pinned ? 'checked' : ''} style="width:18px;min-height:0">Pin to top</label>
      <span>${a.id ? `<button type="button" class="btn small red" data-del="${a.id}">Delete</button> ` : ''}<button class="btn small green">${a.id ? 'Save' : 'Post'}</button></span></div></form>`;
    P.innerHTML = `<p class="small muted">Announcements appear on every student's dashboard. Post the same on Telegram for reach.</p><h2>New announcement</h2>${form()}<h2>Posted</h2>${items.map(form).join('') || '<div class="muted">None.</div>'}`;
    P.querySelectorAll('.af').forEach(f => { f.onsubmit = async ev => { ev.preventDefault(); const o = Object.fromEntries(new FormData(f)); o.pinned = !!o.pinned; try { await api('/announcements', { method: 'POST', body: o }); ok('Posted.'); tabs.ann(); } catch (x) { err(x); } }; });
    P.querySelectorAll('[data-del]').forEach(b => { b.onclick = async () => { if (confirm('Delete this announcement?')) { await api('/announcements/' + b.dataset.del, { method: 'DELETE' }); tabs.ann(); } }; });
  };
};
