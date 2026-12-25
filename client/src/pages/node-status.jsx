// The strip on top of the 节点 page: counts, the check round, probes, websites and failed subscriptions.
import { Children, useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { useApp } from '@/lib/app';
import { ago, REGION_NAMES, STATE_LABELS, STATE_TONES } from '@/lib/explain';
import { api, formatTime } from '@/lib/shared';
import { Dot } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { lastCheckOf, toneText } from './node-common';

const COUNTS = ['ok', 'down', 'blocked', 'partial', 'unstable', 'pending'];
const LINE = 'flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5';

function Item({ tone, bad, title, onClick, children }) {
  return <button type="button" title={title} onClick={onClick} className={cn('inline-flex min-w-0 max-w-full items-center gap-1.5 text-left hover:underline', bad && 'text-red-700')}><Dot tone={tone} /><span className="min-w-0 break-words">{children}</span></button>;
}
const Meta = ({ label, children, className, title }) => <span title={title} className={cn('whitespace-nowrap tabular-nums', className)}><span className="mr-1 text-muted-foreground">{label}</span>{children}</span>;

// The label wraps together with the first item.
function Group({ label, children }) {
  const [first, ...rest] = Children.toArray(children);
  return first ? <><span className="inline-flex min-w-0 max-w-full items-center gap-2"><span className="shrink-0 text-muted-foreground">{label}</span>{first}</span>{rest}</> : null;
}

function useSites() {
  const [sites, setSites] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = () => api('/api/site-checks').then(result => { if (active) { setSites(result.sites || []); setError(''); } }).catch(err => { if (active) setError(err.message); });
    load();
    const timer = setInterval(load, 30000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  return { sites, error };
}

function CheckRound({ job, lastCheck, interval, stopped }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(timer); }, []);
  if (job?.status === 'running') {
    const percent = job.total ? Math.min(100, (job.completed / job.total) * 100) : 0;
    return <span role="status" className="inline-flex items-center gap-1.5 whitespace-nowrap" title={(job.probes || []).map(item => `${item.name} ${item.completed}/${item.total}${item.error ? ` ${item.error}` : ''}`).join('\n')}>
      <LoaderCircle className="size-3.5 animate-spin" />巡检中<span className="h-1.5 w-24 overflow-hidden rounded-full bg-zinc-200"><span className="block h-full bg-zinc-800 transition-all" style={{ width: `${percent}%` }} /></span><span className="font-mono tabular-nums">{job.completed}/{job.total}</span></span>;
  }
  // The timer on the server keeps its own beat, so this is an estimate from the last result.
  const period = interval * 60000;
  const last = Date.parse(lastCheck);
  const next = last ? last + period * Math.max(1, Math.ceil((now - last) / period)) : null;
  return <>
    <Meta label="上次巡检" title={lastCheck ? `${ago(lastCheck, now)} 前` : undefined}>{formatTime(lastCheck)}</Meta>
    <Meta label="周期">{interval} min</Meta>
    {stopped ? <span className="text-red-700">巡检已停止</span> : next && <Meta label="下次 ~">{formatTime(next).split(' ').at(-1)}</Meta>}
    {job?.error && <span className="text-red-700">{job.error}</span>}
  </>;
}

export function StatusStrip({ rows, filter, setFilter, rangeLabel, oneRtt, onShowExcluded }) {
  const { nodes, probes, subscriptions, system, monitoring, go } = useApp();
  const { sites, error: sitesError } = useSites();
  const active = rows.filter(row => row.info.state !== 'removed');
  const count = state => rows.filter(row => row.info.state === state).length;
  const sum = key => active.reduce((total, row) => total + (row.entry?.summary?.[key] || 0), 0);
  const [sent, lost] = [sum('sent'), sum('lost')];
  const current = active.map(row => row.delay).filter(value => value != null);
  const failed = (system.sourceStatus || []).filter(item => item && item.ok === false);
  const sourceName = item => item.name || subscriptions.find(entry => entry.id === item.id)?.name || item.id;
  const chip = (key, label, value, tone) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(filter === key ? 'all' : key)}
    className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded px-1 py-0.5 hover:bg-accent', filter === key && 'bg-zinc-200 hover:bg-zinc-200')}>
    <span className="text-muted-foreground">{label}</span><span className={cn('font-semibold tabular-nums', value ? tone : 'text-muted-foreground')}>{value}</span></button>;
  return <section aria-label="状态" className="mb-2 divide-y rounded-md border bg-card text-xs">
    <div className={LINE}>
      <div className="-ml-1 flex flex-wrap items-center ">
        {chip('all', '总数', active.length, '')}
        {COUNTS.map(state => chip(state, STATE_LABELS[state], count(state), toneText(STATE_TONES[state])))}
        {count('removed') > 0 && chip('removed', STATE_LABELS.removed, count('removed'), '')}
        {system.excludedCount > 0 && <button type="button" onClick={onShowExcluded} className="whitespace-nowrap rounded px-1 py-0.5 text-muted-foreground hover:bg-accent">已排除 <span className="font-semibold tabular-nums text-foreground">{system.excludedCount}</span></button>}
      </div>
      <Meta label={oneRtt ? '平均 RTT' : '平均 HTTP 延迟'}>{current.length ? `${Math.round(current.reduce((a, b) => a + b, 0) / current.length)} ms` : '-'}</Meta>
      <Meta label={`${rangeLabel} 丢包`} className={lost ? 'text-red-700' : ''}>{sent ? `${((lost / sent) * 100).toFixed(2)}% (${lost}/${sent})` : '-'}</Meta>
      <CheckRound job={system.jobs?.health} lastCheck={lastCheckOf(nodes)} interval={Number(monitoring?.checkIntervalMinutes) || 5} stopped={system.isRunning === false} />
    </div>
    <div className={LINE}>
      <Group label="探针">{probes.map(probe => {
        const { online = 0, offline = 0, pending = 0 } = probe.summary || {};
        const bad = probe.enabled && !probe.online;
        return <Item key={probe.id} tone={!probe.enabled ? 'idle' : probe.online ? 'ok' : 'bad'} bad={bad} onClick={() => go('settings', 'probes')}
          title={[probe.remote, probe.lastSeen && `lastSeen ${formatTime(probe.lastSeen)}`, pending && `待检测 ${pending}`, probe.error].filter(Boolean).join('\n')}>
          {probe.name} <span className={bad ? '' : 'text-muted-foreground'}>{[REGION_NAMES[probe.region] || '未设地区', probe.version && `v${String(probe.version).replace(/^v/, '')}`].filter(Boolean).join(' ')}</span>{' '}
          {!probe.enabled ? '已停用' : <>{bad && `离线${probe.lastSeen ? ` ${ago(probe.lastSeen)}` : ''} `}{probe.monitor === false ? '不参与巡检' : <span className="font-mono tabular-nums" title="在线 / 离线节点数"><span className={bad ? '' : 'text-emerald-700'}>{online}</span>/<span className={offline ? 'text-red-700' : ''}>{offline}</span></span>}{probe.error && ` ${probe.error}`}</>}
        </Item>;
      })}</Group>
      <Group label="网站">{sitesError ? <span className="text-red-700">{sitesError}</span> : null}{sites.map(site => {
        const bad = site.enabled && site.online === false;
        return <Item key={site.id} tone={!site.enabled || site.online == null ? 'idle' : bad ? 'bad' : 'ok'} bad={bad} onClick={() => go('settings', 'sites')} title={[site.url, site.lastCheck && `lastCheck ${formatTime(site.lastCheck)}`].filter(Boolean).join('\n')}>
          {site.name} {!site.enabled ? '已停用' : site.online == null ? '待检测' : bad ? `离线${site.since ? ` ${ago(site.since)}` : ''} ${site.error || ''}` : <span className="font-mono tabular-nums">{site.ms ?? '-'} ms</span>}
        </Item>;
      })}</Group>
      <Group label="订阅">{failed.map(item => <Item key={item.id} tone="bad" bad onClick={() => go('subscriptions')} title={item.lastSuccessAt ? `上次成功 ${formatTime(item.lastSuccessAt)}` : undefined}>{sourceName(item)} 拉取失败 {item.error}</Item>)}</Group>
    </div>
  </section>;
}
