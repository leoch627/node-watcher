// Is a node blocked by the GFW rather than down? Only a comparison can tell: every probe in China
// fails while a probe overseas still gets through. Probes carry their location in `region`
// ('cn' / 'overseas', set in the dashboard); probes without one are ignored.

// probes: ProbeRegistry. Returns a diagnosis ({ kind: 'blocked', summary, detail, ... }) or null.
function blockedVerdict(nodeId, probes, { maxAgeMs = 15 * 60000, now = Date.now() } = {}) {
  const views = { cn: [], overseas: [] };
  for (const probe of probes.list()) {
    if (!views[probe.region] || !probe.enabled || probe.monitor === false) continue;
    const status = probes.monitorFor(probe.id)?.getNodeStatus(nodeId);
    // A disconnected probe keeps its last result: too old to compare with.
    if (typeof status?.online !== 'boolean' || !(now - Date.parse(status.lastCheck) <= maxAgeMs)) continue;
    views[probe.region].push({ name: probe.name, status });
  }
  const reachable = views.overseas.filter(view => view.status.online);
  if (!views.cn.length || !reachable.length || !views.cn.every(view => view.status.confirmedDown)) return null;
  const names = list => list.map(view => view.name).join('、');
  return {
    kind: 'blocked',
    summary: '疑似被墙：国内探针都连不上，海外探针正常',
    detail: `国内 ${names(views.cn)} 连不上；海外 ${names(reachable)} 正常。也可能是国内到该入口的线路故障，换 IP 或加中转前可先等一两轮`,
    checkedAt: new Date(now).toISOString()
  };
}

module.exports = { blockedVerdict };
