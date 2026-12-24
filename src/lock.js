(() => {
  'use strict';
  const db = window.localStorage,
    prefix = 'll.vault.1.',
    marker = prefix + 'check';
  const enc = new TextEncoder(),
    dec = new TextDecoder(),
    bytes = (n) => crypto.getRandomValues(new Uint8Array(n));
  const b64 = (a) => {
    let s = '';
    for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192));
    return btoa(s);
  };
  const unpack = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const gate = document.querySelector('#llGate'),
    form = gate.querySelector('form'),
    pin = form.querySelector('#llPin'),
    repeat = form.querySelector('#llRepeat'),
    note = form.querySelector('[role=status]'),
    submit = form.querySelector('button');
  const initial = db.getItem(marker),
    setup = !initial;
  const importFile = document.querySelector('#setupInvoice');
  let selectedProfile;
  if (importFile) {
    importFile.parentElement.hidden = !setup;
    importFile.onchange = async () => {
      selectedProfile = null;
      const file = importFile.files[0];
      if (!file) return;
      submit.disabled = true;
      try {
        const source = await file.text();
        const defaults = {
          senderBusiness: '',
          senderName: '',
          senderEmail: '',
          senderPhone: '',
          senderAddress: '',
        };
        function fields(group, keys) {
          const section = source.split('const ' + group + ' = Object.freeze({')[1].split('});')[0];
          return Object.fromEntries(
            keys.map((key) => [key, section.match(new RegExp('\\b' + key + ':\\s*"([^"]*)"'))[1]]),
          );
        }
        const saved = {
          sender: fields('sender', Object.keys(defaults)),
          bank: fields('bank', ['name', 'address', 'beneficiary', 'routing', 'account', 'type']),
          paypal: source.match(/href="(https:\/\/www\.paypal\.me\/[\w.-]+)"/)[1],
          qr: source.match(/class="payment-qr" src="(data:image\/jpeg;base64,[A-Za-z0-9+/=]+)"/)[1],
        };
        if (!/^\d{9}$/.test(saved.bank.routing) || !/^\d+$/.test(saved.bank.account)) throw Error();

        selectedProfile = saved;
        note.textContent = 'Invoice ready. Set your PIN to save payment details in this browser.';
      } catch {
        note.textContent = 'Could not read the invoice. Choose the original HTML file.';
        importFile.value = '';
      }
      submit.disabled = false;
    };
  }
  form.querySelector('h1').textContent = setup ? 'Create your CRM PIN' : 'Unlock your workspace';
  repeat.parentElement.hidden = !setup;
  repeat.required = setup;
  form.querySelector('p').textContent = setup
    ? 'Use 8–16 digits. Your PIN encrypts records in this browser. Keep it safe. A forgotten PIN cannot be recovered.'
    : 'Enter your PIN for this browser.';
  submit.textContent = setup ? 'Set PIN and open' : 'Unlock';
  pin.focus();
  let key,
    pending = 0,
    failed = false,
    channel,
    busy = false;
  const cache = new Map(),
    writes = new Map();
  const localName = (k) =>
    /^(oc_|literary_lab_outreach_|proposcraft_|proposalcraft_|llInvoicePaymentV1$)/.test(k);
  async function seal(name, value) {
    const iv = bytes(12);
    const out = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: enc.encode(name) },
      key,
      enc.encode(value),
    );
    return b64(iv) + '.' + b64(new Uint8Array(out));
  }
  async function read(name, s) {
    const [iv, data] = s.split('.');
    return dec.decode(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: unpack(iv), additionalData: enc.encode(name) },
        key,
        unpack(data),
      ),
    );
  }
  async function unlock(inherited) {
    const salt = setup ? bytes(16) : unpack(initial.split(':')[0]);
    if (inherited) key = inherited;
    else {
      const base = await crypto.subtle.importKey('raw', enc.encode(pin.value), 'PBKDF2', false, [
        'deriveKey',
      ]);
      key = await crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
        base,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      );
    }
    if (!setup && (await read(marker, initial.split(':')[1])) !== 'Literary Lab') throw Error();
    const migrate = async () => {
      if (db.getItem(marker) !== initial) throw Error('changed');
      if (setup) db.setItem(marker, b64(salt) + ':' + (await seal(marker, 'Literary Lab')));
      for (const k of Object.keys(db).filter(localName)) {
        const v = db.getItem(k);
        if (v === null) continue;
        if (!db.getItem(prefix + k)) db.setItem(prefix + k, await seal(k, v));
        if ((await read(k, db.getItem(prefix + k))) !== v) throw Error('conflict');
        db.removeItem(k);
      }
    };
    if (navigator.locks) await navigator.locks.request(marker, migrate);
    else await migrate();
    for (const k of Object.keys(db).filter((n) => n.startsWith(prefix) && n !== marker)) {
      const name = k.slice(prefix.length);
      cache.set(name, await read(name, db.getItem(k)));
    }
  }
  const warn = () => {
    failed = true;
    alert(
      'Could not save encrypted changes. Leave this tab open, export a backup and check available browser storage.',
    );
  };
  function write(name, value) {
    if (!localName(name)) {
      if (value === null) db.removeItem(name);
      else db.setItem(name, value);
      return Promise.resolve();
    }
    if (value === null) cache.delete(name);
    else cache.set(name, String(value));
    pending++;
    const next = (writes.get(name) || Promise.resolve())
      .then(async () => {
        if (value === null) db.removeItem(prefix + name);
        else db.setItem(prefix + name, await seal(name, String(value)));
      })
      .finally(() => pending--);
    writes.set(name, next.catch(warn));
    return next;
  }
  const store = {
    getItem: (k) => (localName(k) ? (cache.get(k) ?? null) : db.getItem(k)),
    setItem: write,
    removeItem: (k) => write(k, null),
  };
  window.addEventListener('beforeunload', (e) => {
    if (pending || failed) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  window.addEventListener('pagehide', () => {
    document.documentElement.classList.remove('ll-open');
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
  async function lock() {
    await Promise.all(writes.values());
    if (!failed) location.reload();
  }
  async function boot() {
    const nextDocs = new WeakMap();
    window.llAllow = (win, path) => {
      nextDocs.set(win, new URL(path, location.href).pathname);
    };
    window.llClaim = (win) => {
      if (!key || !nextDocs.has(win) || nextDocs.get(win) !== win.location.pathname) return;
      nextDocs.delete(win);
      return key;
    };
    const tool = location.pathname.split('/').pop();
    const allowed = (k) =>
      tool === 'invoice-generator.html'
        ? ['llInvoicePaymentV1', 'literaryLabInvoiceNextV1', 'invoiceGeneratorCounter'].includes(k)
        : tool === 'proposal-generator.html'
          ? /^(proposcraft_|proposalcraft_)/.test(k)
          : tool === 'contract-builder.html'
            ? false
            : k !== 'llInvoicePaymentV1';
    window.llStore = {
      getItem: (k) => (allowed(k) ? store.getItem(k) : null),
      setItem: (k, v) => allowed(k) && write(k, v),
      removeItem: (k) => allowed(k) && write(k, null),
    };
    window.addEventListener('storage', async (e) => {
      if (e.key === marker || !e.key) {
        location.reload();
        return;
      }
      if (e.key === prefix + 'llInvoicePaymentV1' && tool === 'invoice-generator.html') {
        if (e.newValue)
          cache.set('llInvoicePaymentV1', await read('llInvoicePaymentV1', e.newValue));
        else cache.delete('llInvoicePaymentV1');
        window.dispatchEvent(new Event('ll-profile'));
      }
    });
    pin.value = repeat.value = '';
    if (setup && selectedProfile) {
      await write('llInvoicePaymentV1', JSON.stringify(selectedProfile));
      selectedProfile = null;
    }
    for (const old of document.querySelectorAll('script[type="text/ll-locked"]')) {
      const s = document.createElement('script');
      if (old.dataset.src) {
        s.src = old.dataset.src;
        await new Promise((ok, no) => {
          s.onload = ok;
          s.onerror = no;
          old.replaceWith(s);
        });
      } else {
        s.textContent = old.textContent;
        old.replaceWith(s);
      }
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'llLock';
    button.textContent = 'Lock CRM';
    const parent = document.querySelector('.sidebar');
    if (parent) {
      const brand = parent.querySelector('.brand');
      if (brand) brand.after(button);
      else parent.prepend(button);
    }
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel('ll-lock-v1');
      channel.onmessage = lock;
    }
    button.onclick = () => {
      channel?.postMessage('lock');
      lock();
    };
    gate.remove();
    document.documentElement.classList.add('ll-open');
  }
  if (!setup && window.opener) {
    try {
      const inherited = window.opener.llClaim?.(window);
      if (inherited) {
        window.opener = null;
        unlock(inherited)
          .then(boot)
          .catch(() => location.reload());
        return;
      }
    } catch {
      // A document opened from another site requires its own PIN check.
    }
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (busy || submit.disabled) return;
    if (setup && pin.value !== repeat.value) {
      note.textContent = 'PINs do not match.';
      return;
    }
    busy = true;
    submit.disabled = true;
    note.textContent = 'Opening securely…';
    try {
      await unlock();
      await boot();
    } catch (err) {
      pin.value = repeat.value = '';
      key = null;
      if (!setup && err.name === 'OperationError') {
        note.textContent = 'Incorrect PIN or unreadable data. Try again.';
        pin.focus();
      } else
        note.textContent =
          'Unable to open. Check browser storage and reopen from the original link. No data was reset.';
      busy = false;
      submit.disabled = false;
    }
  };
})();
