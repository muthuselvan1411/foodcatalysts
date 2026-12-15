// Admin → Buyers: who bought which course, with all payment details, filters and Excel download.
window.FCAdminBuyers = function ({ tabs, P, ok, err }) {
  const e = FC.esc;
  const R = n => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  let last = { status: 'paid', mode: '', product: '', from: '', to: '', q: '', admin: '' };

  const query = f => new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v != null)).toString();

  tabs.buyers = async (f = last) => {
    last = f;
    const d = await FC.api('/api/admin/store/buyers?' + query(f));
    const paid = d.status === 'paid', s = d.summary;
    const accessPill = a => /^Active/.test(a) ? `<span class="pill free">${e(a)}</span>` : a ? `<span class="pill locked">${e(a)}</span>` : '';
    const groups = new Map();
    for (const r of d.rows) {
      const key = r.order_no || `grant-${r.student_id}-${r.course_id}-${r.date}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }
    P.innerHTML = `<div class="card"><h2 style="margin-top:0">Purchases and access</h2>
      <div class="small muted">One card per order, with the student, courses, payment, and current access together.${f.product ? ' Totals include every item in a matching order.' : ''}</div>
      <form id="bf" style="margin-top:10px">
        <div class="filters" style="align-items:end">
          <div><label>Show</label><select name="status"><option value="paid">Paid purchases</option><option value="unpaid" ${f.status === 'unpaid' ? 'selected' : ''}>Unfinished / failed payments</option></select></div>
          <div style="flex:2"><label>Course</label><select name="product"><option value="">All courses</option>${d.courses.map(c => `<option value="${c.id}" ${String(c.id) === String(f.product) ? 'selected' : ''}>${e(c.title)}</option>`).join('')}</select></div>
          <div><label>Payments</label><select name="mode"><option value="">Real and demo</option><option value="live" ${f.mode === 'live' ? 'selected' : ''}>Real only</option><option value="demo" ${f.mode === 'demo' ? 'selected' : ''}>Demo only</option></select></div>
        </div>
        <div class="filters" style="align-items:end">
          <div><label>From</label><input type="date" name="from" value="${e(f.from)}"></div>
          <div><label>To</label><input type="date" name="to" value="${e(f.to)}"></div>
          <div style="flex:2"><label>Search</label><input name="q" value="${e(f.q)}" placeholder="Name, mobile, e-mail, order no or payment ID"></div>
        </div>
        <label style="font-weight:400;display:flex;gap:8px;margin-top:8px"><input type="checkbox" name="admin" value="1" ${f.admin === '1' ? 'checked' : ''} style="width:18px;min-height:0;flex:none">Also list courses given free by an admin</label>
        <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn">Show</button><button type="button" class="btn ghost" id="clear">Clear filters</button>
          <a class="btn green" id="xl" href="/api/admin/store/buyers.xlsx?${query(f)}">Download Excel (${s.rows} item${s.rows === 1 ? '' : 's'})</a></div>
      </form></div>
      <div class="grid" style="margin-top:14px">${[['Students', s.students], ['Orders', s.orders], ['Courses bought', s.rows]].concat(paid ? [['Collected (incl. GST)', R(s.collected)], ['Refunded', R(s.refunded)], ['Net', R(s.net)]] : [])
        .map(([k, v]) => `<div class="card stat"><b>${v}</b><span class="muted small">${k}</span></div>`).join('')}</div>
      ${d.byCourse.length > 1 ? `<details class="card" style="margin-top:14px"><summary><b>By course (${d.byCourse.length})</b></summary><table style="margin-top:8px"><tr><th>Course</th><th>Count</th><th>Paid</th></tr>
        ${d.byCourse.map(c => `<tr><td>${e(c.course)}</td><td>${c.n}</td><td>${R(c.paid)}</td></tr>`).join('')}</table></details>` : ''}
      <div class="buyer-list">${[...groups.values()].map(items => {
        const r = items[0], grant = !r.order_no;
        const attention = paid && !grant && ((!r.payment_id && r.mode !== 'Demo') || !r.invoice_no || (r.refund !== 'Refunded' && items.some(it => it.access === 'No access')));
        return `<article class="buyer-order card"><div class="buyer-order-head"><div><div class="small muted">${e(r.date)} ${r.mode === 'Demo' ? '<span class="pill">Demo</span>' : ''} ${attention ? '<span class="pill locked">Check record</span>' : ''}</div><h3>${e(r.name || 'Student')} <span class="small muted">#${r.student_id}</span></h3><div class="small">${e(r.email)}${r.phone ? ` · ${e(r.phone)}` : ''}</div></div>
          <div class="buyer-total"><div class="small muted">${grant ? 'Admin grant' : 'Order total'}</div><b>${grant ? 'Free' : R(r.order_total)}</b><div class="small">${r.refund ? `${e(r.refund)}: ${R(r.refunded)}` : e(r.status)}</div></div></div>
          <div class="buyer-items">${items.map(it => `<div class="buyer-item"><div><b>${e(it.course)}</b>${it.how !== 'Bought' ? `<div class="small muted">${e(it.how)}</div>` : ''}</div><div class="buyer-item-right"><b>${R(it.paid)}</b>${accessPill(it.access)}</div></div>`).join('')}</div>
          <details class="buyer-detail"><summary>Order and billing details</summary><div class="buyer-detail-grid"><div><span>Order</span><b>${e(r.order_no || 'Admin grant')}</b></div><div><span>Payment ID</span><b>${e(r.payment_id || '—')}</b></div><div><span>Invoice</span><b>${e(r.invoice_no || '—')}</b></div><div><span>Billing name</span><b>${e(r.bill_name || '—')}</b></div><div><span>Billing email</span><b>${e(r.bill_email || '—')}</b></div><div><span>Billing mobile</span><b>${e(r.bill_phone || '—')}</b></div><div><span>State</span><b>${e(r.state || '—')}</b></div><div><span>GST in order</span><b>${R(r.gst)}</b></div>${r.coupon ? `<div><span>Coupon</span><b>${e(r.coupon)}</b></div>` : ''}</div></details></article>`;
      }).join('') || `<div class="card muted">${paid ? 'No purchases match these filters.' : 'No unfinished payments.'}</div>`}</div>
      ${d.more ? `<p class="small muted">Showing the latest 1,000 rows. The Excel file has all ${s.rows}.</p>` : ''}
      <p class="small muted">The Excel file also has billing name/e-mail/mobile, invoice no, order total, GST, and a Summary sheet. It contains students' personal details: keep it private.</p>`;
    const form = P.querySelector('#bf');
    form.onsubmit = ev => { ev.preventDefault(); const o = Object.fromEntries(new FormData(form)); o.admin = form.admin.checked ? '1' : ''; tabs.buyers(o).catch(err); };
    P.querySelector('#clear').onclick = () => tabs.buyers({ status: 'paid', mode: '', product: '', from: '', to: '', q: '', admin: '' }).catch(err);
  };
};
