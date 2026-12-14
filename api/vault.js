'use strict';

const crypto = require('node:crypto');

const COOKIE_NAME = '__Host-vault_session';
const SESSION_SECONDS = 8 * 60 * 60;
const MAX_BODY_BYTES = 8192;
const TOKEN_CONTEXT = 'postcardfolio-vault-session-v1:';

function securityHeaders() {
  return {
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    Pragma: 'no-cache',
    Expires: '0',
    'Content-Type': 'text/html; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    // Same-origin form POSTs need the Origin header for CSRF validation.
    'Referrer-Policy': 'same-origin',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
  };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function send(res, status, body, extraHeaders = {}) {
  const headers = { ...securityHeaders(), ...extraHeaders };
  if (typeof res.writeHead === 'function') {
    res.writeHead(status, headers);
    res.end(body);
    return;
  }
  res.statusCode = status;
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
  res.end(body);
}

function page({ title, content, status = 200 }) {
  const safeTitle = escapeHtml(title);
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<title>${safeTitle} · Yash’s Vault</title>
<style>
:root{color-scheme:light;--paper:#f8f2e7;--ink:#302b25;--muted:#71685d;--line:#d9cdb9;--accent:#8c4a35;--card:#fffdf8}*{box-sizing:border-box}body{margin:0;min-height:100vh;background:#b7bca3 url('/assets/yosemite-display-brush3.webp') center/cover fixed no-repeat;color:var(--ink);font:17px/1.65 Georgia,"Times New Roman",serif}.shell{width:min(100% - 32px,720px);margin:clamp(16px,5vh,48px) auto;padding:clamp(16px,4vw,38px);background:var(--paper);border:1px solid var(--line);box-shadow:0 12px 36px #24271f48}.top{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--line);padding:0 0 15px}.brand{font-size:14px;letter-spacing:.09em;text-transform:uppercase;color:var(--muted)}a{color:var(--accent);text-underline-offset:3px}.nav{font:14px/1.4 system-ui,sans-serif}.nav a{margin-left:14px}.card{margin:clamp(42px,10vh,92px) auto 0;padding:clamp(24px,6vw,48px);background:var(--card);border:1px solid var(--line);border-radius:3px;box-shadow:0 8px 28px #47351a0d}h1{font-size:clamp(34px,8vw,52px);line-height:1.08;letter-spacing:-.035em;margin:0 0 13px}h2{font-size:24px;line-height:1.2;margin:32px 0 8px}p{margin:10px 0}.eyebrow{color:var(--accent);font:12px/1.4 system-ui,sans-serif;letter-spacing:.13em;text-transform:uppercase;margin-bottom:14px}.intro{color:var(--muted);max-width:48ch}.field{display:block;margin:28px 0 8px;font:14px/1.5 system-ui,sans-serif;font-weight:600}input{display:block;width:100%;min-height:48px;margin-top:8px;padding:10px 12px;border:1px solid #aa9b86;border-radius:3px;background:white;color:var(--ink);font:16px system-ui,sans-serif}input:focus-visible,button:focus-visible,a:focus-visible{outline:3px solid #bc785e;outline-offset:3px}.button{min-height:46px;padding:10px 18px;border:0;border-radius:3px;background:var(--accent);color:white;font:600 15px system-ui,sans-serif;cursor:pointer}.note{margin-top:16px;color:var(--muted);font:14px/1.55 system-ui,sans-serif}.message{padding:11px 13px;border-left:3px solid var(--accent);background:#f8f2e7}.entry{padding:4px 0 20px;border-bottom:1px solid var(--line);white-space:pre-wrap;overflow-wrap:anywhere}.entry:last-child{border-bottom:0}.logout{margin-top:30px}.footer{margin:24px 0 0;text-align:center;color:var(--muted);font:13px system-ui,sans-serif}@media(max-width:440px){.shell{width:min(100% - 24px,720px);padding-top:18px}.nav a{margin-left:9px}.card{margin-top:42px}}
</style>
</head>
<body><main class="shell"><header class="top"><a class="brand" href="/">Yash Kalani</a><nav class="nav" aria-label="Main navigation"><a href="/about">About</a><a href="/writing">Writing</a></nav></header><section class="card">${content}</section><footer class="footer">A quiet corner of the site.</footer></main></body></html>`;
  return { status, html };
}

function renderLocked(message) {
  const notice = message ? `<p class="message" role="status">${escapeHtml(message)}</p>` : '';
  return page({ title: 'Vault', status: 200, content: `<p class="eyebrow">Private space</p><h1>The Vault</h1><p class="intro">This page is private. Enter the shared passphrase to continue.</p>${notice}<form method="post" action="/vault" autocomplete="on"><input type="hidden" name="action" value="login"><label class="field" for="passphrase">Passphrase<input id="passphrase" name="passphrase" type="password" required autocomplete="current-password" autocapitalize="none" spellcheck="false"></label><button class="button" type="submit">Unlock</button></form>` });
}

function renderSetup() {
  return page({ title: 'Vault setup', status: 503, content: '<p class="eyebrow">Private space</p><h1>The Vault</h1><p class="intro">Not set up yet.</p>' });
}

function renderUnavailable() {
  return page({ title: 'Vault unavailable', status: 503, content: '<p class="eyebrow">Private space</p><h1>Temporarily unavailable</h1><p class="intro">The Vault could not load its private settings. Please try again later.</p>' });
}

function renderEntries(entries) {
  const content = entries.length
    ? entries.map((entry, index) => `<article class="entry"><h2>${escapeHtml(entry.title || `Entry ${index + 1}`)}</h2><p>${escapeHtml(entry.text)}</p></article>`).join('')
    : '<p class="intro">There are no entries here yet.</p>';
  return page({ title: 'Vault', content: `<p class="eyebrow">Private space</p><h1>The Vault</h1>${content}<form class="logout" method="post" action="/vault"><input type="hidden" name="action" value="logout"><button class="button" type="submit">Lock the Vault</button></form>` });
}

function getConfiguration(env = process.env) {
  const { VAULT_PASSPHRASE: legacy, VAULT_PASSWORDS_JSON: list, VAULT_TEMP_PASSWORD: temporary, VAULT_SESSION_SECRET: signingKey } = env;
  if (!legacy && list === undefined && temporary === undefined) return { missing: true };
  const strong = value => typeof value === 'string' && value.length >= 32 && Buffer.byteLength(value, 'utf8') <= 4096;
  if ((list !== undefined || temporary !== undefined) && !strong(signingKey)) return { invalid: true };
  if (legacy !== undefined && !strong(legacy)) return { invalid: true };
  if (temporary !== undefined && (typeof temporary !== 'string' || !temporary || Buffer.byteLength(temporary, 'utf8') > 4096)) return { invalid: true };
  let passwords = legacy ? [legacy] : [];
  if (list !== undefined) {
    try {
      const parsed = JSON.parse(list);
      if (!Array.isArray(parsed) || parsed.length > 50 || !parsed.every(strong)) return { invalid: true };
      passwords.push(...parsed);
    } catch { return { invalid: true }; }
  }
  let entries = [];
  if (env.VAULT_ENTRIES_JSON !== undefined) {
    if (typeof env.VAULT_ENTRIES_JSON !== 'string') return { invalid: true };
    try {
      const parsed = JSON.parse(env.VAULT_ENTRIES_JSON);
      if (!Array.isArray(parsed) || parsed.length > 200) return { invalid: true };
      entries = parsed.map(item => {
        if (typeof item === 'string') return { title: '', text: item };
        if (!item || typeof item !== 'object' || Array.isArray(item) || typeof item.text !== 'string' || (item.title !== undefined && typeof item.title !== 'string')) throw new Error('invalid entry');
        return { title: item.title || '', text: item.text };
      });
      if (entries.some(entry => Buffer.byteLength(entry.text, 'utf8') > 50000 || Buffer.byteLength(entry.title, 'utf8') > 500)) return { invalid: true };
    } catch {
      return { invalid: true };
    }
  }
  // The temporary password is for the empty vault only. Changing the allowed list invalidates old sessions.
  if (!entries.length && temporary !== undefined) passwords.push(temporary);
  if (!passwords.length) return { missing: true };
  passwords = [...new Set(passwords)].sort();
  const sessionKey = signingKey
    ? crypto.createHmac('sha256', signingKey).update('vault-password-set:').update(JSON.stringify(passwords)).digest()
    : legacy;
  return { passwords, sessionKey, entries };
}

function hmac(secret, payload) {
  return crypto.createHmac('sha256', secret).update(TOKEN_CONTEXT).update(payload).digest();
}

function createToken(passphrase, expiresAt = Math.floor(Date.now() / 1000) + SESSION_SECONDS) {
  const payload = Buffer.from(JSON.stringify({ exp: expiresAt, nonce: crypto.randomBytes(16).toString('base64url') })).toString('base64url');
  const signature = hmac(passphrase, payload).toString('base64url');
  return `${payload}.${signature}`;
}

function validToken(token, passphrase, now = Math.floor(Date.now() / 1000)) {
  if (typeof token !== 'string' || token.length > 1024) return false;
  const parts = token.split('.');
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[1])) return false;
  const expected = hmac(passphrase, parts[0]);
  let supplied;
  try { supplied = Buffer.from(parts[1], 'base64url'); } catch { return false; }
  if (supplied.length !== expected.length || supplied.toString('base64url') !== parts[1] || !crypto.timingSafeEqual(expected, supplied)) return false;
  try {
    const decoded = Buffer.from(parts[0], 'base64url').toString('utf8');
    const data = JSON.parse(decoded);
    return Number.isSafeInteger(data.exp) && data.exp > now && data.exp <= now + SESSION_SECONDS + 60 && typeof data.nonce === 'string' && /^[A-Za-z0-9_-]{22}$/.test(data.nonce);
  } catch { return false; }
}

function cookieValue(req, name) {
  const cookie = req.headers && req.headers.cookie;
  if (typeof cookie !== 'string') return '';
  for (const part of cookie.split(';')) {
    const separator = part.indexOf('=');
    if (separator >= 0 && part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return '';
}

function safeOrigin(req) {
  const origin = req.headers && req.headers.origin;
  const host = req.headers && req.headers.host;
  if (typeof origin !== 'string' || typeof host !== 'string' || !host || /[\s/@\\]/.test(host)) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.host.toLowerCase() !== host.toLowerCase() || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) return false;
    if (parsed.protocol === 'https:') return true;
    return parsed.protocol === 'http:' && /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  } catch { return false; }
}

function parseFormBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
      const text = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body;
      if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) throw new Error('body too large');
      return new URLSearchParams(text);
    }
    if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(req.body)) {
        if (typeof value !== 'string') throw new Error('invalid form');
        params.set(key, value);
      }
      return params;
    }
    throw new Error('invalid form');
  }
  if (req.method === 'GET' || req.method === 'HEAD') return Promise.resolve(new URLSearchParams());
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('body too large'));
        if (typeof req.destroy === 'function') req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(new URLSearchParams(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', () => reject(new Error('request failed')));
  });
}

function clearCookie() {
  return `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}

async function handler(req, res) {
  if (typeof req.url !== 'string' || req.url.split('?')[0] !== '/vault') {
    send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
    return;
  }
  const method = String(req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') {
    send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD, POST' });
    return;
  }
  const config = getConfiguration();
  if (config.missing) {
    const result = renderSetup();
    send(res, result.status, result.html);
    return;
  }
  if (config.invalid) {
    const result = renderUnavailable();
    send(res, result.status, result.html);
    return;
  }

  if (method === 'GET' || method === 'HEAD') {
    const token = cookieValue(req, COOKIE_NAME);
    if (validToken(token, config.sessionKey)) {
      const result = renderEntries(config.entries);
      send(res, result.status, result.html);
    } else {
      const result = renderLocked();
      send(res, result.status, result.html, token ? { 'Set-Cookie': clearCookie() } : {});
    }
    return;
  }

  if (!safeOrigin(req)) {
    send(res, 403, 'Request rejected');
    return;
  }
  const contentType = req.headers && req.headers['content-type'];
  if (typeof contentType !== 'string' || !/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(contentType)) {
    send(res, 415, 'Unsupported form');
    return;
  }
  let form;
  try { form = await parseFormBody(req); } catch {
    send(res, 400, 'Invalid request');
    return;
  }
  const actions = form.getAll('action');
  if (actions.length !== 1) {
    send(res, 400, 'Invalid request');
    return;
  }
  if (actions[0] === 'logout') {
    const result = renderLocked();
    send(res, result.status, result.html, { 'Set-Cookie': clearCookie() });
    return;
  }
  if (actions[0] !== 'login') {
    send(res, 400, 'Invalid request');
    return;
  }
  const passwords = form.getAll('passphrase');
  if (passwords.length !== 1 || Buffer.byteLength(passwords[0] || '', 'utf8') > 4096) {
    const result = renderLocked('That passphrase did not unlock the Vault. Please try again.');
    send(res, result.status, result.html);
    return;
  }
  const candidate = crypto.createHash('sha256').update(passwords[0]).digest();
  let match = 0;
  for (const password of config.passwords) {
    const expected = crypto.createHash('sha256').update(password).digest();
    match |= Number(crypto.timingSafeEqual(candidate, expected));
  }
  if (!match) {
    const result = renderLocked('That passphrase did not unlock the Vault. Please try again.');
    send(res, result.status, result.html);
    return;
  }
  const token = createToken(config.sessionKey);
  const result = renderEntries(config.entries);
  send(res, result.status, result.html, { 'Set-Cookie': `${COOKIE_NAME}=${token}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Strict` });
}

module.exports = handler;
module.exports._test = { createToken, validToken, getConfiguration };
