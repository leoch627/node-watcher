// Is a node blocked by the GFW rather than down? Only a comparison can tell: every probe in China
// fails while a probe overseas still gets through. Probes carry their location in `region`
// ('cn' / 'overseas', set in the dashboard); probes without one are ignored.

// Checks of one round run in parallel and end at slightly different times.
const ROUND_SLACK_MS = 60000;

// probes: ProbeRegistry. confirmed: false accepts a first failure in China (used while an incident is
// still being counted). Returns a diagnosis ({ kind: 'blocked', summary, detail, ... }) or null.
function blockedVerdict(nodeId, probes, { maxAgeMs = 15 * 60000, confirmed = true, now = Date.now() } = {}) {
  const views = { cn: [], overseas: [] };
  for (const probe of probes.list()) {
    if (!views[probe.region] || !probe.enabled || probe.monitor === false) continue;
    const status = probes.monitorFor(probe.id)?.getNodeStatus(nodeId);
    const checked = Date.parse(status?.lastCheck);
    // A disconnected probe keeps its last result: too old to compare with.
    if (typeof status?.online !== 'boolean' || !(now - checked <= maxAgeMs)) continue;
    views[probe.region].push({ name: probe.name, status, checked });
  }
  const down = views.cn.filter(view => !view.status.online && (view.status.confirmedDown || !confirmed));
  if (!down.length) return null;
  // Only results from during the outage count: one from before it says nothing about it.
  const start = Math.max(...down.map(view => Date.parse(view.status.downSince))) - ROUND_SLACK_MS;
  const china = views.cn.filter(view => view.checked >= start);
  const reachable = views.overseas.filter(view => view.checked >= start && view.status.online);
  if (!reachable.length || china.some(view => view.status.online)) return null;
  const names = list => list.map(view => view.name).join('、');
  return {
    kind: 'blocked',
    summary: '疑似被墙：国内探针都连不上，海外探针正常',
    detail: `国内 ${names(china)} 连不上；海外 ${names(reachable)} 正常。也可能是国内到该入口的线路故障，换 IP 或加中转前可先等一两轮`,
    checkedAt: new Date(now).toISOString()
  };
}

module.exports = { blockedVerdict };
