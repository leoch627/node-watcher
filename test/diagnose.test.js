require('../test-support/isolate');
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { EventEmitter } = require('node:events');
const { diagnoseEntry, diagnoseNodes } = require('../src/services/diagnose');

const resolvesTo = (...addresses) => async () => addresses.map(address => ({ address, family: 4 }));

async function listening() {
  const server = net.createServer(socket => socket.destroy());
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, port: server.address().port };
}

test('a port that accepts connections points at the proxy handshake or the exit', async t => {
  const { server, port } = await listening();
  t.after(() => server.close());
  const result = await diagnoseEntry({ server: 'entry.example.com', port, protocol: 'vless' }, { lookup: resolvesTo('127.0.0.1') });
  assert.equal(result.kind, 'proxy');
  assert.match(result.summary, /代理握手或出站请求失败/);
  assert.match(result.detail, new RegExp(`TCP 127\\.0\\.0\\.1:${port} 连接 \\d+ ms`));
  assert.match(result.detail, /DNS 正常 → 127\.0\.0\.1/);
});

test('a closed port is reported as refused', async () => {
  const { server, port } = await listening();
  await new Promise(resolve => server.close(resolve));
  const result = await diagnoseEntry({ server: '127.0.0.1', port, protocol: 'trojan' });
  assert.equal(result.kind, 'refused');
  assert.match(result.summary, /拒绝连接/);
  assert.doesNotMatch(result.detail, /DNS/, 'an IP entry needs no DNS line');
});

test('a port that never answers is reported as a timeout', async () => {
  const silent = () => Object.assign(new EventEmitter(), { destroy() {} });
  const result = await diagnoseEntry({ server: '203.0.113.1', port: 443, protocol: 'vless' }, { connect: silent, timeoutMs: 50 });
  assert.equal(result.kind, 'timeout');
  assert.match(result.summary, /无响应/);
});

test('DNS failures, fake-ip answers and UDP protocols are told apart', async () => {
  const notFound = async () => { throw Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }); };
  const dns = await diagnoseEntry({ server: 'gone.example.com', port: 443, protocol: 'vless' }, { lookup: notFound });
  assert.equal(dns.kind, 'dns');
  assert.match(dns.summary, /域名不存在/);

  const fake = await diagnoseEntry({ server: 'entry.example.com', port: 443, protocol: 'vless' }, { lookup: resolvesTo('198.18.0.7') });
  assert.equal(fake.kind, 'fakeip');

  let connected = false;
  const udp = await diagnoseEntry({ server: 'hy.example.com', port: 443, protocol: 'hysteria2' }, {
    lookup: resolvesTo('192.0.2.1'), connect: () => { connected = true; throw new Error('must not connect'); }
  });
  assert.equal(udp.kind, 'udp');
  assert.equal(connected, false);
});

test('a load-balanced entry is up if any of its addresses accepts', async t => {
  const { server, port } = await listening();
  t.after(() => server.close());
  const silent = () => Object.assign(new EventEmitter(), { destroy() {} });
  const connect = options => (options.host === '127.0.0.1' ? net.connect(options) : silent());
  const result = await diagnoseEntry({ server: 'lb.example.com', port, protocol: 'vless' }, {
    lookup: resolvesTo('203.0.113.5', '127.0.0.1'), connect, timeoutMs: 300
  });
  assert.equal(result.kind, 'proxy');
});

test('nodes sharing an entry are diagnosed once', async () => {
  let lookups = 0;
  const lookup = async () => { lookups += 1; throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); };
  const nodes = [
    { id: 'a', server: 'same.example.com', port: 443, protocol: 'vless' },
    { id: 'b', server: 'same.example.com', port: 443, protocol: 'vless' },
    { id: 'c', server: 'other.example.com', port: 443, protocol: 'vless' }
  ];
  const results = await diagnoseNodes(nodes, { lookup });
  assert.equal(lookups, 2);
  assert.deepEqual([...results.keys()].sort(), ['a', 'b', 'c']);
  assert.equal(results.get('a'), results.get('b'));
});
