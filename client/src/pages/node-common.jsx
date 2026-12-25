// What the 总览 and 节点 pages share: explained nodes in order of severity, and the actions on nodes.
import { useMemo, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { useApp } from '@/lib/app';
import { explainNode, isProblem, lasting } from '@/lib/explain';
import { api } from '@/lib/shared';

const ORDER = ['blocked', 'down', 'partial', 'unstable', 'pending', 'ok', 'removed'];
const DOT = { blocked: 'bad', down: 'bad', partial: 'warn', unstable: 'warn', ok: 'ok' };
const TEXT = { danger: 'text-red-700', warning: 'text-amber-700' };

export const dotTone = state => DOT[state] || 'idle';
export const toneText = tone => TEXT[tone] || 'text-muted-foreground';
export const lastedText = info => (info.since ? `已经 ${lasting(info.since)}` : '');

// [{ status, info, problem }], worst first, longest outage first within a state.
export function useExplainedNodes() {
  const { nodes, probes, monitoring } = useApp();
  return useMemo(() => {
    // A result stays current for a few rounds, however far apart the rounds are.
    const maxAgeMs = Math.max(20, (Number(monitoring?.checkIntervalMinutes) || 5) * 3) * 60000;
    return nodes.map(status => {
      const info = explainNode(status, probes, { maxAgeMs });
      return { status, info, problem: isProblem(info.state) };
    }).sort((a, b) => ORDER.indexOf(a.info.state) - ORDER.indexOf(b.info.state)
      || (Date.parse(a.info.since) || Infinity) - (Date.parse(b.info.since) || Infinity) || 0);
  }, [nodes, probes, monitoring?.checkIntervalMinutes]);
}

export const lastCheckOf = nodes => nodes.map(item => item.lastCheck).filter(Boolean).sort().at(-1) || null;

// check(): every node from every place. check(ids): these nodes from the place being viewed.
export function useNodeCheck() {
  const { system, activeProbe, reload, notify } = useApp();
  const [starting, setStarting] = useState(false);
  const job = system.jobs?.health?.status === 'running' ? system.jobs.health : null;
  const check = async ids => {
    setStarting(true);
    // The request ends with the round, so fetch the progress shortly after it started.
    const progress = setTimeout(() => reload().catch(() => {}), 500);
    try {
      await api('/api/nodes/check', { method: 'POST', body: JSON.stringify(ids?.length ? { nodeIds: ids, probeId: activeProbe?.id || null } : {}) });
      await reload();
      notify(ids?.length ? `测完了 ${ids.length} 个节点` : '全部测完了');
    } catch (error) {
      notify(error.message, true);
    } finally {
      clearTimeout(progress);
      setStarting(false);
    }
  };
  return { check, job, running: starting || Boolean(job) };
}

export function CheckProgress({ job }) {
  if (!job) return null;
  const percent = job.total ? Math.min(100, job.completed / job.total * 100) : 0;
  return <div role="status">
    <div className="flex items-center justify-between gap-4 text-sm"><span className="flex items-center gap-2"><LoaderCircle className="size-4 shrink-0 animate-spin" />正在检测</span><span className="tabular-nums text-muted-foreground">{job.completed}/{job.total}</span></div>
    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-200"><div className="h-full bg-zinc-800 transition-all" style={{ width: `${percent}%` }} /></div>
  </div>;
}

// Stop checking one node or several; both can be undone from 已忽略的节点.
export function useIgnoreNodes() {
  const { reload, notify, setSelected } = useApp();
  const [busy, setBusy] = useState(false);
  const ignore = async list => {
    const single = list.length === 1;
    const what = single ? `“${list[0].name}”` : `选中的 ${list.length} 个节点`;
    if (!list.length || !confirm(`不再检测${what}？以后可以在「已忽略的节点」里恢复。`)) return;
    setBusy(true);
    try {
      if (single) await api(`/api/nodes/${encodeURIComponent(list[0].id)}`, { method: 'DELETE' });
      else await api('/api/nodes/batch-exclude', { method: 'POST', body: JSON.stringify({ nodeIds: list.map(node => node.id) }) });
      setSelected(current => { const next = new Set(current); list.forEach(node => next.delete(node.id)); return next; });
      await reload();
      notify(`已不再检测${what}`);
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  };
  return { ignore, busy };
}
