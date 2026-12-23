require('../test-support/isolate');
const test = require('node:test');
const assert = require('node:assert/strict');
const { NotificationService, escapeHtml } = require('../src/services/notification');
const { sanitizeSettings, validateSettings } = require('../src/routes/notifications');

function createService() {
  const calls = { get: [], post: [], mail: [] };
  const notifications = {
    bark: { enabled: true, url: 'https://api.day.app/test-key' },
    email: {
      enabled: true, host: 'smtp.example.com', port: 587, secure: false,
      auth: { user: 'sender@example.com', pass: 'secret' },
      from: 'sender@example.com', to: 'owner@example.com'
    },
    telegram: { enabled: true, botToken: 'bot-token', chatId: '12345' }
  };
  const service = new NotificationService({
    config: { getConfig: () => ({ notifications }) },
    http: {
      get: async (...args) => { calls.get.push(args); },
      post: async (...args) => { calls.post.push(args); }
    },
    mailer: { createTransport: () => ({ sendMail: async value => { calls.mail.push(value); } }) }
  });
  return { service, calls };
}

const NOW = Date.parse('2026-09-01T08:10:00.000Z');
const offlineItem = (overrides = {}) => ({
  kind: 'offline',
  node: { id: 'hk', name: 'HK <Primary>', protocol: 'vless', server: 'hk.example.com', port: 443, source: { name: '机场' } },
  status: {
    online: false, downSince: '2026-09-01T08:00:00.000Z', outageStart: '2026-09-01T08:00:00.000Z',
    consecutiveFailures: 3, lastResponseTime: 300, lastRtt: 70, lastCheck: '2026-09-01T08:10:00.000Z'
  },
  diagnosis: { kind: 'timeout', summary: '入口端口无响应（服务器宕机、IP 被封或防火墙拦截）', detail: '1.2.3.4:443 连接超时' },
  uptime24h: 97.5,
  others: [],
  ...overrides
});

test('an offline alert says since when, why and how the node did before, on every channel', async () => {
  const { service, calls } = createService();
  const results = await service.sendAlertDigest([offlineItem()], { now: NOW });
  assert.equal(results.length, 3);
  assert.equal(calls.get.length, 1);
  assert.match(decodeURIComponent(calls.get[0][0]), /hk\.example\.com:443/);
  assert.match(calls.mail[0].subject, /节点离线：HK <Primary>/);
  const text = calls.post[0][1].text;
  assert.equal(calls.post[0][1].parse_mode, 'HTML');
  assert.match(text, /HK &lt;Primary&gt;/);
  assert.match(text, /16:00 起，已 10 分钟，连续 3 次检测失败/, 'times are in China time by default');
  assert.match(text, /诊断：入口端口无响应/);
  assert.match(text, /1\.2\.3\.4:443 连接超时/);
  assert.match(text, /离线前延迟 70 ms · 24h 在线率 97.5%/, '1-RTT is the main delay by default');
  assert.match(text, /来源：机场/);
});

test('a recovery alert says how long the node was down', async () => {
  const { service, calls } = createService();
  await service.sendAlertDigest([{
    kind: 'recovered', node: { id: 'hk', name: 'HK', server: 'hk.example.com', port: 443 },
    status: { online: true, outageStart: '2026-09-01T07:45:00.000Z', responseTime: 250, rtt: 60 }, others: []
  }], { now: NOW });
  assert.match(calls.mail[0].subject, /节点恢复：HK/);
  assert.match(calls.post[0][1].text, /🟢/);
  assert.match(calls.post[0][1].text, /离线 25 分钟（15:45 – 16:10）/);
  assert.match(calls.post[0][1].text, /当前延迟：60 ms/);
});

test('a flapping notice explains that the node is muted until it settles', () => {
  const { service } = createService();
  const alert = service.getDigestAlert([{
    kind: 'flapping', node: { id: 'f', name: 'Flaky', server: 'f.example.com', port: 443 },
    status: { online: false, downEvents: [1, 2, 3] }, uptime24h: 80, others: []
  }], { now: NOW, flapWindowMinutes: 60 });
  assert.equal(alert.icon, '🟠');
  assert.match(alert.title, /频繁掉线：Flaky/);
  assert.match(alert.message, /60 分钟内掉线 3 次，当前离线/);
  assert.match(alert.message, /暂停这个节点的掉线 \/ 恢复提醒/);
});

test('with several probes the alert shows what each probe sees', () => {
  const { service } = createService();
  const alert = service.getDigestAlert([offlineItem({ others: [
    { name: '本机', online: false, delay: null }, { name: '上海联通', online: true, delay: '120 ms' }
  ] })], { now: NOW });
  assert.match(alert.message, /探针：本机 离线；上海联通 在线 120 ms/);
});

test('preserves stored secrets when omitted from notification updates', () => {
  const current = {
    enabled: true, host: 'smtp.old.test', port: 587, secure: false,
    auth: { user: 'old-user', pass: 'stored-password' }, from: 'old@test', to: 'owner@test'
  };
  const settings = sanitizeSettings('email', {
    enabled: true, host: 'smtp.new.test', port: 465, secure: true,
    auth: { user: 'new-user' }, from: 'new@test', to: 'owner@test'
  }, current);
  assert.equal(settings.auth.pass, 'stored-password');
  assert.equal(settings.auth.user, 'new-user');
  assert.equal(settings.host, 'smtp.new.test');
  assert.equal(validateSettings('email', settings), null);
});

test('validates enabled channels and escapes message markup', () => {
  assert.match(validateSettings('bark', { enabled: true, url: 'not-a-url' }), /Bark/);
  assert.match(validateSettings('telegram', { enabled: true, botToken: '', chatId: '' }), /Telegram/);
  assert.equal(escapeHtml('<node & "test">'), '&lt;node &amp; &quot;test&quot;&gt;');
});

function recordingService() {
  const calls = { get: [], post: [], mail: [] };
  const service = new NotificationService({
    config: { getConfig: () => ({ notifications: {
      bark: { enabled: true, url: 'https://api.day.app/test-key' },
      email: { enabled: true, host: 'smtp.example.com', port: 587, secure: false, auth: { user: 'u', pass: 'p' }, from: 'a@b.c', to: 'd@e.f' },
      telegram: { enabled: true, botToken: 'bot-token', chatId: '1' }
    } }) },
    http: { get: async (...args) => { calls.get.push(args); }, post: async (...args) => { calls.post.push(args); } },
    mailer: { createTransport: () => ({ sendMail: async value => { calls.mail.push(value); } }) }
  });
  return { service, calls };
}

test('one round is one message: nodes behind the same entry are grouped and the list is capped', async () => {
  const { service, calls } = recordingService();
  const sharedDiagnosis = { kind: 'timeout', summary: '入口端口无响应（服务器宕机、IP 被封或防火墙拦截）', detail: '' };
  const lb = Array.from({ length: 3 }, (_, i) => offlineItem({
    node: { id: `lb${i}`, name: `LB ${i}`, server: 'lb.example.com', port: 40000 + i }, diagnosis: sharedDiagnosis
  }));
  const many = Array.from({ length: 20 }, (_, i) => offlineItem({
    node: { id: `n${i}`, name: `Node ${i}`, server: `n${i}.example.com`, port: 443 },
    diagnosis: { kind: 'dns', summary: '入口域名解析失败（域名不存在）', detail: '' }
  }));
  const recovered = { kind: 'recovered', node: { id: 'r', name: 'Back', server: 'r.example.com', port: 443 },
    status: { online: true, outageStart: '2026-09-01T08:00:00.000Z', rtt: 50 }, others: [] };
  const results = await service.sendAlertDigest([...lb, ...many, recovered], { now: NOW });
  assert.equal(results.length, 3);
  assert.equal(calls.get.length, 1);
  assert.equal(calls.post.length, 1);
  assert.equal(calls.mail.length, 1);
  const text = calls.post[0][1].text;
  assert.match(calls.mail[0].subject, /23 个离线 · 1 个恢复/);
  assert.match(text, /入口 lb\.example\.com — 3 个节点同时离线\n　诊断：入口端口无响应/);
  assert.match(text, / · LB 0 — :40000 · 16:00 起 · 离线前 70 ms/);
  assert.match(text, /Node 0 — n0\.example\.com:443/);
  assert.match(text, /诊断：入口域名解析失败/);
  assert.match(text, /另有 8 个节点/);
  assert.doesNotMatch(text, /Node 19/);
  assert.match(text, /🟢 恢复（1）\n · Back — 离线 10 分钟 · 当前 50 ms/);
  assert.deepEqual(await service.sendAlertDigest([]), []);
});

test('the incident message explains that the monitor side is the likely cause', async () => {
  const { service, calls } = recordingService();
  await service.sendIncidentNotification({ failing: 9, total: 10, since: new Date(Date.now() - 5 * 60000).toISOString() }, false);
  assert.match(calls.post[0][1].text, /9\/10/);
  assert.match(calls.post[0][1].text, /连续两轮/);
  assert.match(calls.post[0][1].text, /监控主机网络/);
  await service.sendIncidentNotification({ failing: 1, total: 10 }, true);
  assert.match(calls.mail[1].subject, /恢复/);
});

test('a failing channel is reported without blocking the others or throwing', async () => {
  const { service, calls } = recordingService();
  service.http = { get: async () => { throw new Error('bark down'); }, post: async (...args) => { calls.post.push(args); } };
  const results = await service.sendAlertDigest([offlineItem()], { now: NOW });
  assert.deepEqual(results.map(item => [item.service, item.success]), [['bark', false], ['email', true], ['telegram', true]]);
});

test('the channel test sends a sample of the real offline alert', async () => {
  const { service, calls } = recordingService();
  const result = await service.testNotification('telegram');
  assert.equal(result.success, true);
  assert.equal(calls.post.length, 1);
  assert.match(calls.post[0][1].text, /测试通知 · 节点离线/);
  assert.match(calls.post[0][1].text, /诊断：入口端口无响应/);
  assert.equal(calls.get.length, 0, 'only the tested channel is used');
});

test('a probably blocked node says so in the title and in the grouped message', () => {
  const { service } = createService();
  const blocked = { kind: 'blocked', summary: '疑似被墙：国内探针都连不上，海外探针正常', detail: 'x' };
  const single = service.getDigestAlert([offlineItem({ blocked, diagnosis: blocked })], { now: NOW });
  assert.equal(single.title, '疑似被墙：HK <Primary>');
  assert.match(single.message, /诊断：疑似被墙/);
  const other = offlineItem({ node: { id: 'jp', name: 'JP', server: 'jp.example.com', port: 443 } });
  assert.match(service.getDigestAlert([offlineItem({ blocked, diagnosis: blocked }), other], { now: NOW }).message, /离线（2，其中 1 个疑似被墙）/);
  assert.match(service.getIncidentAlert({ failing: 9, total: 10, blocked: 8 }, false, '北京联通').message, /其中 8 个从海外探针能正常连接/);
});

test('website alerts carry the address, the reason and how long it lasted', () => {
  const { service } = createService();
  const site = { name: 'analyzer', url: 'https://a.example.com/healthz' };
  const down = service.getSiteAlert(site, { since: '2026-09-01T08:07:00.000Z', failures: 3, error: '返回 HTTP 502' }, NOW);
  assert.equal(down.title, '网站打不开：analyzer');
  assert.match(down.message, /已 3 分钟，连续 3 次检查失败\n原因：返回 HTTP 502/);
  const up = service.getSiteAlert(site, { since: '2026-09-01T08:00:00.000Z', recovered: true }, NOW);
  assert.equal(up.online, true);
  assert.match(up.message, /中断 10 分钟/);
});
