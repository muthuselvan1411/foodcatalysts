// Password-first login and separate verified-email signup.
(async () => {
  const raw = FC.qs('next');
  const next = raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/dashboard';
  if (location.pathname === '/login' && FC.qs('signup')) { location.replace('/signup?next=' + encodeURIComponent(next)); return; }
  const me = await FC.me();
  if (me.user) { location.href = next; return; }
  const $ = id => document.getElementById(id), msg = $('msg');
  const signup = document.body.dataset.page === 'signup';
  const linked = $(signup ? 'login-link' : 'signup-link');
  if (linked) linked.href += '?next=' + encodeURIComponent(next);
  if (FC.qs('bye')) FC.show(msg, 'You have logged out.', 'ok');
  if (FC.qs('why') === 'elsewhere' || me.loggedOutReason === 'elsewhere') FC.show(msg, 'Your account was opened on another device. Log in again to continue here.');
  const busy = (form, value) => { form.querySelectorAll('button').forEach(button => { button.disabled = value; }); };
  let email = '';

  if (!signup) {
    const showCode = on => {
      $('pw').hidden = on; $('use-code').hidden = on; $('otp-flow').hidden = !on;
      msg.className = 'msg';
      if (on) { $('otp-email').value = $('ident').value; $('otp-email').focus(); }
      else $('ident').focus();
    };
    $('use-code').onclick = () => showCode(true);
    $('use-password').onclick = () => showCode(false);
    $('pw').onsubmit = async event => {
      event.preventDefault(); const form = event.target; busy(form, true);
      try { await FC.api('/api/account/login', { method: 'POST', body: Object.fromEntries(new FormData(form)) }); location.href = next; }
      catch (error) { FC.show(msg, error.message); busy(form, false); }
    };
  }

  $('send').onsubmit = async event => {
    event.preventDefault(); const form = event.target; email = $('otp-email').value.trim().toLowerCase(); busy(form, true);
    try {
      await FC.api('/api/account/email-otp/send', { method: 'POST', body: { email } });
      $('sent-to').textContent = email; form.hidden = true; $('verify').hidden = false; $('code').focus(); msg.className = 'msg';
    } catch (error) { FC.show(msg, error.message); } finally { busy(form, false); }
  };
  $('change-email').onclick = () => { $('verify').hidden = true; if (signup) $('profile').hidden = true; $('send').hidden = false; $('code').value = ''; $('otp-email').focus(); };
  async function verify(profile) {
    const form = profile ? $('profile') : $('verify'); busy(form, true);
    try {
      const body = { email, code: $('code').value, mode: signup ? 'signup' : 'login' };
      if (profile) { body.name = $('name').value.trim(); body.password = $('new-password').value; }
      const result = await FC.api('/api/account/email-otp/verify', { method: 'POST', body });
      if (result.needProfile && signup) { $('verify').hidden = true; $('profile').hidden = false; $('name').focus(); return; }
      location.href = next;
    } catch (error) { FC.show(msg, error.message); } finally { busy(form, false); }
  }
  $('verify').onsubmit = event => { event.preventDefault(); verify(false); };
  if (signup) $('profile').onsubmit = event => { event.preventDefault(); verify(true); };
})().catch(error => { const msg = document.getElementById('msg'); if (msg) FC.show(msg, error.message); });
