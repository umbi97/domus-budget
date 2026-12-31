// The address of the server, as a person writes it and as a field shows it.

import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';

const { normalizeBaseUrl, shownBaseUrl } = await import('../../app/src/core/pairing.js');

// Where this app was opened from.
const openedAt = (url, check) => {
  globalThis.location = new URL(url);
  try {
    check();
  } finally {
    delete globalThis.location;
  }
};

test('an address on the home network is taken without its scheme', () => {
  openedAt('http://192.168.1.50:8321/', () => {
    assert.equal(normalizeBaseUrl('192.168.1.50:8321'), 'http://192.168.1.50:8321');
    assert.equal(normalizeBaseUrl(' http://192.168.1.50:8321/ '), 'http://192.168.1.50:8321');
  });
});

test('in an app opened over https, an address without scheme is an https one', () => {
  // The browser lets no such page speak to an http server, so http:// could
  // only ever answer "No server reachable".
  openedAt('https://pc-casa.tailnet.ts.net/', () => {
    assert.equal(normalizeBaseUrl('pc-casa.tailnet.ts.net'), 'https://pc-casa.tailnet.ts.net');
    assert.equal(normalizeBaseUrl('pc-casa.tailnet.ts.net:8443/'), 'https://pc-casa.tailnet.ts.net:8443');
    assert.equal(normalizeBaseUrl('http://192.168.1.50:8321'), 'http://192.168.1.50:8321');
  });
});

test('nothing, and what is not an address, stay nothing', () => {
  for (const input of ['', '   ', null, undefined, 'http://', 'a b']) {
    assert.equal(normalizeBaseUrl(input), '');
  }
});

test('an address filled in by the app leads back to the same server', () => {
  const servers = ['http://192.168.1.50:8321', 'https://pc-casa.tailnet.ts.net',
    'https://pc-casa.tailnet.ts.net:8443'];
  for (const page of ['http://192.168.1.50:8321/', 'https://pc-casa.tailnet.ts.net/']) {
    openedAt(page, () => {
      for (const server of servers) {
        assert.equal(normalizeBaseUrl(shownBaseUrl(server)), server, `${server} on ${page}`);
      }
    });
  }
  // Short where the short form is enough.
  openedAt('http://192.168.1.50:8321/', () => {
    assert.equal(shownBaseUrl('http://192.168.1.50:8321'), '192.168.1.50:8321');
  });
});
