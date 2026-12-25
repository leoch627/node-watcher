// Combines the results of all probes into one state per node. Texts are the raw ones from the backend.

export const STATE_LABELS = {
  ok: '在线', down: '离线', blocked: '疑似被墙', partial: '部分探针离线', unstable: '抖动', pending: '待检测', removed: '已移出订阅'
};
export const STATE_TONES = { ok: 'success', down: 'danger', blocked: 'danger', partial: 'warning', unstable: 'warning', pending: 'outline', removed: 'outline' };
export const PROBLEM_STATES = ['blocked', 'down', 'partial', 'unstable'];

const names = list => list.map(item => item.name).join('、');

// status: one entry of /api/nodes/public. probes: system.status.probes.
// Returns { state, label, tone, reason, detail, error, since }: reason is the diagnosis summary, detail its
// addresses and codes, error what miaospeed returned.
export function explainNode(status, probes = [], { maxAgeMs = 20 * 60000, now = Date.now() } = {}) {
  const make = (state, reason = '', detail = '') => ({
    state, label: STATE_LABELS[state], tone: STATE_TONES[state], reason, detail, error: status.online === false ? status.error || '' : '',
    since: status.online === false ? status.outageStart || status.downSince || null : null
  });
  if (status.node.retired) return make('removed');
  if (status.blocked) return make('blocked', status.blocked.summary, status.blocked.detail);
  // Results of a disconnected probe are old: they say nothing about now.
  const connected = new Set(probes.filter(probe => probe.enabled && probe.online).map(probe => probe.id));
  const views = (status.probes || []).filter(view => typeof view.online === 'boolean' && connected.has(view.id)
    && now - Date.parse(view.lastCheck) <= maxAgeMs);
  const failing = views.filter(view => !view.online);
  const working = views.filter(view => view.online);
  const diagnosis = [status.diagnosis?.summary || status.error || '', status.diagnosis?.detail || ''];
  if (failing.length && working.length) {
    return make('partial', `${names(failing)} 离线，${names(working)} 在线`, status.online === false ? diagnosis.filter(Boolean).join('；') : '');
  }
  if (status.online == null) return make('pending');
  if (!status.online) return make('down', ...diagnosis);
  if (status.flapping) return make('unstable', '频繁掉线，已暂停该节点的告警');
  return make('ok');
}

export const isProblem = state => PROBLEM_STATES.includes(state);

// Compact age and duration: "42s", "12m", "3h20m", "2d4h".
export function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '-';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}h${m % 60}m` : `${h}h`;
  return h % 24 ? `${Math.floor(h / 24)}d${h % 24}h` : `${Math.floor(h / 24)}d`;
}
export const ago = (value, now = Date.now()) => (value ? duration(Math.max(0, now - new Date(value).getTime())) : '-');

export const REGION_NAMES = { cn: '国内', overseas: '海外' };
// The blocked verdict needs at least one monitoring probe on each side.
export function blockedCheckState(probes = []) {
  const usable = probes.filter(probe => probe.enabled && probe.monitor !== false);
  const has = region => usable.some(probe => probe.region === region);
  if (has('cn') && has('overseas')) return { ready: true, missing: null };
  return { ready: false, missing: !has('cn') ? 'cn' : 'overseas' };
}
