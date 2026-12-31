// Optional OpenID Connect single sign-on next to the password login (Authorization Code flow + PKCE).
// Off unless all OIDC_* variables are set. The provider is only contacted when someone clicks the SSO
// button, so an outage affects neither startup nor the password login.
const crypto = require('crypto');
const logger = require('../utils/logger');
const { parseCookies } = require('./auth');

const VARIABLES = ['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'OIDC_REDIRECT_URL', 'OIDC_ALLOWED_USERS'];
const FLOW_COOKIE = 'node_watcher_oidc';
const COOKIE_PATH = '/api/auth/oidc';
const CALLBACK_PATH = `${COOKIE_PATH}/callback`;
const FLOW_TTL_SECONDS = 600;
const DISCOVERY_TTL_MS = 60 * 60 * 1000;
const MAX_CONSUMED = 10000;

const randomValue = () => crypto.randomBytes(32).toString('base64url');
const isText = value => typeof value === 'string' && value.length > 0;

function parseUrl(value) {
  try { return new URL(value); } catch { return null; }
}
const isHttpsUrl = value => isText(value) && parseUrl(value)?.protocol === 'https:';

// `code` is the fixed value shown to the browser (?sso_error=); `message` is for the log only and must
// never contain provider text, codes, tokens or the secret.
class OidcError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

class OidcService {
  constructor(options = {}) {
    const env = options.env ?? process.env;
    this.logger = options.logger ?? logger;
    // Node's fetch connects directly: it uses neither the nodes under test nor (unlike axios) HTTPS_PROXY.
    this.fetch = options.fetch ?? ((url, init) => fetch(url, init));
    this.timeoutMs = options.timeoutMs ?? 8000;
    const value = name => String(env[name] ?? '').trim();
    this.issuer = value('OIDC_ISSUER');
    this.clientId = value('OIDC_CLIENT_ID');
    this.clientSecret = value('OIDC_CLIENT_SECRET');
    this.redirectUrl = value('OIDC_REDIRECT_URL');
    this.allowedUsers = new Set(value('OIDC_ALLOWED_USERS').split(',').map(name => name.trim()).filter(Boolean));
    this.enabled = this.validate(value);
    this.flowKey = crypto.randomBytes(32);
    this.consumed = new Map(); // state -> expiry (ms) of login attempts that already came back
    this.discovery = null;
    this.discoveryRequest = null;
  }

  validate(value) {
    const missing = VARIABLES.filter(name => (name === 'OIDC_ALLOWED_USERS' ? !this.allowedUsers.size : !value(name)));
    if (missing.length === VARIABLES.length) return false;
    if (missing.length) {
      this.logger.warn(`SSO is disabled: missing ${missing.join(', ')}`);
      return false;
    }
    if (!isHttpsUrl(this.issuer)) {
      this.logger.warn('SSO is disabled: OIDC_ISSUER must be an https:// URL');
      return false;
    }
    const redirect = parseUrl(this.redirectUrl);
    if (!redirect || !['http:', 'https:'].includes(redirect.protocol) || redirect.pathname !== CALLBACK_PATH) {
      this.logger.warn(`SSO is disabled: OIDC_REDIRECT_URL must be the dashboard address followed by ${CALLBACK_PATH}`);
      return false;
    }
    return true;
  }

  async requestJson(url, init, label) {
    let response;
    try {
      response = await this.fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (error) {
      const detail = error?.cause?.code || error?.name || 'error';
      throw new OidcError('provider', `${label} request failed (${detail})`);
    }
    if (!response.ok) {
      response.body?.cancel().catch(() => {});
      throw new OidcError('provider', `${label} answered HTTP ${response.status}`);
    }
    let data;
    // Parse errors quote the body, so their message is dropped.
    try { data = await response.json(); } catch { data = null; }
    if (!data || typeof data !== 'object') throw new OidcError('provider', `${label} did not answer with JSON`);
    return data;
  }

  // Endpoints of the provider. Only successful answers are cached; parallel logins share one request.
  async discover() {
    if (this.discovery && Date.now() < this.discovery.expiresAt) return this.discovery;
    this.discoveryRequest ??= this.loadDiscovery().finally(() => { this.discoveryRequest = null; });
    return this.discoveryRequest;
  }

  async loadDiscovery() {
    const url = `${this.issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`;
    const data = await this.requestJson(url, {}, 'discovery');
    if (data.issuer !== this.issuer) throw new OidcError('provider', 'discovery: issuer differs from OIDC_ISSUER');
    for (const name of ['authorization_endpoint', 'token_endpoint', 'userinfo_endpoint']) {
      if (!isHttpsUrl(data[name])) throw new OidcError('provider', `discovery: ${name} is not an https:// URL`);
    }
    this.discovery = {
      authorization: data.authorization_endpoint,
      token: data.token_endpoint,
      userinfo: data.userinfo_endpoint,
      expiresAt: Date.now() + DISCOVERY_TTL_MS
    };
    return this.discovery;
  }

  // Returns the provider address to send the browser to and the value of the cookie that binds this
  // attempt to the browser.
  async start() {
    const { authorization } = await this.discover();
    const flow = { state: randomValue(), nonce: randomValue(), verifier: randomValue(), exp: Date.now() + FLOW_TTL_SECONDS * 1000 };
    const url = new URL(authorization);
    for (const [name, value] of Object.entries({
      response_type: 'code',
      client_id: this.clientId,
      redirect_uri: this.redirectUrl,
      scope: 'openid profile',
      state: flow.state,
      nonce: flow.nonce,
      code_challenge: crypto.createHash('sha256').update(flow.verifier).digest('base64url'),
      code_challenge_method: 'S256'
    })) url.searchParams.set(name, value);
    return { url: url.toString(), cookie: this.sealFlow(flow) };
  }

  sign(payload) {
    return crypto.createHmac('sha256', this.flowKey).update(payload).digest();
  }

  sealFlow(flow) {
    const payload = Buffer.from(JSON.stringify(flow)).toString('base64url');
    return `${payload}.${this.sign(payload).toString('base64url')}`;
  }

  openFlow(cookie) {
    const [payload, signature = ''] = String(cookie ?? '').split('.', 2);
    const expected = this.sign(payload);
    const actual = Buffer.from(signature, 'base64url');
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
    const flow = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return flow.exp > Date.now() ? flow : null;
  }

  // Marks the attempt as used; false when it already was.
  consume(flow) {
    const now = Date.now();
    for (const [state, exp] of this.consumed) {
      // Insertion order is roughly expiry order, so stop at the first entry that is still needed.
      if (exp > now && this.consumed.size < MAX_CONSUMED) break;
      this.consumed.delete(state);
    }
    if (this.consumed.has(flow.state)) return false;
    this.consumed.set(flow.state, flow.exp);
    return true;
  }

  // Finishes a login from the callback query and the flow cookie; returns the user name or throws OidcError.
  async finish(query, cookie) {
    const flow = this.openFlow(cookie);
    if (!flow || query.state !== flow.state || !this.consume(flow)) {
      throw new OidcError('state', 'login attempt is unknown, expired or already used');
    }
    // RFC 9207: the provider may name itself in the answer.
    if (query.iss !== undefined && query.iss !== this.issuer) throw new OidcError('invalid', 'callback: wrong issuer');
    if (query.error !== undefined) {
      throw query.error === 'access_denied'
        ? new OidcError('denied', 'the provider denied access')
        : new OidcError('provider', 'the provider answered with an error');
    }
    if (!isText(query.code)) throw new OidcError('invalid', 'callback: no code');

    const endpoints = await this.discover();
    // client_secret_basic: both parts are form-encoded first (RFC 6749 section 2.3.1).
    const credentials = Buffer.from(`${encodeURIComponent(this.clientId)}:${encodeURIComponent(this.clientSecret)}`).toString('base64');
    const tokens = await this.requestJson(endpoints.token, {
      method: 'POST',
      headers: { Authorization: `Basic ${credentials}`, Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code', code: query.code, redirect_uri: this.redirectUrl, code_verifier: flow.verifier
      })
    }, 'token endpoint');
    if (!isText(tokens.access_token)) throw new OidcError('invalid', 'token endpoint: no access token');
    const subject = this.verifyIdToken(tokens.id_token, flow.nonce);

    const user = await this.requestJson(endpoints.userinfo, {
      headers: { Authorization: `Bearer ${tokens.access_token}`, Accept: 'application/json' }
    }, 'userinfo endpoint');
    if (user.sub !== subject) throw new OidcError('invalid', 'userinfo: sub differs from the ID token');
    if (!isText(user.preferred_username)) throw new OidcError('invalid', 'userinfo: no preferred_username');
    if (!this.allowedUsers.has(user.preferred_username)) throw new OidcError('user', 'user is not in OIDC_ALLOWED_USERS');
    return user.preferred_username;
  }

  // Checks the claims and returns the subject. The signature is not verified: the token comes straight
  // from the token endpoint over verified TLS, which OpenID Connect Core 3.1.3.7 (item 6) accepts instead.
  verifyIdToken(token, nonce) {
    let claims;
    try { claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')); } catch { claims = null; }
    const fail = reason => { throw new OidcError('invalid', `ID token: ${reason}`); };
    if (!claims || typeof claims !== 'object') fail('unreadable');
    if (claims.iss !== this.issuer) fail('wrong iss');
    if (![].concat(claims.aud).includes(this.clientId)) fail('wrong aud');
    if (claims.azp !== undefined && claims.azp !== this.clientId) fail('wrong azp');
    if (typeof claims.exp !== 'number' || claims.exp * 1000 <= Date.now()) fail('expired');
    if (claims.nonce !== nonce) fail('wrong nonce');
    if (!isText(claims.sub)) fail('no sub');
    return claims.sub;
  }

  getFlowCookie(req) {
    return parseCookies(req.headers.cookie)[FLOW_COOKIE];
  }

  // SameSite=Lax, not Strict: the callback is a navigation that comes from the provider's site.
  // Appended, so it does not replace a session cookie set on the same response (call it after that one).
  setFlowCookie(res, value, secure) {
    const parts = [`${FLOW_COOKIE}=${value}`, `Path=${COOKIE_PATH}`, 'HttpOnly', 'SameSite=Lax', `Max-Age=${value ? FLOW_TTL_SECONDS : 0}`];
    if (secure) parts.push('Secure');
    res.append('Set-Cookie', parts.join('; '));
  }
}

module.exports = new OidcService();
module.exports.OidcService = OidcService;
module.exports.OidcError = OidcError;
module.exports.FLOW_COOKIE = FLOW_COOKIE;
