// What opens under a node: state, reason and advice in words, each testing place, then the chart.
import { useEffect, useState } from 'react';
import { EyeOff, FlaskConical, Gauge, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useApp } from '@/lib/app';
import { ago, speedWord } from '@/lib/explain';
import { api, formatTime, mainDelay } from '@/lib/shared';
import { Dot } from '@/lib/ui';
import { DetailChart } from './node-charts';
import { lastedText, toneText } from './node-common';

function PlaceResults({ status, oneRtt }) {
  const { probes, activeProbe } = useApp();
  const views = status.probes || (activeProbe ? [{ ...activeProbe, online: status.online, responseTime: status.responseTime, rtt: status.rtt, lastCheck: status.lastCheck }] : []);
  if (!views.length || status.node.retired) return null;
  return <div className="flex flex-wrap gap-2">{views.map(view => {
    const connected = probes.find(probe => probe.id === view.id)?.online !== false;
    const delay = view.online ? mainDelay(view, oneRtt) : null;
    const tone = !connected || view.online == null ? 'idle' : view.online ? 'ok' : 'bad';
    return <div key={view.id} className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm">
      <Dot tone={tone} className="size-2" /><span className="shrink-0">{view.name}</span>
      <span className="text-muted-foreground">{!connected ? `检测点断开了${view.lastCheck ? `，上次测是 ${ago(view.lastCheck)}` : ''}`
        : view.online == null ? '还没测' : view.online ? `能连上${delay != null ? ` · ${Math.round(delay)} ms` : ''}` : '连不上'}</span>
    </div>;
  })}</div>;
}

export function NodeDetail({ status, info, range, smooth, alpha, technical, oneRtt, running, busy, onCheck, onTest, onIgnore }) {
  const { activeProbe } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const probeId = activeProbe?.id || '';
  const { node } = status;
  useEffect(() => {
    let active = true;
    const load = () => api(`/api/nodes/${encodeURIComponent(node.id)}/latency?hours=${range}${probeId ? `&probe=${encodeURIComponent(probeId)}` : ''}`)
      .then(result => { if (active) { setData(result); setError(''); } })
      .catch(err => { if (active) setError(err.message); });
    load();
    const timer = setInterval(load, 60000);
    return () => { active = false; clearInterval(timer); };
  }, [node.id, probeId, range, status.lastCheck]);
  const delay = status.online ? mainDelay(status, oneRtt) : null;
  const uptime = status.uptime?.['30d'];
  const diagnosis = status.blocked || (status.online === false ? status.diagnosis : null);
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4 border-t bg-muted/30 px-4 py-4 sm:px-6">
    <div className="text-sm">
      <div className="font-medium"><span className={info.state === 'ok' ? 'text-emerald-700' : toneText(info.tone)}>{info.label}</span>
        {info.state === 'ok' && delay != null && <span>，延迟 {Math.round(delay)} ms，{speedWord(delay)}</span>}
        {info.reason && <span>：{info.reason}</span>}</div>
      {(info.advice || info.since) && info.state !== 'removed' && <div className="mt-1 text-muted-foreground">{info.advice}{info.since && `${lastedText(info)}。`}</div>}
    </div>
    <PlaceResults status={status} oneRtt={oneRtt} />
    <div className="flex flex-wrap gap-2">
      {!node.retired && <Button variant="outline" onClick={onCheck} disabled={running}>{running ? <LoaderCircle className="animate-spin" /> : <Gauge />}只测这个节点</Button>}
      {!node.retired && <Button variant="outline" onClick={onTest}><FlaskConical />测速 / 解锁</Button>}
      <Button variant="ghost" className="text-muted-foreground" onClick={onIgnore} disabled={busy}><EyeOff />不再检测这个节点</Button>
    </div>
    {error ? <div className="py-10 text-center text-sm text-red-700">{error}</div>
      : !data ? <div className="flex h-[240px] items-center justify-center"><LoaderCircle className="size-5 animate-spin text-muted-foreground" /></div>
        : data.summary.sent === 0 ? <div className="flex h-[120px] items-center justify-center text-sm text-muted-foreground">这段时间还没有测过</div>
          : <DetailChart data={data} smooth={smooth} alpha={alpha} technical={technical} />}
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span className="break-all font-mono">{node.server}:{node.port}</span>
      <span>{String(node.protocol || '').toUpperCase()}</span>
      {node.subscription && <span>订阅：{node.subscription}</span>}
      {uptime?.totalChecks ? <span>最近 30 天有 {uptime.uptimePercentage}% 的时间能用</span> : null}
      {status.lastCheck && <span>最近检测 {formatTime(status.lastCheck)}</span>}
      {status.online === false && status.consecutiveFailures > 1 && <span>连续 {status.consecutiveFailures} 次没测通</span>}
      {technical && diagnosis && <span className="w-full break-words">检测原文：{[diagnosis.summary, diagnosis.detail].filter(Boolean).join(' · ')}</span>}
      {technical && !diagnosis && status.online === false && status.error && <span className="w-full break-words">检测原文：{status.error}</span>}
    </div>
  </div>;
}
