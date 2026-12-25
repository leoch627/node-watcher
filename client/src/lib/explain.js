// Turns check results into what a person wants to know: is it working, why not, what to do.

const REASONS = {
  dns: ['域名打不开', '节点的域名解析不了，可能过期或写错了。检查域名解析。'],
  fakeip: ['连不上', '这台机器自己开着代理，查不出具体原因。'],
  refused: ['服务没在运行', '服务器还在，但节点程序没开或换了端口。去服务器上重启节点。'],
  timeout: ['服务器没反应', '可能关机了、IP 被封，或防火墙挡住了。先看服务器是不是开着。'],
  unreachable: ['服务器连不到', '网络走不到这台服务器。先看服务器是不是开着。'],
  udp: ['节点没反应', '这种协议查不出具体原因。检查节点程序和密码。'],
  proxy: ['服务器开着，但节点用不了', '多半是节点密码或配置变了，或者落地机器坏了。检查节点配置。'],
  unknown: ['连不上', '没有查到具体原因。']
};

export const STATE_LABELS = {
  ok: '正常', down: '连不上', blocked: '可能被墙', partial: '有的地方连不上', unstable: '时好时坏', pending: '还没测', removed: '已不在订阅里'
};
export const STATE_TONES = { ok: 'success', down: 'danger', blocked: 'danger', partial: 'warning', unstable: 'warning', pending: 'outline', removed: 'outline' };
export const PROBLEM_STATES = ['blocked', 'down', 'partial', 'unstable'];

const names = list => list.map(item => item.name).join('、');

// status: one entry of /api/nodes/public. probes: system.status.probes.
// Returns { state, label, tone, reason, advice, since }.
export function explainNode(status, probes = [], { maxAgeMs = 20 * 60000, now = Date.now() } = {}) {
  const make = (state, reason = '', advice = '') => ({
    state, label: STATE_LABELS[state], tone: STATE_TONES[state], reason, advice,
    since: status.online === false ? status.outageStart || status.downSince || null : null
  });
  if (status.node.retired) return make('removed', '订阅更新后没有这个节点了，不再检测。');
  if (status.blocked) return make('blocked', '国内连不上，海外能连上', '先等一两轮检测。还是不行，就换 IP 或加中转。');
  // Results of a disconnected place are old: they say nothing about now.
  const connected = new Set(probes.filter(probe => probe.enabled && probe.online).map(probe => probe.id));
  const views = (status.probes || []).filter(view => typeof view.online === 'boolean' && connected.has(view.id)
    && now - Date.parse(view.lastCheck) <= maxAgeMs);
  const failing = views.filter(view => !view.online);
  const working = views.filter(view => view.online);
  if (failing.length && working.length) {
    return make('partial', `${names(failing)} 连不上，${names(working)} 正常`, '多半是线路问题，先等一两轮检测。');
  }
  if (status.online == null) return make('pending');
  if (!status.online) {
    const [reason, advice] = REASONS[status.diagnosis?.kind] || REASONS.unknown;
    return make('down', reason, advice);
  }
  if (status.flapping) return make('unstable', '最近反复断开又连上', '已暂停这个节点的提醒，稳定后再告诉你。');
  return make('ok');
}

export const isProblem = state => PROBLEM_STATES.includes(state);

// 快 / 一般 / 慢 for a latency in ms.
export function speedWord(ms) {
  if (ms == null) return '';
  if (ms < 150) return '快';
  if (ms < 300) return '一般';
  return '慢';
}

// "刚刚", "12 分钟前", "3 小时前", "2 天前"
export function ago(value, now = Date.now()) {
  if (!value) return '';
  const minutes = Math.floor((now - new Date(value).getTime()) / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} 小时前`;
  return `${Math.floor(minutes / 1440)} 天前`;
}

// "12 分钟", "3 小时", "2 天"
export function lasting(value, now = Date.now()) {
  const text = ago(value, now);
  return text === '刚刚' ? '不到 1 分钟' : text.replace('前', '');
}

export const REGION_NAMES = { cn: '国内', overseas: '海外' };
// Can a blocked node be told from a dead one? Needs one working place on each side.
export function blockedCheckState(probes = []) {
  const usable = probes.filter(probe => probe.enabled && probe.monitor !== false);
  const has = region => usable.some(probe => probe.region === region);
  if (has('cn') && has('overseas')) return { ready: true, missing: null };
  return { ready: false, missing: !has('cn') ? 'cn' : 'overseas' };
}
