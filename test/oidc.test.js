require('../test-support/isolate');
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const { COOKIE_NAME } = require('../src/services/auth');
const { OidcService, FLOW_COOKIE } = require('../src/services/oidc');

const ISSUER = 'https://auth.example.com';
const SETTINGS = {
  OIDC_ISSUER: ISSUER,
  OIDC_CLIENT_ID: 'node-watcher',
  OIDC_CLIENT_SECRET: 's3cret:+/value',
  OIDC_REDIRECT_URL: 'https://watch.example.com/api/auth/oidc/callback',
  OIDC_ALLOWED_USERS: 'alice, bob'
};
const PASSWORD = 'correct horse battery staple';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// A provider behind the service's fetch. `changes` overrides claims, userinfo or whole endpoints.
function mockProvider(changes = {}) {
  const provider = { requests: [], nonce: null, challenge: null };
  provider.fetch = async (url, init) => {
    provider.requests.push({ url, init });
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
    const name = { [`${ISSUER}/.well-known/openid-configuration`]: 'discovery', [`${ISSUER}/token`]: 'token', [`${ISSUER}/userinfo`]: 'userinfo' }[url];
    if (changes[name]) return changes[name]();
    if (name === 'discovery') {
      return json({
        issuer: ISSUER, authorization_endpoint: `${ISSUER}/authorize`, token_endpoint: `${ISSUER}/token`, userinfo_endpoint: `${ISSUER}/userinfo`,
        ...changes.metadata
      });
    }
    if (name === 'token') {
      const form = new URLSearchParams(init.body);
      const [id, secret] = Buffer.from(init.headers.Authorization.replace('Basic ', ''), 'base64').toString().split(':').map(decodeURIComponent);
      assert.deepEqual([id, secret], [SETTINGS.OIDC_CLIENT_ID, SETTINGS.OIDC_CLIENT_SECRET]);
      assert.equal(form.get('code'), 'secret-code');
      assert.equal(form.get('redirect_uri'), SETTINGS.OIDC_REDIRECT_URL);
      assert.equal(crypto.createHash('sha256').update(form.get('code_verifier')).digest('base64url'), provider.challenge);
      const claims = {
        iss: ISSUER, aud: SETTINGS.OIDC_CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 300, nonce: provider.nonce, sub: 'subject-1', ...changes.claims
      };
      return json({ access_token: 'secret-access-token', token_type: 'Bearer', id_token: `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig` });
    }
    if (name === 'userinfo') {
      assert.equal(init.headers.Authorization, 'Bearer secret-access-token');
      return json({ sub: 'subject-1', preferred_username: 'alice', ...changes.user });
    }
    throw new Error(`unexpected request to ${url}`);
  };
  return provider;
}

// The real auth router with a fresh password and SSO service.
async function withApp({ env = SETTINGS, changes, cookieSecure = 'true' }, run) {
  const logs = [];
  const provider = mockProvider(changes);
  const files = ['../src/services/auth', '../src/services/oidc', '../src/routes/auth'].map(require.resolve);
  const names = [...Object.keys(SETTINGS), 'AUTH_PASSWORD', 'AUTH_COOKIE_SECURE'];
  const saved = Object.fromEntries(names.map(name => [name, process.env[name]]));
  const logger = require('../src/utils/logger');
  const original = { warn: logger.warn, info: logger.info };
  logger.warn = logger.info = message => { logs.push(message); };
  for (const name of names) delete process.env[name];
  Object.assign(process.env, env, { AUTH_PASSWORD: PASSWORD, AUTH_COOKIE_SECURE: cookieSecure });
  for (const file of files) delete require.cache[file];
  let server;
  try {
    const router = require('../src/routes/auth');
    const service = require('../src/services/oidc');
    service.fetch = provider.fetch;
    const app = express();
    app.use(express.json());
    app.use('/api/auth', router);
    app.use('/api', require('../src/services/auth').requireAuth());
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}/api/auth`;
    const get = (path, cookie = '') => fetch(`${base}${path}`, { redirect: 'manual', headers: { cookie } });
    const begin = async () => {
      const response = await get('/oidc/login');
      const target = new URL(response.headers.get('location'), 'https://watch.example.com');
      provider.nonce = target.searchParams.get('nonce');
      provider.challenge = target.searchParams.get('code_challenge');
      const [setCookie = ''] = response.headers.getSetCookie();
      return { response, target, setCookie, cookie: setCookie.split(';')[0], state: target.searchParams.get('state') };
    };
    const callback = (state, cookie, query = 'code=secret-code') => get(`/oidc/callback?${query}&state=${state}`, cookie);
    await run({ base, get, begin, callback, provider, logs, service });
    for (const secret of [SETTINGS.OIDC_CLIENT_SECRET, 'secret-code', 'secret-access-token']) {
      assert.ok(!logs.join('\n').includes(secret), 'nothing secret is logged');
    }
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    Object.assign(logger, original);
    for (const name of names) if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name];
    for (const file of files) delete require.cache[file];
  }
}

function assertFailed(response, code) {
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), `/?sso_error=${code}`);
  assert.ok(!response.headers.getSetCookie().some(cookie => cookie.startsWith(COOKIE_NAME)), 'no session');
}

// Runs a login up to the callback against a provider with `changes` and expects the error code.
const rejects = (changes, code) => withApp({ changes }, async ({ begin, callback }) => {
  const { state, cookie } = await begin();
  const response = await callback(state, cookie);
  assertFailed(response, code);
  assert.match(response.headers.getSetCookie()[0], new RegExp(`^${FLOW_COOKIE}=;.*Max-Age=0`));
});

test('SSO login sets the normal session cookie', () => withApp({}, async ({ get, begin, callback, provider }) => {
  const { response, target, setCookie, cookie, state } = await begin();
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(target.origin + target.pathname, `${ISSUER}/authorize`);
  const query = Object.fromEntries(target.searchParams);
  assert.equal(query.response_type, 'code');
  assert.equal(query.client_id, SETTINGS.OIDC_CLIENT_ID);
  assert.equal(query.redirect_uri, SETTINGS.OIDC_REDIRECT_URL);
  assert.equal(query.scope, 'openid profile');
  assert.equal(query.code_challenge_method, 'S256');
  for (const part of ['HttpOnly', 'SameSite=Lax', 'Secure', 'Max-Age=600', 'Path=/api/auth/oidc']) assert.ok(setCookie.includes(part), part);

  const done = await callback(state, cookie, `code=secret-code&iss=${encodeURIComponent(ISSUER)}`);
  assert.equal(done.status, 302);
  assert.equal(done.headers.get('location'), '/');
  const [session, cleared, ...rest] = done.headers.getSetCookie();
  assert.equal(rest.length, 0);
  assert.match(session, new RegExp(`^${COOKIE_NAME}=.*HttpOnly; SameSite=Strict; Max-Age=86400; Secure$`));
  assert.match(cleared, new RegExp(`^${FLOW_COOKIE}=;.*Max-Age=0`));

  const status = await get('/session', session.split(';')[0]);
  assert.equal(status.status, 200);
  assert.deepEqual(await status.json(), { success: true, authenticated: true, authEnabled: true, oidc: true, username: 'admin' });

  // Single use, even when the cookie is replayed; the endpoints stay cached.
  assertFailed(await callback(state, cookie), 'state');
  await begin();
  assert.equal(provider.requests.filter(item => item.url.includes('.well-known')).length, 1);
}));

test('the flow cookie is only Secure when the session cookie is', () => withApp({ cookieSecure: 'false' }, async ({ begin }) => {
  assert.ok(!(await begin()).setCookie.includes('Secure'));
}));

test('SSO rejects a wrong, missing or foreign state before contacting the provider', () => withApp({}, async ({ get, begin, callback, provider, service }) => {
  const first = await begin();
  const second = await begin();
  const before = provider.requests.length;
  assertFailed(await callback('wrong', first.cookie), 'state');
  assertFailed(await callback(first.state, second.cookie), 'state');
  assertFailed(await callback(first.state, ''), 'state');
  assertFailed(await callback(first.state, `${first.cookie}x`), 'state');
  assertFailed(await get('/oidc/callback', first.cookie), 'state');
  const expired = service.sealFlow({ state: 'old', nonce: 'n', verifier: 'v', exp: Date.now() - 1 });
  assertFailed(await callback('old', `${FLOW_COOKIE}=${expired}`), 'state');
  assert.equal(provider.requests.length, before);
}));

test('SSO rejects ID tokens with a wrong nonce', () => rejects({ claims: { nonce: 'other' } }, 'invalid'));
test('SSO rejects ID tokens for another client', async () => {
  await rejects({ claims: { aud: 'other' } }, 'invalid');
  await rejects({ claims: { aud: ['node-watcher', 'other'], azp: 'other' } }, 'invalid');
});
test('SSO rejects ID tokens of another issuer and expired ones', async () => {
  await rejects({ claims: { iss: 'https://evil.example.com' } }, 'invalid');
  await rejects({ claims: { exp: Math.floor(Date.now() / 1000) - 1 } }, 'invalid');
  await rejects({ claims: { exp: undefined } }, 'invalid');
});
test('SSO rejects userinfo of another subject', () => rejects({ user: { sub: 'subject-2' } }, 'invalid'));
test('SSO rejects users who are not on the list', () => rejects({ user: { preferred_username: 'mallory' } }, 'user'));

test('provider errors become fixed codes without their text', () => withApp({}, async ({ begin, callback, logs }) => {
  let flow = await begin();
  assertFailed(await callback(flow.state, flow.cookie, 'error=access_denied&error_description=%3Cscript%3E'), 'denied');
  flow = await begin();
  assertFailed(await callback(flow.state, flow.cookie, 'error=%3Cscript%3E'), 'provider');
  flow = await begin();
  assertFailed(await callback(flow.state, flow.cookie, 'code=secret-code&iss=https%3A%2F%2Fevil.example.com'), 'invalid');
  assert.ok(!logs.join('\n').includes('<script>'));
}));

test('a provider outage only affects SSO and is not cached', async () => {
  let down = true;
  const changes = {
    get discovery() { return down ? () => { throw new TypeError('fetch failed'); } : undefined; },
    token: () => json({ error: 'server_error' }, 503)
  };
  await withApp({ changes }, async ({ base, get, begin, callback }) => {
    assertFailed(await get('/oidc/login'), 'provider');
    const login = await fetch(`${base}/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: PASSWORD })
    });
    assert.equal(login.status, 200);
    down = false;
    const { state, cookie } = await begin();
    assertFailed(await callback(state, cookie), 'provider');
  });
});

test('discovery must match the issuer and use https', async () => {
  for (const metadata of [{ issuer: 'https://evil.example.com' }, { token_endpoint: 'http://auth.example.com/token' }, { userinfo_endpoint: undefined }]) {
    await withApp({ changes: { metadata } }, async ({ get }) => assertFailed(await get('/oidc/login'), 'provider'));
  }
});

test('requests that hang are aborted', async () => {
  const service = new OidcService({
    env: SETTINGS, timeoutMs: 20,
    fetch: (url, { signal }) => new Promise((resolve, reject) => {
      const keepAlive = setTimeout(resolve, 5000);
      signal.addEventListener('abort', () => { clearTimeout(keepAlive); reject(signal.reason); });
    })
  });
  await assert.rejects(service.start(), { code: 'provider', message: 'discovery request failed (TimeoutError)' });
});

test('without OIDC settings SSO is off and the routes stay protected', () => withApp({ env: {} }, async ({ get, logs }) => {
  const session = await get('/session');
  assert.equal(session.status, 401);
  assert.equal((await session.json()).oidc, false);
  for (const path of ['/oidc/login', '/oidc/callback?code=x&state=y']) {
    const response = await get(path);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { success: false, error: 'Authentication required' });
  }
  assert.deepEqual(logs, []);
}));

test('incomplete or invalid settings disable SSO with one warning that names variables only', () => {
  const load = env => {
    const warnings = [];
    const service = new OidcService({ env, logger: { warn: message => warnings.push(message) } });
    return { enabled: service.enabled, warnings };
  };
  assert.deepEqual(load(SETTINGS), { enabled: true, warnings: [] });
  assert.deepEqual(load({ ...SETTINGS, OIDC_CLIENT_SECRET: '', OIDC_ALLOWED_USERS: ' , ' }), {
    enabled: false, warnings: ['SSO is disabled: missing OIDC_CLIENT_SECRET, OIDC_ALLOWED_USERS']
  });
  for (const [name, value] of [['OIDC_ISSUER', 'http://auth.example.com'], ['OIDC_REDIRECT_URL', 'https://watch.example.com/']]) {
    const { enabled, warnings } = load({ ...SETTINGS, [name]: value });
    assert.equal(enabled, false);
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0].includes(name) && !warnings[0].includes(value));
  }
});
