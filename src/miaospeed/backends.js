// miaospeed backends ("probes"): where tests run.
//  - local:   the master's own miaospeed child process (LocalMiaospeed)
//  - forward: a miaospeed server we dial (ws:// or wss://, token, optional build token, pinned cert or
//             own CA, optional client certificate for miaospeed's -clientca mTLS)
//  - reverse: a miaospeed started with `-connect <master>/miaospeed/reverse/<id>` that dials us (msr-v1)
// Records live in config.miaospeed.backends (the local one's switches in config.miaospeed.local);
// tokens and keys are never returned by list(). Every backend has two switches: `enabled` (usable at
// all) and `monitor` (takes part in scheduled health checks; deep tests may still use it).
const crypto = require('crypto');
const { EventEmitter } = require('events');
const WebSocket = require('ws');
const config = require('../utils/config');
const logger = require('../utils/logger');
const { LocalMiaospeed } = require('./local');
const { runOnSocket, connect, normalizeFingerprint, tlsOptions, validateTls } = require('./session');
const { checkReverseHello, buildReverseAck, buildReverseError } = require('./protocol');
const { version: APP_VERSION } = require('../../package.json');

const LOCAL_ID = 'local';
const REVERSE_PREFIX = '/miaospeed/reverse/';
const HELLO_TIMEOUT_MS = 10000;
const SESSION_IDLE_MS = 120000;
const ACQUIRE_TIMEOUT_MS = 60000;
const NONCE_TTL_MS = 15 * 60 * 1000;
// Links each reverse backend keeps open: health checks, deep tests and unlock checks can overlap.
const REVERSE_POOL = 3;
const FORWARD_CHECK_MS = 120000;

// Where a backend sits, for telling a blocked node from a dead one: 'cn' (behind the GFW), 'overseas', or
// unset (takes no part in that verdict).
const REGIONS = ['cn', 'overseas'];
const cleanRegion = value => (REGIONS.includes(value) ? value : null);

const cleanName = value => String(value || '').trim().slice(0, 40);

// Connection errors reach the settings page as they are, so the common ones are put in plain words.
// Anything unknown is passed through.
const PLAIN_ERRORS = [
  [/pinned fingerprint/, '对方的证书和保存的指纹对不上，可能换过证书'],
  [/presented no certificate/, '对方没有出示证书'],
  [/ECONNREFUSED/, '对方拒绝连接，服务没开或端口不对'],
  [/ENOTFOUND|EAI_AGAIN/, '域名解析不了，检查地址有没有写错'],
  [/ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|timed out/i, '对方没有反应，检查机器有没有开、防火墙有没有放行'],
  [/ERR_TLS_CERT_ALTNAME_INVALID|does not match certificate/i, '证书上的域名和地址不一致'],
  [/certificate has expired/i, '对方的证书过期了'],
  [/self.signed|unable to (verify|get)/i, '对方的证书不受信任，请在「高级」里选择证书的检查方式'],
  [/Unexpected server response: (\d+)/, '对方不接受这个地址（$1），检查端口和路径'],
  [/binary not found/, '没有找到检测程序 miaospeed'],
  [/did not listen on/, '检测程序没有启动成功'],
  [/^exited with code (.*)$/, '检测程序意外退出（代码 $1），正在自动重启'],
  [/^Invalid backend URL$/, '地址格式不正确'],
  [/^只有 wss:\/\/ 后端有证书$/, '只有 wss:// 开头的地址才有证书'],
  [/^需要后端的域名或 IP$/, '请先填写地址（域名或 IP）'],
  [/^cannot reach the miaospeed backend: (.*)$/, '连不上：$1']
];
function plainError(message) {
  const text = String(message || '');
  for (const [pattern, plain] of PLAIN_ERRORS) {
    const match = pattern.exec(text);
    if (match) return plain.replace('$1', () => match[1]);
  }
  return text || null;
}

class BackendManager extends EventEmitter {
  constructor({ store = config, local = new LocalMiaospeed(), localName = process.env.LOCAL_PROBE_NAME || '本机' } = {}) {
    super();
    this.store = store;
    this.local = local;
    this.localName = localName;
    this.reverse = new Map(); // backend id -> Set<session>
    this.waiters = new Map(); // backend id -> [resolve]
    this.nonces = new Map(); // `${id}:${nonce}` -> expiry
    this.forwardState = new Map(); // backend id -> { online, version, checkedAt, error }
    this.lastSeen = new Map();
    this.wss = new WebSocket.WebSocketServer({ noServer: true, maxPayload: 64 * 1024 * 1024, perMessageDeflate: false });
    this.timer = null;
  }

  // --- records ---------------------------------------------------------------------------------

  records() {
    const cfg = this.store.getConfig();
    if (!cfg.miaospeed || typeof cfg.miaospeed !== 'object') cfg.miaospeed = {};
    if (!Array.isArray(cfg.miaospeed.backends)) cfg.miaospeed.backends = [];
    return cfg.miaospeed.backends;
  }

  find(id) {
    return this.records().find(item => item.id === id) || null;
  }

  localSettings() {
    const cfg = this.store.getConfig();
    if (!cfg.miaospeed || typeof cfg.miaospeed !== 'object') cfg.miaospeed = {};
    if (!cfg.miaospeed.local || typeof cfg.miaospeed.local !== 'object') cfg.miaospeed.local = {};
    return cfg.miaospeed.local;
  }

  localEnabled() {
    return this.localSettings().enabled !== false;
  }

  // False only while the local engine should run (MIAOSPEED_LOCAL and the dashboard switch) but does not.
  engineReady() {
    return !this.local.enabled || !this.localEnabled() || Boolean(this.local.ready);
  }

  commit(apply, undo) {
    apply();
    if (this.store.saveConfig()) return;
    undo();
    throw new Error('设置没有保存成功，请重试');
  }

  create({ name, type, url, token, buildToken, fingerprint, ca, clientCert, clientKey, servername, monitor, region } = {}) {
    const clean = cleanName(name);
    if (!clean) throw new Error('请填写检测点的名字');
    if (!['forward', 'reverse'].includes(type)) throw new Error('检测点类型不正确');
    const record = { id: `m-${crypto.randomBytes(4).toString('hex')}`, name: clean, type, enabled: true, monitor: monitor !== false, createdAt: new Date().toISOString(),
      ...(cleanRegion(region) ? { region } : {}) };
    if (type === 'forward') {
      Object.assign(record, this.validateForward({ url, token, buildToken, fingerprint, ca, clientCert, clientKey, servername }));
    } else {
      record.token = crypto.randomBytes(24).toString('base64url');
      if (buildToken) record.buildToken = String(buildToken).trim();
    }
    const records = this.records();
    this.commit(() => records.push(record), () => records.splice(records.indexOf(record), 1));
    if (type === 'forward') this.checkForward(record).catch(() => {});
    return record;
  }

  validateForward({ url, token, buildToken, fingerprint, ca, clientCert, clientKey, servername }) {
    let parsed;
    try { parsed = new URL(String(url || '').trim()); } catch (_) { throw new Error('地址格式不正确'); }
    if (!['ws:', 'wss:'].includes(parsed.protocol)) throw new Error('地址要以 ws:// 或 wss:// 开头');
    if (!String(token || '')) throw new Error('请填写密码（token）');
    const pinned = fingerprint ? normalizeFingerprint(fingerprint) : null;
    if (fingerprint && !pinned) throw new Error('证书指纹格式不正确（应为 64 位十六进制字符）');
    const tls = validateTls({ ca, clientCert, clientKey, servername });
    if ((pinned || Object.keys(tls).length) && parsed.protocol !== 'wss:') throw new Error('证书设置只能用于 wss:// 开头的地址');
    if (pinned && tls.ca) throw new Error('固定指纹和自定义 CA 只能选一种');
    return {
      url: parsed.toString(), token: String(token),
      ...(buildToken ? { buildToken: String(buildToken).trim() } : {}),
      ...(pinned ? { fingerprint: pinned } : {}),
      ...tls
    };
  }

  // Forward TLS fields: undefined keeps the stored value, '' clears it.
  update(id, patch = {}) {
    if (id === LOCAL_ID) return this.updateLocal(patch);
    const record = this.find(id);
    if (!record) return null;
    const previous = { ...record };
    const tlsKeys = ['fingerprint', 'buildToken', 'ca', 'clientCert', 'clientKey', 'servername'];
    this.commit(() => {
      if (typeof patch.name === 'string' && cleanName(patch.name)) record.name = cleanName(patch.name);
      if (typeof patch.enabled === 'boolean') record.enabled = patch.enabled;
      if (typeof patch.monitor === 'boolean') record.monitor = patch.monitor;
      if (patch.region !== undefined) record.region = cleanRegion(patch.region);
      if (record.type === 'forward' && (patch.url || patch.token || tlsKeys.some(key => patch[key] !== undefined))) {
        const next = this.validateForward({
          url: patch.url || record.url, token: patch.token || record.token,
          ...Object.fromEntries(tlsKeys.map(key => [key, patch[key] ?? record[key]]))
        });
        for (const key of tlsKeys) delete record[key];
        Object.assign(record, next);
      }
    }, () => { for (const key of Object.keys(record)) delete record[key]; Object.assign(record, previous); });
    if (record.enabled === false) this.dropSessions(id, 'backend disabled');
    if (record.type === 'forward') this.checkForward(record).catch(() => {});
    return record;
  }

  // The local engine is stopped while disabled, so it costs nothing.
  updateLocal(patch = {}) {
    if (!this.local.enabled) return null;
    const settings = this.localSettings();
    const previous = { ...settings };
    this.commit(() => {
      if (typeof patch.enabled === 'boolean') settings.enabled = patch.enabled;
      if (typeof patch.monitor === 'boolean') settings.monitor = patch.monitor;
      if (patch.region !== undefined) settings.region = cleanRegion(patch.region);
    }, () => { for (const key of Object.keys(settings)) delete settings[key]; Object.assign(settings, previous); });
    if (previous.enabled !== false && settings.enabled === false) {
      this.local.shutdown().catch(error => logger.warn(`Could not stop local miaospeed: ${error.message}`));
    } else if (previous.enabled === false && settings.enabled !== false) {
      this.local.start().catch(error => logger.error(`Local miaospeed failed to start: ${error.message}`));
    }
    return { id: LOCAL_ID, type: 'local', ...settings };
  }

  rotateToken(id) {
    const record = this.find(id);
    if (!record || record.type !== 'reverse') return null;
    const previous = record.token;
    const token = crypto.randomBytes(24).toString('base64url');
    this.commit(() => { record.token = token; }, () => { record.token = previous; });
    this.dropSessions(id, 'token rotated');
    return record;
  }

  remove(id) {
    const records = this.records();
    const index = records.findIndex(item => item.id === id);
    if (index < 0) return false;
    const record = records[index];
    this.commit(() => records.splice(index, 1), () => records.splice(index, 0, record));
    this.dropSessions(id, 'backend removed');
    this.forwardState.delete(id);
    return true;
  }

  // --- status ----------------------------------------------------------------------------------

  list() {
    const items = [];
    if (this.local.enabled) {
      const status = this.local.status();
      const settings = this.localSettings();
      const enabled = settings.enabled !== false;
      items.push({ id: LOCAL_ID, name: this.localName, type: 'local', enabled, monitor: settings.monitor !== false, region: cleanRegion(settings.region),
        online: enabled ? status.ready : null, version: status.version, error: enabled ? plainError(status.error) : null,
        busy: 0, sessions: status.ready ? 1 : 0 });
    }
    for (const record of this.records()) {
      const base = { id: record.id, name: record.name, type: record.type, enabled: record.enabled !== false,
        monitor: record.monitor !== false, region: cleanRegion(record.region), createdAt: record.createdAt };
      if (record.type === 'forward') {
        const state = this.forwardState.get(record.id) || {};
        items.push({ ...base, url: record.url, pinned: Boolean(record.fingerprint), customCa: Boolean(record.ca),
          mtls: Boolean(record.clientCert), servername: record.servername || null, customBuildToken: Boolean(record.buildToken),
          online: state.online ?? null, version: state.version || null, error: state.error || null, checkedAt: state.checkedAt || null });
      } else {
        const sessions = [...(this.reverse.get(record.id) || [])];
        items.push({ ...base, customBuildToken: Boolean(record.buildToken), online: sessions.length > 0,
          sessions: sessions.length, busy: sessions.filter(item => item.busy).length,
          version: sessions[0]?.version || null, remote: sessions[0]?.remote || null,
          lastSeen: sessions.length ? new Date().toISOString() : this.lastSeen.get(record.id) || null });
      }
    }
    return items;
  }

  get(id) {
    return this.list().find(item => item.id === id) || null;
  }

  // Backends that can take a task right now (enabled and online / reachable).
  available() {
    return this.list().filter(item => item.enabled && item.online !== false && (item.type !== 'reverse' || item.online));
  }

  async checkForward(record) {
    const state = { checkedAt: new Date().toISOString() };
    try {
      const socket = await connect(record.url, tlsOptions(record));
      socket.close();
      Object.assign(state, { online: true });
    } catch (error) {
      Object.assign(state, { online: false, error: plainError(error.message) });
    }
    const previous = this.forwardState.get(record.id)?.online;
    this.forwardState.set(record.id, { ...this.forwardState.get(record.id), ...state });
    if (previous === true && state.online === false) this.emit('disconnect', { id: record.id, name: record.name });
    if (previous === false && state.online === true) this.emit('connect', { id: record.id, name: record.name });
    return state;
  }

  start() {
    const tick = () => {
      for (const record of this.records()) {
        if (record.type === 'forward' && record.enabled !== false) this.checkForward(record).catch(() => {});
      }
      const now = Date.now();
      for (const [key, expiry] of this.nonces) if (expiry < now) this.nonces.delete(key);
      for (const sessions of this.reverse.values()) {
        for (const session of sessions) {
          if (now - session.lastSeen > SESSION_IDLE_MS) session.socket.terminate();
        }
      }
    };
    tick();
    this.timer = setInterval(tick, FORWARD_CHECK_MS);
    this.timer.unref?.();
    if (!this.localEnabled()) {
      logger.info('Local miaospeed is switched off in the dashboard');
      return Promise.resolve();
    }
    return this.local.start().catch(error => logger.error(`Local miaospeed failed to start: ${error.message}`));
  }

  async stop() {
    clearInterval(this.timer);
    for (const id of this.reverse.keys()) this.dropSessions(id, 'master shutting down');
    await this.local.shutdown();
  }

  // --- running tasks ---------------------------------------------------------------------------

  // request: protocol.buildRequest arguments without id. Resolves { version, results }.
  async runTask(id, request, { onProgress, signal, timeoutMs } = {}) {
    if (id === LOCAL_ID) {
      if (!this.localEnabled()) throw new Error(`检测点 ${this.localName} 已停用`);
      if (!this.local.ready) throw new Error(`本机检测程序没在运行${this.local.error ? `：${plainError(this.local.error)}` : ''}`);
      const socket = await connect(this.local.url);
      try {
        return await runOnSocket(socket, { token: this.local.token, request, onProgress, signal, timeoutMs });
      } finally {
        socket.close();
      }
    }
    const record = this.find(id);
    if (!record) throw new Error('找不到这个检测点');
    if (record.enabled === false) throw new Error(`检测点 ${record.name} 已停用`);
    if (record.type === 'forward') {
      const socket = await connect(record.url, tlsOptions(record));
      this.forwardState.set(id, { ...this.forwardState.get(id), online: true, error: null, checkedAt: new Date().toISOString() });
      try {
        const outcome = await runOnSocket(socket, { token: record.token, buildToken: record.buildToken, request, onProgress, signal, timeoutMs });
        this.forwardState.set(id, { ...this.forwardState.get(id), version: outcome.version });
        return outcome;
      } finally {
        socket.close();
      }
    }
    const session = await this.acquire(id, signal);
    try {
      return await runOnSocket(session.socket, { token: record.token, buildToken: record.buildToken, request, onProgress, signal, timeoutMs });
    } finally {
      this.release(session);
    }
  }

  acquire(id, signal) {
    const idle = [...(this.reverse.get(id) || [])].find(item => !item.busy);
    if (idle) {
      idle.busy = true;
      return Promise.resolve(idle);
    }
    const record = this.find(id);
    if (!this.reverse.get(id)?.size) {
      return Promise.reject(new Error(`检测点 ${record?.name || id} 未连接`));
    }
    return new Promise((resolve, reject) => {
      const queue = this.waiters.get(id) || [];
      this.waiters.set(id, queue);
      const settle = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        const index = queue.indexOf(entry);
        if (index >= 0) queue.splice(index, 1);
      };
      const entry = {
        grant: session => { settle(); session.busy = true; resolve(session); },
        fail: message => { settle(); reject(new Error(message)); }
      };
      const timer = setTimeout(() => entry.fail(`检测点 ${record?.name || id} 正忙，等了太久`), ACQUIRE_TIMEOUT_MS);
      const onAbort = () => entry.fail('cancelled');
      signal?.addEventListener('abort', onAbort, { once: true });
      queue.push(entry);
    });
  }

  release(session) {
    session.busy = false;
    if (session.closed) return;
    this.waiters.get(session.backendId)?.[0]?.grant(session);
  }

  dropSessions(id, reason) {
    for (const session of this.reverse.get(id) || []) {
      try { session.socket.close(1000, reason); } catch (_) { /* gone */ }
      session.socket.terminate();
    }
  }

  // --- reverse endpoint ------------------------------------------------------------------------

  // http(s) 'upgrade' handler. Returns false when the request is not for us.
  handleUpgrade(req, socket, head) {
    const pathname = String(req.url || '').split('?')[0];
    if (!pathname.startsWith(REVERSE_PREFIX)) return false;
    const id = decodeURIComponent(pathname.slice(REVERSE_PREFIX.length));
    const record = this.find(id);
    if (!record || record.type !== 'reverse' || record.enabled === false) {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return true;
    }
    this.wss.handleUpgrade(req, socket, head, ws => this.acceptReverse(ws, record, req));
    return true;
  }

  acceptReverse(ws, record, req) {
    const remote = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const timer = setTimeout(() => ws.terminate(), HELLO_TIMEOUT_MS);
    ws.once('message', raw => {
      clearTimeout(timer);
      let hello;
      try { hello = JSON.parse(String(raw)); } catch (_) { hello = null; }
      const reject = reason => {
        logger.warn(`miaospeed reverse link for ${record.name} from ${remote} rejected: ${reason}`);
        try { ws.send(JSON.stringify(buildReverseError(reason)), () => ws.close()); } catch (_) { ws.terminate(); }
      };
      const current = this.find(record.id);
      if (!current || current.enabled === false) return reject('backend disabled');
      const problem = checkReverseHello(hello, current.token, { buildToken: current.buildToken });
      if (problem) return reject(problem);
      const nonceKey = `${record.id}:${hello.Nonce}`;
      if (this.nonces.has(nonceKey)) return reject('replayed handshake');
      this.nonces.set(nonceKey, Date.now() + NONCE_TTL_MS);
      if (hello.Role === 'control') return reject('control links are not supported');
      const session = {
        backendId: record.id, socket: ws, remote, version: String(hello.Version || '').slice(0, 40),
        busy: false, closed: false, lastSeen: Date.now(), sessionId: crypto.randomUUID()
      };
      ws.send(JSON.stringify(buildReverseAck(hello, current.token, {
        buildToken: current.buildToken, version: APP_VERSION, sessionId: session.sessionId, pool: REVERSE_POOL
      })));
      const sessions = this.reverse.get(record.id) || new Set();
      this.reverse.set(record.id, sessions);
      const wasOffline = sessions.size === 0;
      sessions.add(session);
      ws.on('ping', () => { session.lastSeen = Date.now(); });
      ws.on('message', () => { session.lastSeen = Date.now(); });
      ws.on('close', () => {
        session.closed = true;
        sessions.delete(session);
        this.lastSeen.set(record.id, new Date().toISOString());
        if (sessions.size === 0) {
          logger.warn(`miaospeed backend ${record.name} disconnected`);
          for (const waiter of [...(this.waiters.get(record.id) || [])]) waiter.fail(`检测点 ${record.name} 已断开`);
          this.emit('disconnect', { id: record.id, name: record.name });
        }
      });
      ws.on('error', () => {});
      if (wasOffline) {
        logger.info(`miaospeed backend ${record.name} connected from ${remote} (${session.version || 'unknown version'})`);
        this.emit('connect', { id: record.id, name: record.name });
      }
      this.waiters.get(record.id)?.[0]?.grant(session);
    });
    ws.on('error', () => {});
  }
}

const manager = new BackendManager();
module.exports = manager;
module.exports.BackendManager = BackendManager;
module.exports.LOCAL_ID = LOCAL_ID;
module.exports.REVERSE_PREFIX = REVERSE_PREFIX;
module.exports.plainError = plainError;
