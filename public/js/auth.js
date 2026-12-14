// Email OTP for students; password sign-in for admins and existing accounts.
(async () => {
  const me = await FC.me();
  const raw = FC.qs('next');
  const next = raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/dashboard';
  if (me.user) { location.href = next; return; }
  const $ = id => document.getElementById(id), msg = $('msg');
  if (FC.qs('signup')) { $('ttl').textContent = 'Create your account'; $('sub').textContent = 'Enter your email to get a one-time code.'; }
  else $('ttl').textContent = 'Log in';
  if (FC.qs('bye')) FC.show(msg, 'You have logged out.', 'ok');
  if (FC.qs('why') === 'elsewhere' || me.loggedOutReason === 'elsewhere') FC.show(msg, 'You were logged out because your account was opened on another device. Log in again to continue here.');
  let email = '';
  const busy = (form, value) => { form.querySelectorAll('button').forEach(b => { b.disabled = value; }); };
  $('send').onsubmit = async ev => {
    ev.preventDefault(); const form = ev.target; email = $('otp-email').value.trim().toLowerCase(); busy(form, true);
    try { await FC.api('/api/account/email-otp/send', { method: 'POST', body: { email } }); $('sent-to').textContent = email; form.hidden = true; $('verify').hidden = false; $('code').focus(); }
    catch (err) { FC.show(msg, err.message); } finally { busy(form, false); }
  };
  $('change-email').onclick = () => { $('verify').hidden = true; $('profile').hidden = true; $('send').hidden = false; $('code').value = ''; };
  const verify = async name => {
    const form = name ? $('profile') : $('verify'); busy(form, true);
    try { const result = await FC.api('/api/account/email-otp/verify', { method: 'POST', body: { email, code: $('code').value, ...(name ? { name } : {}) } });
      if (result.needProfile) { $('verify').hidden = true; $('profile').hidden = false; $('name').focus(); return; }
      location.href = next;
    } catch (err) { FC.show(msg, err.message); } finally { busy(form, false); }
  };
  $('verify').onsubmit = ev => { ev.preventDefault(); verify(); };
  $('profile').onsubmit = ev => { ev.preventDefault(); verify($('name').value); };
  $('pw').onsubmit = async ev => { ev.preventDefault(); const form = ev.target; busy(form, true);
    try { await FC.api('/api/account/login', { method: 'POST', body: Object.fromEntries(new FormData(form)) }); location.href = next; }
    catch (err) { FC.show(msg, err.message); busy(form, false); }
  };
})();
