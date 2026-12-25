// Shared by the parts of the 节点 page: explained nodes in order of severity, and the actions on nodes.
import { useMemo, useState } from 'react';
import { useApp } from '@/lib/app';
import { explainNode, isProblem } from '@/lib/explain';
import { api } from '@/lib/shared';

export const STATE_ORDER = ['blocked', 'down', 'partial', 'unstable', 'pending', 'ok', 'removed'];
const DOT = { blocked: 'bad', down: 'bad', partial: 'warn', unstable: 'warn', ok: 'ok' };
const TEXT = { danger: 'text-red-700', warning: 'text-amber-700', success: 'text-emerald-700' };

export const dotTone = state => DOT[state] || 'idle';
export const toneText = tone => TEXT[tone] || 'text-muted-foreground';

// The diagnosis and the raw error, each text once.
export const problemTexts = info => (info.state === 'removed' ? [] : [...new Set([info.reason, info.detail, info.error].filter(Boolean))]);

// Results of every enabled probe that monitors nodes; the backend lists them only when there are several.
export function probeViews(status, probes, activeProbe) {
  return probes.filter(probe => probe.enabled && probe.monitor !== false).map(probe => {
    const view = status.probes?.find(item => item.id === probe.id) || (probe.id === activeProbe?.id ? status : null);
    return { probe, online: view?.online ?? null, rtt: view?.rtt ?? null, responseTime: view?.responseTime ?? null, lastCheck: view?.lastCheck ?? null };
  });
}

// [{ status, info, problem }], worst first, longest outage first within a state.
export function useExplainedNodes() {
  const { nodes, probes, monitoring } = useApp();
  return useMemo(() => {
    // A result stays current for a few rounds, however far apart the rounds are.
    const maxAgeMs = Math.max(20, (Number(monitoring?.checkIntervalMinutes) || 5) * 3) * 60000;
    return nodes.map(status => {
      const info = explainNode(status, probes, { maxAgeMs });
      // No longer checked, so the outage has no known length.
      if (info.state === 'removed') info.since = null;
      return { status, info, problem: isProblem(info.state) };
    }).sort((a, b) => STATE_ORDER.indexOf(a.info.state) - STATE_ORDER.indexOf(b.info.state)
      || (Date.parse(a.info.since) || Infinity) - (Date.parse(b.info.since) || Infinity) || 0);
  }, [nodes, probes, monitoring?.checkIntervalMinutes]);
}

export const lastCheckOf = nodes => nodes.map(item => item.lastCheck).filter(Boolean).sort().at(-1) || null;

// check(): every node on every probe. check(ids): these nodes on the probe being viewed.
export function useNodeCheck() {
  const { system, activeProbe, reload, notify } = useApp();
  const [starting, setStarting] = useState(false);
  const running = system.jobs?.health?.status === 'running';
  const check = async ids => {
    setStarting(true);
    // The request ends with the round, so fetch the progress shortly after it started.
    const progress = setTimeout(() => reload().catch(() => {}), 500);
    try {
      const { job } = await api('/api/nodes/check', { method: 'POST', body: JSON.stringify(ids?.length ? { nodeIds: ids, probeId: activeProbe?.id || null } : {}) });
      await reload();
      if (job?.error) notify(job.error, true);
      else notify(ids?.length ? `检测完成：${ids.length} 个节点` : '巡检完成');
    } catch (error) {
      notify(error.message, true);
    } finally {
      clearTimeout(progress);
      setStarting(false);
    }
  };
  return { check, running: starting || running };
}

// Exclude one node or several; both can be undone from 已排除.
export function useExcludeNodes() {
  const { reload, notify, setSelected } = useApp();
  const [busy, setBusy] = useState(false);
  const exclude = async list => {
    const single = list.length === 1;
    const what = single ? `“${list[0].name}”` : `选中的 ${list.length} 个节点`;
    if (!list.length || !confirm(`排除${what}？排除后不再巡检和告警，可在「已排除」中恢复。`)) return;
    setBusy(true);
    try {
      if (single) await api(`/api/nodes/${encodeURIComponent(list[0].id)}`, { method: 'DELETE' });
      else await api('/api/nodes/batch-exclude', { method: 'POST', body: JSON.stringify({ nodeIds: list.map(node => node.id) }) });
      setSelected(current => { const next = new Set(current); list.forEach(node => next.delete(node.id)); return next; });
      await reload();
      notify(`已排除${what}`);
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  };
  return { exclude, busy };
}
