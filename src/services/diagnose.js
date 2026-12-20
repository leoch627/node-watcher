// Why is a node down? miaospeed only reports "no response", so before alerting we look at the
// node's entry from the master: does the domain resolve, and does the port accept a TCP connection?
// That separates a dead / blocked server from a proxy that answers but fails the handshake or the
// outbound request (credentials or config changed, broken exit).
const dns = require('dns');
const net = require('net');

// Protocols that run over UDP / QUIC: a TCP connect to their port says nothing.
const UDP_PROTOCOLS = new Set(['hysteria', 'hysteria2', 'hy2', 'tuic', 'wireguard', 'juicity']);
const DEFAULT_TIMEOUT_MS = 3000;
const MAX_ADDRESSES = 3;

function withTimeout(promise, ms, code) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error(code), { code })), ms);
    })
  ]).finally(() => clearTimeout(timer));
}

const DNS_ERRORS = {
  ENOTFOUND: '域名不存在',
  ENODATA: '没有 A/AAAA 记录',
  ESERVFAIL: 'DNS 服务器返回失败',
  EREFUSED: 'DNS 服务器拒绝查询',
  EAI_AGAIN: 'DNS 查询超时',
  ETIMEOUT: 'DNS 查询超时',
  DNS_TIMEOUT: 'DNS 查询超时'
};

const TCP_ERRORS = {
  ECONNREFUSED: '拒绝连接',
  ECONNRESET: '连接被重置',
  EHOSTUNREACH: '主机不可达',
  ENETUNREACH: '网络不可达',
  ETIMEDOUT: '连接超时',
  TCP_TIMEOUT: '连接超时'
};

// 198.18.0.0/15 is what fake-ip DNS (mihomo / Surge TUN) hands out: the real server is unknown.
const isFakeIp = address => /^198\.1[89]\./.test(address);

async function resolve(host, { timeoutMs, lookup }) {
  if (net.isIP(host)) return { ok: true, addresses: [host], literal: true };
  try {
    const records = await withTimeout(lookup(host, { all: true }), timeoutMs, 'DNS_TIMEOUT');
    const addresses = [...new Set((records || []).map(record => record.address))];
    if (addresses.length === 0) return { ok: false, code: 'ENODATA', error: DNS_ERRORS.ENODATA };
    return { ok: true, addresses };
  } catch (error) {
    return { ok: false, code: error.code || null, error: DNS_ERRORS[error.code] || error.message };
  }
}

function tcpConnect(host, port, { timeoutMs, connect }) {
  return new Promise(done => {
    const started = Date.now();
    let socket;
    let finished = false;
    const finish = result => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try { socket?.destroy(); } catch (_) { /* already closed */ }
      done({ address: host, ...result });
    };
    const timer = setTimeout(() => finish({ ok: false, code: 'TCP_TIMEOUT', error: TCP_ERRORS.TCP_TIMEOUT }), timeoutMs);
    try {
      socket = connect({ host, port });
    } catch (error) {
      finish({ ok: false, code: error.code || null, error: error.message });
      return;
    }
    socket.once('connect', () => finish({ ok: true, ms: Date.now() - started }));
    socket.once('error', error => finish({ ok: false, code: error.code || null, error: TCP_ERRORS[error.code] || error.message }));
  });
}

function describeAddresses(addresses) {
  if (!addresses?.length) return '';
  return addresses.length > 1 ? `${addresses[0]} 等 ${addresses.length} 个地址` : addresses[0];
}

// kind: dns | fakeip | refused | timeout | unreachable | udp | proxy | unknown
// summary: short, the same for every node with this kind (used to group nodes sharing an entry);
// detail: the specifics (addresses, codes, connect time).
function verdict({ server, port, protocol, dnsResult, tcp }) {
  if (!server) return { kind: 'unknown', summary: '节点没有入口地址', detail: '' };
  if (!dnsResult.ok) {
    return { kind: 'dns', summary: `入口域名解析失败（${dnsResult.error}）`, detail: `${server} 无法解析：域名失效、过期或 DNS 被污染` };
  }
  const resolved = dnsResult.literal ? '' : `DNS 正常 → ${describeAddresses(dnsResult.addresses)}`;
  if (dnsResult.addresses.every(isFakeIp)) {
    return { kind: 'fakeip', summary: '无法诊断：主控的 DNS 返回 fake-ip', detail: `${server} 解析到 ${dnsResult.addresses[0]}，主控处于代理 TUN 模式，看不到真实入口` };
  }
  if (!tcp) {
    return { kind: 'udp', summary: `${protocol} 基于 UDP，无法探测端口；代理握手或出站请求失败`, detail: resolved };
  }
  if (tcp.ok) {
    return {
      kind: 'proxy',
      summary: '入口端口可达，但代理握手或出站请求失败（节点认证 / 配置变更，或落地出口故障）',
      detail: [`TCP ${tcp.address}:${port} 连接 ${tcp.ms} ms`, resolved].filter(Boolean).join('；')
    };
  }
  const target = `${tcp.address}:${port}`;
  if (tcp.code === 'ECONNREFUSED') {
    return { kind: 'refused', summary: '入口端口拒绝连接（服务未运行或端口已变更）', detail: [`${target} ${tcp.error}`, resolved].filter(Boolean).join('；') };
  }
  if (tcp.code === 'TCP_TIMEOUT' || tcp.code === 'ETIMEDOUT') {
    return { kind: 'timeout', summary: '入口端口无响应（服务器宕机、IP 被封或防火墙拦截）', detail: [`${target} ${tcp.error}`, resolved].filter(Boolean).join('；') };
  }
  return { kind: 'unreachable', summary: `入口不可达（${tcp.error}）`, detail: [`${target} ${tcp.code || tcp.error}`, resolved].filter(Boolean).join('；') };
}

async function diagnoseEntry({ server, port, protocol }, options = {}) {
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const lookup = options.lookup || dns.promises.lookup;
  const connect = options.connect || net.connect;
  const startedAt = Date.now();
  const host = String(server || '').trim();
  const portNumber = Number(port);
  if (!host) return { ...verdict({ server: '' }), checkedAt: new Date().toISOString() };
  const dnsResult = await resolve(host, { timeoutMs, lookup });
  let tcp = null;
  const udp = UDP_PROTOCOLS.has(String(protocol || '').toLowerCase());
  if (dnsResult.ok && !udp && Number.isInteger(portNumber) && portNumber > 0 && !dnsResult.addresses.every(isFakeIp)) {
    // Several A records (load-balanced entries): the entry works if any of them accepts.
    const attempts = await Promise.all(dnsResult.addresses.slice(0, MAX_ADDRESSES)
      .map(address => tcpConnect(address, portNumber, { timeoutMs, connect })));
    tcp = attempts.filter(item => item.ok).sort((a, b) => a.ms - b.ms)[0] || attempts[0];
  }
  return {
    ...verdict({ server: host, port: portNumber, protocol: protocol || '', dnsResult, tcp }),
    checkedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt
  };
}

// Diagnoses many nodes, once per distinct entry (server:port) and a few at a time.
async function diagnoseNodes(nodes, options = {}) {
  const concurrency = options.concurrency || 8;
  const entries = new Map();
  for (const node of nodes) {
    const server = node.server || node.address;
    const key = `${server}|${node.port}|${node.protocol}`;
    if (!entries.has(key)) entries.set(key, { key, server, port: node.port, protocol: node.protocol, ids: [] });
    entries.get(key).ids.push(node.id);
  }
  const queue = [...entries.values()];
  const results = new Map();
  const worker = async () => {
    while (queue.length) {
      const entry = queue.shift();
      let diagnosis;
      try {
        diagnosis = await diagnoseEntry(entry, options);
      } catch (error) {
        diagnosis = { kind: 'unknown', summary: `诊断失败：${error.message}`, detail: '', checkedAt: new Date().toISOString() };
      }
      for (const id of entry.ids) results.set(id, diagnosis);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return results;
}

module.exports = { diagnoseEntry, diagnoseNodes, UDP_PROTOCOLS };
