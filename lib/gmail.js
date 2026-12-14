const net = require('node:net');
const tls = require('node:tls');

function conversation(socket) {
  let buffer = '', lines = [], pending = null;
  const ready = [];
  const onData = chunk => {
    buffer += chunk.toString('utf8');
    for (;;) {
      const end = buffer.indexOf('\r\n'); if (end < 0) break;
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 2); lines.push(line);
      if (/^\d{3} /.test(line)) {
        const result = { code: Number(line.slice(0, 3)), lines }; lines = [];
        if (pending) { const p = pending; pending = null; p.resolve(result); } else ready.push(result);
      }
    }
  };
  const onError = error => { if (pending) { pending.reject(error); pending = null; } };
  const onTimeout = () => { onError(new Error('SMTP timed out')); socket.destroy(); };
  socket.on('data', onData); socket.on('error', onError); socket.on('timeout', onTimeout);
  const response = () => ready.length ? Promise.resolve(ready.shift()) : new Promise((resolve, reject) => { pending = { resolve, reject }; });
  return {
    expect: async (valid, command) => {
      if (command) socket.write(command + '\r\n');
      const result = await response();
      if (!valid.includes(result.code)) throw new Error(`SMTP ${result.code}: ${result.lines.at(-1)?.slice(4) || 'request failed'}`);
    },
    detach: () => { socket.off('data', onData); socket.off('error', onError); socket.off('timeout', onTimeout); }
  };
}

const base64Lines = value => Buffer.from(value).toString('base64').match(/.{1,76}/g).join('\r\n');
function buildMessage({ from, to, subject, text, html, logo }) {
  const headers = `From: Food Catalysts <${from}>\r\nTo: <${to}>\r\nSubject: ${subject}\r\nDate: ${new Date().toUTCString()}\r\nMIME-Version: 1.0\r\n`;
  if (!html) return headers + `Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${base64Lines(text)}\r\n`;
  const related = 'fc-related-' + require('node:crypto').randomBytes(8).toString('hex');
  const alternative = 'fc-alt-' + require('node:crypto').randomBytes(8).toString('hex');
  return headers + `Content-Type: multipart/related; boundary="${related}"\r\n\r\n` +
    `--${related}\r\nContent-Type: multipart/alternative; boundary="${alternative}"\r\n\r\n` +
    `--${alternative}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${base64Lines(text)}\r\n` +
    `--${alternative}\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${base64Lines(html)}\r\n--${alternative}--\r\n` +
    (logo ? `--${related}\r\nContent-Type: image/png\r\nContent-Transfer-Encoding: base64\r\nContent-ID: <food-catalysts-logo>\r\nContent-Disposition: inline; filename="food-catalysts-logo.png"\r\n\r\n${base64Lines(logo)}\r\n` : '') +
    `--${related}--\r\n`;
}

async function sendGmail({ from, password, to, subject, text, html, logo }) {
  if (!/^\S+@\S+\.\S+$/.test(from) || !/^\S+@\S+\.\S+$/.test(to)) throw new Error('Invalid email address');
  const plain = net.connect({ host: 'smtp.gmail.com', port: 587, timeout: 15000 });
  let secure;
  try {
    const early = conversation(plain);
    await new Promise((resolve, reject) => { plain.once('connect', resolve); plain.once('error', reject); plain.once('timeout', () => reject(new Error('SMTP connection timed out'))); });
    await early.expect([220]);
    await early.expect([250], 'EHLO foodcatalysts.local');
    await early.expect([220], 'STARTTLS');
    early.detach();
    secure = tls.connect({ socket: plain, servername: 'smtp.gmail.com', timeout: 15000 });
    await new Promise((resolve, reject) => { secure.once('secureConnect', resolve); secure.once('error', reject); secure.once('timeout', () => reject(new Error('SMTP TLS timed out'))); });
    const smtp = conversation(secure);
    await smtp.expect([250], 'EHLO foodcatalysts.local');
    await smtp.expect([334], 'AUTH LOGIN');
    await smtp.expect([334], Buffer.from(from).toString('base64'));
    await smtp.expect([235], Buffer.from(password.replace(/\s/g, '')).toString('base64'));
    await smtp.expect([250], `MAIL FROM:<${from}>`);
    await smtp.expect([250, 251], `RCPT TO:<${to}>`);
    await smtp.expect([354], 'DATA');
    const body = buildMessage({ from, to, subject, text, html, logo });
    secure.write(body + '.\r\n');
    await smtp.expect([250]);
    secure.write('QUIT\r\n');
    smtp.detach();
  } finally { (secure || plain).end(); }
}

module.exports = { sendGmail, buildMessage };
