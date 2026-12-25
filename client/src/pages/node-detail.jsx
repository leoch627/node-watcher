// What opens under a node: full diagnosis and raw error, every probe's result, then the chart.
import { useEffect, useState } from 'react';
import { EyeOff, FlaskConical, Gauge, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useApp } from '@/lib/app';
import { ago, REGION_NAMES } from '@/lib/explain';
import { api, formatTime } from '@/lib/shared';
import { Dot } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { DetailChart, fmtLoss, fmtMs } from './node-charts';
import { probeViews, problemTexts, toneText } from './node-common';

function ProbeTable({ status }) {
  const { probes, activeProbe } = useApp();
  const views = probeViews(status, probes, activeProbe);
  if (!views.length) return null;
  return <div className="overflow-x-auto"><table className="text-xs">
    <thead className="text-left text-[11px] text-muted-foreground"><tr>{['探针', '状态', 'RTT', 'HTTP', 'lastCheck'].map(label => <th key={label} className="whitespace-nowrap pb-1 pr-5 font-medium">{label}</th>)}</tr></thead>
    <tbody>{views.map(({ probe, online, rtt, responseTime, lastCheck }) => <tr key={probe.id} className="whitespace-nowrap border-t">
      <td className="py-1 pr-5">{probe.name}<span className="ml-1 text-muted-foreground">{REGION_NAMES[probe.region] || ''}{probe.online ? '' : ' 探针离线'}</span></td>
      <td className="py-1 pr-5"><span className="inline-flex items-center gap-1.5"><Dot tone={online == null || !probe.online ? 'idle' : online ? 'ok' : 'bad'} /><span className={online === false ? 'text-red-700' : ''}>{online == null ? '待检测' : online ? '在线' : '离线'}</span></span></td>
      <td className="py-1 pr-5 font-mono tabular-nums">{rtt == null ? '-' : `${fmtMs(rtt)} ms`}</td>
      <td className="py-1 pr-5 font-mono tabular-nums">{responseTime == null ? '-' : `${fmtMs(responseTime)} ms`}</td>
      <td className="py-1 font-mono tabular-nums text-muted-foreground">{formatTime(lastCheck)}{lastCheck && `（${ago(lastCheck)}）`}</td>
    </tr>)}</tbody>
  </table></div>;
}

export function NodeDetail({ status, info, range, smooth, alpha, oneRtt, running, busy, onCheck, onTest, onExclude }) {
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
  const texts = problemTexts(info);
  const summary = data?.summary;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 border-t bg-zinc-50 px-3 py-3 text-xs lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-6">
    <div className="grid min-w-0 content-start gap-3">
      <div className="grid gap-1 break-words">
        <div className="font-medium">{node.name} <span className={toneText(info.tone)}>{info.label}</span></div>
        {texts.map(text => <div key={text} className={cn('whitespace-pre-wrap', toneText(info.tone))}>{text}</div>)}
        {info.since && <div className="font-mono tabular-nums">{formatTime(info.since)} 起离线，已 {ago(info.since)}，连续失败 {status.consecutiveFailures ?? '-'} 次</div>}
        <div className="flex flex-wrap gap-x-3 text-muted-foreground"><span className="break-all font-mono">{node.server}:{node.port}</span><span>{node.protocol}</span>{node.region && <span>{node.region}</span>}{node.subscription && <span>{node.subscription}</span>}</div>
      </div>
      <ProbeTable status={status} />
      <div className="flex flex-wrap gap-2">
        {!node.retired && <Button size="sm" variant="outline" onClick={onCheck} disabled={running}>{running ? <LoaderCircle className="animate-spin" /> : <Gauge />}检测</Button>}
        {!node.retired && <Button size="sm" variant="outline" onClick={onTest}><FlaskConical />深度测试</Button>}
        <Button size="sm" variant="outline" onClick={onExclude} disabled={busy}><EyeOff />排除</Button>
      </div>
    </div>
    <div className="min-w-0">
      {summary?.sent > 0 && <div className="mb-1 flex flex-wrap gap-x-3 font-mono tabular-nums text-muted-foreground sm:pl-12">
        <span>{activeProbe?.name}</span><span className={summary.lost ? 'text-red-700' : ''}>丢包 {summary.lost}/{summary.sent}（{fmtLoss(summary.loss)}）</span><span>avg {fmtMs(summary.avg)}</span><span>min {fmtMs(summary.best)}</span><span>max {fmtMs(summary.worst)}</span><span>σ {fmtMs(summary.sd)} ms</span></div>}
      {error ? <div className="py-10 text-center text-red-700">{error}</div>
        : !data ? <div className="flex h-[220px] items-center justify-center"><LoaderCircle className="size-5 animate-spin text-muted-foreground" /></div>
          : summary.sent === 0 ? <div className="flex h-[120px] items-center justify-center text-muted-foreground">该时间段无检测数据</div>
            : <DetailChart data={data} smooth={smooth} alpha={alpha} oneRtt={oneRtt} />}
    </div>
  </div>;
}
