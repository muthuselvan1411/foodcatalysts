const fs = require('node:fs');
const path = require('node:path');

const logo = fs.readFileSync(path.join(__dirname, '..', 'public', 'fc_logo.png'));

function otpEmail(code, logoUrl = 'cid:food-catalysts-logo') {
  const logoHtml = logoUrl ? `<img src="${logoUrl}" width="76" height="76" alt="Food Catalysts" style="display:block;border:0;border-radius:50%;background:#fbebb0">` : '';
  const text = `Food Catalysts sign-in code: ${code}\n\nThis code expires in 10 minutes. Enter it on the Food Catalysts login page. Never share this code.\n\nIf you did not request a code, you can ignore this email.`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Food Catalysts sign-in code</title></head>
  <body style="margin:0;padding:0;background:#f5f2ea;font-family:Arial,Helvetica,sans-serif;color:#2b1745">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;background:#f5f2ea"><tr><td align="center" style="padding:32px 12px">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;border-collapse:separate;background:#fffdf6;border:1px solid #e8e0d5;border-radius:18px;overflow:hidden">
  <tr><td align="center" style="padding:30px 28px 24px;background:#2b1745">${logoHtml}<div style="margin-top:14px;color:#fbebb0;font-size:14px;letter-spacing:2px;font-weight:700">FOOD CATALYSTS</div></td></tr>
  <tr><td style="padding:34px 34px 12px"><div style="font-size:12px;letter-spacing:1.6px;text-transform:uppercase;font-weight:700;color:#1e9e6a">Secure sign-in</div><h1 style="font-size:27px;line-height:1.25;margin:12px 0;color:#2b1745">Your sign-in code</h1><p style="font-size:16px;line-height:1.6;margin:0 0 24px;color:#514761">Enter this code on the Food Catalysts login page to continue.</p>
  <div style="text-align:center;background:#fbebb0;border:1px solid #e8d580;border-radius:12px;padding:20px 12px;font-size:36px;font-weight:800;letter-spacing:8px;color:#2b1745">${code}</div>
  <p style="font-size:14px;line-height:1.6;margin:22px 0;color:#514761">This code expires in <strong>10 minutes</strong>. For your security, do not share it with anyone.</p>
  </td></tr>
  <tr><td style="padding:0 34px 30px"><div style="border-top:1px solid #e8e0d5;padding-top:18px;font-size:13px;line-height:1.6;color:#756d7e">Did not request this code? You can safely ignore this email. Your account remains secure.</div></td></tr>
  </table><div style="max-width:560px;padding:18px 12px;color:#756d7e;font-size:12px;line-height:1.5;text-align:center">Food Catalysts · Exam preparation and learning<br>This is an automated account security email.</div>
  </td></tr></table></body></html>`;
  return { text, html, logo };
}

module.exports = { otpEmail };
