// Server-rendered page shell with full SEO metadata (Google, WhatsApp/Telegram previews, structured data).
const cfg = require('./config');
const chrome = require('./chrome');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const abs = p => cfg.BASE_URL.replace(/\/$/, '') + p;

function layout({ req, title, description, path = '/', body, jsonld = [], scripts = [], noindex = false, ogType = 'website', breadcrumbs, active, mobilebar = true, bodyClass = '' }) {
  const user = req && req.user;
  const fullTitle = title.includes(cfg.SITE_NAME) ? title : `${title} | ${cfg.SITE_NAME}`;
  const desc = (description || cfg.SITE_DESCRIPTION).replace(/\s+/g, ' ').slice(0, 300);
  const ld = [...jsonld];
  if (breadcrumbs && breadcrumbs.length) {
    ld.push({ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [['Home', '/'], ...breadcrumbs].map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(p) })) });
  }
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(abs(path))}">
<meta name="robots" content="${noindex || !cfg.LIVE_SITE || !/^https:\/\/[^/]+\.[^/]+/.test(cfg.BASE_URL) ? 'noindex,nofollow' : 'index,follow,max-image-preview:large'}">
${cfg.GOOGLE_SITE_VERIFICATION ? `<meta name="google-site-verification" content="${esc(cfg.GOOGLE_SITE_VERIFICATION)}">` : ''}
<meta property="og:site_name" content="${esc(cfg.SITE_NAME)}"><meta property="og:type" content="${ogType}">
<meta property="og:title" content="${esc(fullTitle)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(abs(path))}"><meta property="og:image" content="${esc(abs('/og-banner.jpg'))}">
<meta property="og:image:alt" content="Food Catalysts exam preparation">
<meta property="og:locale" content="en_IN"><meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(fullTitle)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(abs('/og-banner.jpg'))}">
<link rel="icon" href="/fc_logo.png"><link rel="apple-touch-icon" href="/fc_logo.png">
<link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#2b1745">
<link rel="stylesheet" href="/css/app.css?v=22">
${ld.map(j => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, '\\u003c')}</script>`).join('\n')}
<link rel="preload" href="/fonts/poppins-latin-800-normal.woff2" as="font" type="font/woff2" crossorigin>
</head><body data-page="public" class="${mobilebar ? 'has-mobilebar' : ''} ${bodyClass}">
${chrome.header(user, active || (req ? req.path : path))}
<main id="main">
${body}
</main>
${chrome.footer()}
${chrome.floating(user, { mobilebar })}
<script src="/js/common.js?v=10"></script>
<script src="/js/pwa.js?v=5"></script>
${scripts.map(s => `<script src="${esc(s)}"></script>`).join('\n')}
</body></html>`;
}

function orgLd() {
  return {
    '@context': 'https://schema.org', '@type': 'EducationalOrganization', name: cfg.SITE_NAME, url: abs('/'), logo: abs('/fc_logo.png'),
    description: cfg.SITE_DESCRIPTION, slogan: 'Simplifying Safety, Igniting Knowledge', sameAs: [cfg.YOUTUBE_URL, cfg.TELEGRAM_URL],
    ...(cfg.CONTACT_PHONE ? { telephone: cfg.CONTACT_PHONE } : {}),
  };
}

const slugify = s => String(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

module.exports = { layout, esc, abs, orgLd, slugify };
