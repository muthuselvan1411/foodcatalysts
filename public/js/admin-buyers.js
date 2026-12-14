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
    P.innerHTML = `<div class="card"><h2 style="margin-top:0">👥 Buyers</h2>
      <div class="small muted">One row for every course bought. Courses inside a bundle are not listed separately: the bundle is the course bought.</div>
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
          <a class="btn green" id="xl" href="/api/admin/store/buyers.xlsx?${query(f)}">⬇ Download Excel (${s.rows} row${s.rows === 1 ? '' : 's'})</a></div>
      </form></div>
      <div class="grid" style="margin-top:14px">${[['Students', s.students], ['Orders', s.orders], ['Courses bought', s.rows]].concat(paid ? [['Collected (incl. GST)', R(s.collected)], ['Refunded', R(s.refunded)], ['Net', R(s.net)]] : [])
        .map(([k, v]) => `<div class="card stat"><b>${v}</b><span class="muted small">${k}</span></div>`).join('')}</div>
      ${d.byCourse.length > 1 ? `<details class="card" style="margin-top:14px"><summary><b>By course (${d.byCourse.length})</b></summary><table style="margin-top:8px"><tr><th>Course</th><th>Count</th><th>Paid</th></tr>
        ${d.byCourse.map(c => `<tr><td>${e(c.course)}</td><td>${c.n}</td><td>${R(c.paid)}</td></tr>`).join('')}</table></details>` : ''}
      <div class="card" style="padding:0;overflow:auto;margin-top:14px"><table><tr><th>Date</th><th>Student</th><th>Course</th><th>Paid</th><th>Discounts</th><th>Order / payment</th><th>${paid ? 'Refund' : 'Status'}</th><th>Access now</th></tr>
        ${d.rows.map(r => `<tr><td style="white-space:nowrap">${e(r.date)}</td>
          <td><b>${e(r.name)}</b><div class="small muted">ID ${r.student_id} · ${e(r.phone)}<br>${e(r.email)}${r.state ? ' · ' + e(r.state) : ''}</div></td>
          <td>${e(r.course)}${r.how !== 'Bought' ? `<div class="small muted">${e(r.how)}</div>` : ''}</td>
          <td style="white-space:nowrap"><b>${R(r.paid)}</b>${r.price !== r.paid ? `<div class="small muted">price ${R(r.price)}</div>` : ''}</td>
          <td class="small">${[r.credit && 'upgrade −' + R(r.credit), r.special && 'offer −' + R(r.special), r.coupon && `${e(r.coupon)} −${R(r.discount)}`].filter(Boolean).join('<br>')}</td>
          <td class="small">${e(r.order_no)}${r.mode === 'Demo' ? ' <span class="pill">Demo</span>' : ''}<div class="muted">${e(r.payment_id)}</div></td>
          <td class="small">${paid ? (r.refund ? `<span class="pill locked">${e(r.refund)}</span> ${R(r.refunded)}` : '') : e(r.status)}</td>
          <td class="small">${accessPill(r.access)}</td></tr>`).join('') || `<tr><td colspan="8" class="muted">${paid ? 'No purchases match these filters.' : 'No unfinished payments.'}</td></tr>`}
      </table></div>
      ${d.more ? `<p class="small muted">Showing the latest 1,000 rows. The Excel file has all ${s.rows}.</p>` : ''}
      <p class="small muted">The Excel file also has billing name/e-mail/mobile, invoice no, order total, GST, and a Summary sheet. It contains students' personal details: keep it private.</p>`;
    const form = P.querySelector('#bf');
    form.onsubmit = ev => { ev.preventDefault(); const o = Object.fromEntries(new FormData(form)); o.admin = form.admin.checked ? '1' : ''; tabs.buyers(o).catch(err); };
    P.querySelector('#clear').onclick = () => tabs.buyers({ status: 'paid', mode: '', product: '', from: '', to: '', q: '', admin: '' }).catch(err);
  };
};
