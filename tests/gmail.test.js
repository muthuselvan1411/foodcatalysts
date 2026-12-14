const net = require('node:net'), tls = require('node:tls');
const { EventEmitter } = require('node:events');
const originalNet = net.connect, originalTls = tls.connect;
const commands = [];
class FakeSocket extends EventEmitter {
  constructor(secure = false) { super(); this.secure = secure; queueMicrotask(() => { this.emit(secure ? 'secureConnect' : 'connect'); if (!secure) this.reply('220 ready'); }); }
  reply(line) { queueMicrotask(() => this.emit('data', Buffer.from(line + '\r\n'))); }
  write(data) {
    commands.push(data);
    if (this.dataMode) { this.dataMode = false; this.reply('250 accepted'); return true; }
    const command = data.trim();
    if (command === 'EHLO foodcatalysts.local') { this.reply('250-Hello'); this.reply('250 AUTH LOGIN'); }
    else if (command === 'STARTTLS') this.reply('220 go ahead');
    else if (command === 'AUTH LOGIN') this.reply('334 username');
    else if (command === Buffer.from('sender@gmail.com').toString('base64')) this.reply('334 password');
    else if (command === Buffer.from('app-password').toString('base64')) this.reply('235 authenticated');
    else if (command.startsWith('MAIL FROM:') || command.startsWith('RCPT TO:')) this.reply('250 ok');
    else if (command === 'DATA') { this.dataMode = true; this.reply('354 send body'); }
    else if (command === 'QUIT') this.reply('221 bye');
    return true;
  }
  end() {}
  destroy() {}
}
net.connect = options => { if (options.port !== 587) throw new Error('Expected port 587'); return new FakeSocket(); };
tls.connect = () => new FakeSocket(true);
(async () => { try {
  await require('../lib/gmail').sendGmail({ from: 'sender@gmail.com', password: 'app-password', to: 'student@example.com', subject: 'Your code', text: 'Your code is 123456.' });
  if (!commands.includes('STARTTLS\r\n') || !commands.some(x => x.includes('To: <student@example.com>') && x.includes(Buffer.from('Your code is 123456.').toString('base64')))) throw new Error('SMTP sequence or message missing');
  console.log('Gmail STARTTLS protocol test passed');
} finally { net.connect = originalNet; tls.connect = originalTls; } })().catch(e => { console.error(e); process.exitCode = 1; });
