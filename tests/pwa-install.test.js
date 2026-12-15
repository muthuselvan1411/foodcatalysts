const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('local-network HTTP explains why the PWA cannot be installed', () => {
  const status = { textContent: '' };
  const button = { disabled: false, setAttribute(name, value) { this[name] = value; } };
  const document = { readyState: 'complete', getElementById(id) { return id === 'install-status' ? status : id === 'install-app-button' ? button : null; } };
  const source = fs.readFileSync(path.join(__dirname, '../public/js/pwa.js'), 'utf8');
  vm.runInNewContext(source, { window: { isSecureContext: false }, navigator: {}, document });
  assert.match(status.textContent, /needs HTTPS/);
  assert.equal(button.disabled, true);
});
