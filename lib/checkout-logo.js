// Razorpay's checkout runs outside this site, so a localhost image URL is not usable on a phone.
const PUBLIC_TEST_LOGO = 'https://raw.githubusercontent.com/muthuselvan1411/foodcatalysts/main/public/fc_logo.png';

function checkoutLogo(baseUrl, override = process.env.CHECKOUT_LOGO_URL) {
  if (override && /^https:\/\/[^\s/]+\//i.test(override)) return override;
  if (/^https:\/\/[^\s/]+/i.test(baseUrl || '')) return baseUrl.replace(/\/$/, '') + '/fc_logo.png';
  return PUBLIC_TEST_LOGO;
}

module.exports = { checkoutLogo, PUBLIC_TEST_LOGO };
