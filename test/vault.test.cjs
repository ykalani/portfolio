'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const handler = require('../api/vault.js');
const { createToken } = handler._test;

const SECRET = 'synthetic-test-passphrase-that-is-never-a-production-secret';
const PRIVATE_MARKER = 'synthetic private writing marker';

async function withServer(run, env = {}) {
  const keys = ['VAULT_PASSPHRASE', 'VAULT_PASSWORDS_JSON', 'VAULT_TEMP_PASSWORD', 'VAULT_SESSION_SECRET', 'VAULT_ENTRIES_JSON'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, env);
  const server = http.createServer((req, res) => handler(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await run(base); }
  finally {
    await new Promise(resolve => server.close(resolve));
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
}

async function post(base, fields, headers = {}) {
  const body = new URLSearchParams(fields).toString();
  return fetch(`${base}/vault`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base, ...headers }, body, redirect: 'manual' });
}

const configured = { VAULT_PASSPHRASE: SECRET, VAULT_ENTRIES_JSON: JSON.stringify([{ title: '<note>', text: PRIVATE_MARKER + ' <script>bad</script>' }]) };

test('missing passphrase fails closed with setup state and no private bytes', async () => {
  await withServer(async base => {
    const response = await fetch(`${base}/vault`);
    const body = await response.text();
    assert.equal(response.status, 503);
    assert.match(body, /Not set up yet/);
    assert.doesNotMatch(body, new RegExp(PRIVATE_MARKER));
    assert.equal(response.headers.get('cache-control').includes('no-store'), true);
    assert.match(response.headers.get('x-robots-tag'), /noindex/);
  }, { VAULT_ENTRIES_JSON: JSON.stringify([PRIVATE_MARKER]) });
});

test('wrong passphrase gets no private content', async () => {
  await withServer(async base => {
    const response = await post(base, { action: 'login', passphrase: 'wrong' });
    const body = await response.text();
    assert.equal(response.status, 200);
    assert.match(body, /did not unlock/);
    assert.doesNotMatch(body, new RegExp(PRIVATE_MARKER));
    assert.equal(response.headers.get('set-cookie'), null);
  }, configured);
});

test('valid session receives escaped private text and secure session cookie', async () => {
  await withServer(async base => {
    const response = await post(base, { action: 'login', passphrase: SECRET });
    const body = await response.text();
    assert.equal(response.status, 200);
    assert.match(body, /synthetic private writing marker/);
    assert.match(body, /&lt;note&gt;/);
    assert.doesNotMatch(body, /<script>bad<\/script>/);
    const cookie = response.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /Secure/);
    assert.match(cookie, /SameSite=Strict/);
    const session = cookie.match(/__Host-vault_session=([^;]+)/)[1];
    const authorized = await fetch(`${base}/vault`, { headers: { cookie: `__Host-vault_session=${session}` } });
    assert.match(await authorized.text(), /synthetic private writing marker/);
  }, configured);
});

test('expired and modified tokens do not authorize and receive no private bytes', async () => {
  await withServer(async base => {
    const expired = createToken(SECRET, Math.floor(Date.now() / 1000) - 1);
    const modified = createToken(SECRET).replace(/.$/, character => character === 'a' ? 'b' : 'a');
    for (const token of [expired, modified]) {
      const response = await fetch(`${base}/vault`, { headers: { cookie: `__Host-vault_session=${token}` } });
      const body = await response.text();
      assert.equal(response.status, 200);
      assert.match(body, /Enter the shared passphrase/);
      assert.doesNotMatch(body, new RegExp(PRIVATE_MARKER));
    }
  }, configured);
});

test('logged-out and direct function requests never disclose private entries', async () => {
  await withServer(async base => {
    for (const path of ['/vault', '/api/vault', '/vault.html', '/vault/', '/postcardfolio/vault']) {
      const response = await fetch(`${base}${path}`);
      const body = await response.text();
      assert.equal(response.status, path === '/vault' ? 200 : 404);
      if (path === '/vault') {
        assert.match(body, /The Vault/);
        assert.equal(response.headers.get('referrer-policy'), 'same-origin');
      }
      else assert.equal(body, 'Not found');
      assert.doesNotMatch(body, new RegExp(PRIVATE_MARKER));
    }
  }, configured);
});

test('malformed private store fails closed', async () => {
  await withServer(async base => {
    const response = await fetch(`${base}/vault`);
    assert.equal(response.status, 503);
    assert.match(await response.text(), /Temporarily unavailable/);
  }, { VAULT_PASSPHRASE: SECRET, VAULT_ENTRIES_JSON: '{bad json' });
});

test('logout clears the secure session cookie', async () => {
  await withServer(async base => {
    const response = await post(base, { action: 'logout' });
    assert.match(response.headers.get('set-cookie'), /Max-Age=0/);
    assert.match(response.headers.get('set-cookie'), /Secure/);
    assert.doesNotMatch(await response.text(), new RegExp(PRIVATE_MARKER));
  }, configured);
});


test('weak configured passphrases do not enable access', async () => {
  await withServer(async base => {
    assert.equal((await fetch(base + '/vault')).status, 503);
  }, { VAULT_PASSPHRASE: 'short' });
});

test('cross-origin login does not issue a session', async () => {
  await withServer(async base => {
    const response = await post(base, { action: 'login', passphrase: SECRET }, { origin: 'https://example.com' });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.doesNotMatch(await response.text(), new RegExp(PRIVATE_MARKER));
  }, configured);
});

const signingKey = 'synthetic-signing-secret-separate-from-all-passwords';
const anotherPassword = 'another-synthetic-long-test-password';
test('two strong passwords unlock the same vault and removal revokes existing sessions', async () => {
  await withServer(async base => {
    const cookies = [];
    for (const password of [SECRET, anotherPassword]) {
      const response = await post(base, { action: 'login', passphrase: password });
      assert.match(await response.text(), /synthetic private writing marker/);
      cookies.push(response.headers.get('set-cookie').split(';')[0]);
    }
    process.env.VAULT_PASSWORDS_JSON = JSON.stringify([SECRET]);
    const oldSession = await fetch(base + '/vault', { headers: { cookie: cookies[1] } });
    assert.doesNotMatch(await oldSession.text(), /synthetic private writing marker/);
    assert.equal((await post(base, { action: 'login', passphrase: anotherPassword })).headers.get('set-cookie'), null);
  }, { VAULT_SESSION_SECRET: signingKey, VAULT_PASSWORDS_JSON: JSON.stringify([SECRET, anotherPassword]), VAULT_ENTRIES_JSON: configured.VAULT_ENTRIES_JSON });
});

test('temporary password unlocks an empty vault but cannot see future entries', async () => {
  await withServer(async base => {
    const fields = { action: 'login', passphrase: 'demo-only' };
    const response = await post(base, fields);
    assert.match(await response.text(), /There are no entries here yet/);
    const cookie = response.headers.get('set-cookie').split(';')[0];
    process.env.VAULT_ENTRIES_JSON = configured.VAULT_ENTRIES_JSON;
    assert.equal((await post(base, fields)).headers.get('set-cookie'), null);
    const oldSession = await fetch(base + '/vault', { headers: { cookie } });
    assert.doesNotMatch(await oldSession.text(), /synthetic private writing marker/);
    const strongLogin = await post(base, { action: 'login', passphrase: SECRET });
    assert.match(await strongLogin.text(), /synthetic private writing marker/);
  }, { VAULT_SESSION_SECRET: signingKey, VAULT_TEMP_PASSWORD: 'demo-only', VAULT_PASSWORDS_JSON: JSON.stringify([SECRET]) });
});

test('invalid password list or missing signing key fails closed', () => {
  const { getConfiguration } = handler._test;
  for (const list of ['oops', '{}', '["weak"]']) {
    assert.deepEqual(getConfiguration({ VAULT_PASSWORDS_JSON: list, VAULT_SESSION_SECRET: signingKey }), { invalid: true });
  }
  assert.deepEqual(getConfiguration({ VAULT_TEMP_PASSWORD: 'demo-only' }), { invalid: true });
});
