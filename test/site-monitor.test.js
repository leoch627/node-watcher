require('../test-support/isolate');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { SiteMonitor } = require('../src/services/siteMonitor');

function harness(respond) {
  const cfg = {};
  const sent = [];
  const logged = [];
  const state = { deliver: true };
  const monitor = new SiteMonitor({
    store: { getConfig: () => cfg, saveConfig: () => true },
    ...(respond ? { http: { get: async url => respond(url) } } : {}),
    events: { add: event => logged.push(event.title) },
    notifier: { sendSiteNotification: async (site, value) => { sent.push(value.recovered ? 'up' : 'down'); return [{ success: state.deliver }]; } }
  });
  return { cfg, sent, logged, state, monitor };
}

test('three failures in a row alert once, two successes send the all-clear once', async () => {
  let status = 200;
  const { sent, logged, monitor } = harness(() => ({ status, data: 'ok' }));
  monitor.create({ name: 'analyzer', url: 'https://a.example.com/healthz' });
  const round = async (value, times = 1) => { status = value; for (let i = 0; i < times; i += 1) await monitor.checkAll(); };
  await round(200);
  await round(502, 2);
  await round(200);
  assert.deepEqual(sent, [], 'a restart is not an outage');
  await round(502, 5);
  assert.deepEqual(sent, ['down']);
  assert.equal(monitor.list()[0].error, '返回 HTTP 502');
  await round(200);
  await round(502);
  await round(200);
  assert.deepEqual(sent, ['down'], 'answering once is not a recovery');
  await round(200, 3);
  assert.deepEqual(sent, ['down', 'up']);
  assert.deepEqual(logged, ['analyzer 打不开', 'analyzer 已恢复']);
});

test('undelivered notices are retried until one gets out', async () => {
  let status = 500;
  const { sent, state, monitor } = harness(() => ({ status }));
  monitor.create({ url: 'https://a.example.com/' });
  state.deliver = false;
  for (let i = 0; i < 4; i += 1) await monitor.checkAll();
  assert.equal(sent.length, 2);
  state.deliver = true;
  await monitor.checkAll();
  await monitor.checkAll();
  assert.equal(sent.length, 3);
  status = 200;
  state.deliver = false;
  for (let i = 0; i < 3; i += 1) await monitor.checkAll();
  state.deliver = true;
  await monitor.checkAll();
  await monitor.checkAll();
  assert.deepEqual(sent.slice(3), ['up', 'up', 'up']);
});

test('real requests: status, keyword, redirects and refused connections', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/moved') { res.writeHead(302, { Location: '/ok' }); return res.end(); }
    if (req.url === '/big') return res.end('x'.repeat(3 * 1024 * 1024));
    res.writeHead(req.url === '/ok' ? 200 : 503);
    res.end('{"ok":true}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { monitor } = harness();
  const probe = (url, keyword = '') => monitor.probe({ url, keyword });
  try {
    assert.equal((await probe(`${base}/ok`)).online, true);
    assert.equal((await probe(`${base}/moved`, '"ok":true')).online, true);
    assert.equal((await probe(`${base}/bad`)).error, '返回 HTTP 503');
    assert.equal((await probe(`${base}/big`)).online, true);
    assert.match((await probe(`${base}/ok`, 'missing')).error, /页面里没有/);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
  assert.equal((await probe(`${base}/ok`)).error, '拒绝连接');
});

test('sites are validated; editing the address starts over and deleting stops the checks', async () => {
  const { cfg, monitor } = harness(() => ({ status: 200 }));
  for (const url of ['', 'example.com', 'ftp://example.com', 'https://u:p@example.com']) assert.throws(() => monitor.create({ url }));
  const site = monitor.create({ url: 'https://a.example.com/x' });
  assert.equal(site.name, 'a.example.com');
  await monitor.checkAll();
  assert.equal(monitor.list()[0].online, true);
  monitor.update(site.id, { name: 'renamed' });
  assert.equal(monitor.list()[0].online, true);
  monitor.update(site.id, { url: 'https://b.example.com/' });
  assert.equal(monitor.list()[0].online, null);
  assert.equal(monitor.update('nope', {}), null);
  assert.equal(monitor.remove(site.id), true);
  assert.deepEqual(cfg.siteChecks, []);
});
