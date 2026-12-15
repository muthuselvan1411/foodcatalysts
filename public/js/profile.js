(async () => {
  const me = await FC.requireLogin();
  const cfg = await FC.api('/api/shop/config');
  const u = me.user, e = FC.esc;
  const targets = ['TN FSO 2027', 'FSSAI CFSO 2027', 'FSSAI Technical Officer 2027', 'Other state FSO', 'Food Analyst'];
  document.getElementById('box').innerHTML = `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">
  <form class="card" id="f"><h3 style="margin-top:0">Your details</h3>
    <label>Name</label><input name="name" value="${e(u.name)}" required>
    <label>E-mail</label><input name="email" type="email" value="${e(u.email)}" required>
    <label>Exam target</label><select name="target">${targets.map(t => `<option ${t === u.exam_target ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <label>State</label><select name="state"><option value="">Select</option>${cfg.states.map(s => `<option ${s === u.state ? 'selected' : ''}>${e(s)}</option>`).join('')}</select>
    <label>New password (optional)</label><input name="password" type="password" autocomplete="new-password" placeholder="Leave empty if you use email codes">
    <button class="btn" style="margin-top:14px">Save</button></form>
  <div><div class="card"><h3 style="margin-top:0">My devices</h3>${me.devices.map(d => `<div style="padding:10px 0;border-bottom:1px solid #e8e0ef"><strong>${e(d.label)}</strong>${d.active ? ' <span class="small">Signed in</span>' : ''}${d.current ? ' <span class="small">This device</span>' : ''}<div class="small muted">Last seen ${FC.date(d.last_seen || d.first_seen)}${d.last_ip ? ` · IP ${e(d.last_ip)}` : ''}</div></div>`).join('') || '<div class="muted">None</div>'}
    <div class="small muted" style="margin-top:8px">Only one device can be signed in at a time. Log out here before signing in on another device. If you lose access to this device, contact support.</div></div>
    <div class="card" style="margin-top:14px"><h3 style="margin-top:0">Account</h3><div class="small muted">Student ID: ${u.id}</div><button class="btn ghost" id="lo" style="margin-top:10px">Log out</button></div></div></div>`;
  const msg = document.getElementById('msg');
  document.getElementById('f').onsubmit = async ev => {
    ev.preventDefault();
    try { await FC.api('/api/account/profile', { method: 'POST', body: Object.fromEntries(new FormData(ev.target)) }); FC.show(msg, 'Saved.', 'ok'); ev.target.password.value = ''; }
    catch (err) { FC.show(msg, err.message); }
  };
  document.getElementById('lo').onclick = async () => { await FC.api('/api/account/logout', { method: 'POST', body: {} }); location.href = '/'; };
})().catch(e => FC.show(document.getElementById('msg'), e.message));
