const { TextEncoder, TextDecoder } = require('node:util');
const { webcrypto } = require('node:crypto');
const read = require('node:fs').readFileSync;
const screenHtml = read('index.html', 'utf8').match(/<div id="llGate">[\s\S]*?<\/form><\/div>/)[0];
const pin = '34205981';
const ledger = 'oc_ledger_v2';
const profile = 'llInvoicePaymentV1';
const get = (s) => document.querySelector(s);

beforeAll(() => {
  Object.assign(global, { TextEncoder, TextDecoder });
  Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true });
});
beforeEach(() => {
  localStorage.clear();
  window.opener = null;
  delete window.llStore;
});
function openPage(path = '/') {
  history.replaceState(null, '', path);
  document.body.innerHTML =
    screenHtml +
    '<aside class="sidebar"><div class="brand"></div></aside><script type="text/ll-locked">void 0;</script>';
  jest.isolateModules(() => require('../src/lock'));
}
async function enter(value = pin, other = value) {
  get('#llPin').value = value;
  get('#llRepeat').value = other;
  await get('form').onsubmit({ preventDefault: jest.fn() });
}
test('migrates records, rejects an incorrect PIN and restores the most recent write', async () => {
  localStorage.setItem(ledger, 'legacy client');
  openPage();
  await enter(pin, '00000000');
  expect(get('[role=status]').textContent).toMatch(/do not match/);
  expect(localStorage.getItem(ledger)).toBe('legacy client');
  await enter();
  expect(window.llStore.getItem(ledger)).toBe('legacy client');
  expect(localStorage.getItem(ledger)).toBeNull();
  const a = window.llStore.setItem(ledger, 'first');
  const b = window.llStore.setItem(ledger, 'final client');
  const guard = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(guard);
  expect(guard.defaultPrevented).toBe(true);
  await Promise.all([a, b]);
  expect(JSON.stringify(localStorage)).not.toContain('final client');
  delete window.llStore;
  openPage();
  await enter('00000000');
  expect(window.llStore).toBeUndefined();
  expect(get('[role=status]').textContent).toMatch(/Incorrect PIN/);
  await enter();
  expect(window.llStore.getItem(ledger)).toBe('final client');
  expect(window.llStore.getItem('oc_missing')).toBeNull();
  await window.llStore.removeItem(ledger);
  expect(window.llStore.getItem(ledger)).toBeNull();
  const child = { location: { pathname: '/tools/invoice-generator.html' } };
  expect(window.llClaim(child)).toBeUndefined();
  window.llAllow(child, child.location.pathname);
  expect(window.llClaim(child).extractable).toBe(false);
  expect(window.llClaim(child)).toBeUndefined();
  window.dispatchEvent(new Event('pagehide'));
  expect(document.documentElement.classList.contains('ll-open')).toBe(false);
});
test('reads only invoice fields and restricts access by document', async () => {
  openPage();
  const f = get('#setupInvoice');
  await f.onchange();
  let source = 'bad';
  Object.defineProperty(f, 'files', { value: [{ text: async () => source }] });
  await f.onchange();
  expect(get('[role=status]').textContent).toMatch(/Could not read/);
  source = `const sender = Object.freeze({senderBusiness:"Studio",senderName:"Sample",senderEmail:"demo@example.com",senderPhone:"555",senderAddress:"Demo"});
const bank = Object.freeze({name:"Demo",address:"Demo",beneficiary:"Demo",routing:"000000000",account:"00000000",type:"Test"});
<a href="https://www.paypal.me/sample"></a><img class="payment-qr" src="data:image/jpeg;base64,AAAA">`;
  await f.onchange();
  expect(get('[role=status]').textContent).toMatch(/Invoice ready/);
  await enter();
  expect(JSON.stringify(localStorage)).not.toContain('demo@example.com');
  expect(window.llStore.getItem(profile)).toBeNull();
  openPage('/tools/invoice-generator.html');
  await enter();
  expect(JSON.parse(window.llStore.getItem(profile)).sender.senderEmail).toBe('demo@example.com');
  expect(window.llStore.getItem(ledger)).toBeNull();
  const n = 'literaryLabInvoiceNextV1';
  await window.llStore.setItem(n, '30');
  expect(window.llStore.getItem(n)).toBe('30');
  await window.llStore.removeItem(n);
  expect(window.llStore.getItem(n)).toBeNull();
  window.dispatchEvent(
    new StorageEvent('storage', { key: 'll.vault.1.' + profile, newValue: null }),
  );
  expect(window.llStore.getItem(profile)).toBeNull();
  openPage('/tools/proposal-generator.html');
  await enter();
  expect(window.llStore.getItem(profile)).toBeNull();
  await window.llStore.setItem('proposalcraft_draft_v1', 'draft');
  openPage('/tools/contract-builder.html');
  await enter();
  expect(window.llStore.getItem('proposalcraft_draft_v1')).toBeNull();
});
