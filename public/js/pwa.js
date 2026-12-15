(() => {
  if (!window.isSecureContext || !('serviceWorker' in navigator)) {
    const explain = () => {
      const status = document.getElementById('install-status');
      const button = document.getElementById('install-app-button');
      if (status) status.textContent = !window.isSecureContext
        ? 'App installation needs HTTPS. This local Wi-Fi address uses HTTP, so you can browse the site here but install it after the HTTPS site is live.'
        : 'This browser does not support installing the Food Catalysts PWA. Try Chrome or Safari.';
      if (button) { button.disabled = true; button.setAttribute('aria-disabled', 'true'); }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', explain, { once: true }); else explain();
    return;
  }
  const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let promptEvent;
  const updateInstall = () => {
    if (installed()) {
      document.querySelectorAll('.install-head,.nav-install,.pwa-install').forEach(el => el.remove());
      const button = document.getElementById('install-app-button'); if (button) button.hidden = true;
      const status = document.getElementById('install-status'); if (status) status.textContent = 'Food Catalysts is installed on this device.';
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', updateInstall, { once: true }); else updateInstall();
  document.addEventListener('click', async e => {
    if (e.target?.id !== 'install-app-button' || installed()) return;
    const status = document.getElementById('install-status');
    if (!promptEvent) { if (status) status.textContent = 'Use your browser menu to install this app. On iPhone, use Safari Share → Add to Home Screen.'; return; }
    const p = promptEvent; promptEvent = null; await p.prompt();
    if (status) status.textContent = 'Follow your browser’s installation instructions.';
  });
  navigator.serviceWorker.register('/sw.js').then(reg => {
    let refreshing = false;
    const busy = () => /^(\/checkout|\/watch|\/exam|\/order\/)/.test(location.pathname);
    const showUpdate = () => {
      if (busy() || !navigator.serviceWorker.controller || !reg.waiting || document.querySelector('.pwa-update')) return;
      const bar = document.createElement('div'); bar.className = 'pwa-update'; bar.setAttribute('role', 'status');
      bar.innerHTML = '<span>A new version is ready.</span><button type="button">Refresh</button><button type="button" aria-label="Dismiss">Close</button>';
      bar.querySelectorAll('button')[0].onclick = () => reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
      bar.querySelectorAll('button')[1].onclick = () => bar.remove(); document.body.append(bar);
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!refreshing && !busy()) { refreshing = true; location.reload(); } });
    showUpdate();
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed') showUpdate();
      });
    });
  }).catch(() => {});
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); promptEvent = e;
    const headerInstall = document.querySelector('.install-head');
    if (headerInstall && getComputedStyle(headerInstall).display !== 'none') return;
    if (installed() || location.pathname === '/install' || sessionStorage.getItem('fc-install-dismissed')) return;
    const button = document.createElement('button'); button.className = 'pwa-install'; button.textContent = 'Install app';
    button.onclick = async () => { if (!promptEvent) return; const p = promptEvent; promptEvent = null; button.remove(); await p.prompt(); sessionStorage.setItem('fc-install-dismissed', '1'); };
    document.body.append(button);
  });
  if (/iPhone|iPad/.test(navigator.userAgent) && !installed() && !sessionStorage.getItem('fc-ios-install-dismissed')) {
    const show = () => {
      if (!document.body || location.pathname.startsWith('/checkout')) return;
      const bar = document.createElement('div'); bar.className = 'pwa-ios'; bar.setAttribute('role', 'status');
      bar.innerHTML = '<span>Install Food Catalysts: tap Share, then Add to Home Screen.</span><button type="button" aria-label="Dismiss">Close</button>';
      bar.querySelector('button').onclick = () => { sessionStorage.setItem('fc-ios-install-dismissed', '1'); bar.remove(); };
      document.body.append(bar);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show, { once: true }); else show();
  }
})();
