// Every node on one line, the ones with a problem first. A line opens into the full story.
import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, EyeOff, FlaskConical, Gauge, LoaderCircle, Search, Waypoints, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useApp } from '@/lib/app';
import { ago, speedWord } from '@/lib/explain';
import { api, mainDelay, PageHeader, readStored, regionFlag, Segmented, Select, writeStored } from '@/lib/shared';
import { Card, Dot, Empty } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { ExcludedNodesDialog } from './excluded-dialog';
import { fmtLoss, fmtMs, latencyTone, niceCeil, percentile, Sparkline } from './node-charts';
import { CheckProgress, dotTone, lastCheckOf, lastedText, toneText, useExplainedNodes, useIgnoreNodes, useNodeCheck } from './node-common';
import { NodeDetail } from './node-detail';

export { ewmaSeries } from './node-charts';

const RANGES = [['24', '1 天'], ['72', '3 天'], ['168', '7 天']];
const ALPHAS = [['0.5', '弱'], ['0.3', '中'], ['0.15', '强']];
const FILTERS = [['all', '全部'], ['problem', '有问题'], ['ok', '正常']];
// Columns of 详细数据, with the direction the first click sorts in.
const COLUMNS = [
  { key: 'last', label: '当前', first: 'asc' }, { key: 'loss', label: '丢包', first: 'desc' }, { key: 'sent', label: '次数', first: 'desc' },
  { key: 'avg', label: '平均', first: 'asc' }, { key: 'best', label: '最低', first: 'asc' }, { key: 'worst', label: '最高', first: 'asc' },
  { key: 'sd', label: '抖动', first: 'asc' }
];
const SPEED_TONES = { 快: 'text-emerald-700', 一般: 'text-amber-700', 慢: 'text-red-700' };
const NO_SORT = { key: '', dir: 'asc' };

const storedOption = (key, options, fallback) => { const value = readStored(key, ''); return options.some(([option]) => option === value) ? value : fallback; };
function storedSort() {
  try { const value = JSON.parse(readStored('nw-latency-sort', '')); return COLUMNS.some(column => column.key === value?.key) ? value : NO_SORT; } catch { return NO_SORT; }
}
const regionOf = status => status.node.region || status.media?.exit?.region || '';
const toggled = (set, id) => { const next = new Set(set); if (!next.delete(id)) next.add(id); return next; };
const rowId = id => `node-${id}`;

const decoded = text => { try { return decodeURIComponent(text); } catch { return text; } };

export function NodesPage({ section: rawSection }) {
  const section = decoded(rawSection || '');
  const { nodes, probes, activeProbe, chooseProbe, monitoring, system, selected, setSelected, reload, notify, go } = useApp();
  const explained = useExplainedNodes();
  const { check, job, running } = useNodeCheck();
  const { ignore, busy } = useIgnoreNodes();
  const [range, setRange] = useState(() => storedOption('nw-latency-range', RANGES, '168'));
  const [technical, setTechnical] = useState(() => readStored('nw-node-details', '0') === '1');
  const [smoothOn, setSmoothOn] = useState(() => readStored('nw-ewma', '0') === '1');
  const [alpha, setAlpha] = useState(() => storedOption('nw-ewma-alpha', ALPHAS, '0.3'));
  const [sort, setSort] = useState(storedSort);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [source, setSource] = useState('all');
  const [region, setRegion] = useState('all');
  const [extra, setExtra] = useState('all');
  const [expanded, setExpanded] = useState(() => new Set(section ? [section] : []));
  const [latency, setLatency] = useState(null);
  const [ignoredOpen, setIgnoredOpen] = useState(false);
  const probeId = activeProbe?.id || '';
  const oneRtt = monitoring?.unifiedDelay !== false;
  const smooth = technical && smoothOn;

  const finishedAt = system.jobs?.health?.finishedAt;
  useEffect(() => {
    let active = true;
    const load = () => api(`/api/nodes/latency?hours=${range}${probeId ? `&probe=${encodeURIComponent(probeId)}` : ''}`)
      .then(result => { if (active) setLatency(result); }).catch(error => { if (active) notify(error.message, true); });
    load();
    const timer = setInterval(load, 60000);
    return () => { active = false; clearInterval(timer); };
  }, [range, probeId, finishedAt]);
  // The address can name a node (#/nodes/<id>): open it and bring it into view.
  useEffect(() => {
    if (!section) return undefined;
    setExpanded(current => new Set(current).add(section));
    const timer = setTimeout(() => document.getElementById(rowId(section))?.scrollIntoView({ block: 'start' }), 50);
    return () => clearTimeout(timer);
  }, [section]);

  const store = (key, setter) => value => { setter(value); writeStored(key, typeof value === 'boolean' ? (value ? '1' : '0') : value); };
  const chooseRange = store('nw-latency-range', setRange);
  const chooseTechnical = store('nw-node-details', setTechnical);
  const chooseSmooth = store('nw-ewma', setSmoothOn);
  const chooseAlpha = store('nw-ewma-alpha', setAlpha);
  const saveSort = next => { setSort(next); writeStored('nw-latency-sort', JSON.stringify(next)); };
  // First click sorts, the second turns the order around, the third goes back to problems first.
  const clickSort = column => saveSort(sort.key !== column.key ? { key: column.key, dir: column.first }
    : sort.dir === column.first ? { key: column.key, dir: column.first === 'asc' ? 'desc' : 'asc' } : NO_SORT);

  const rows = useMemo(() => explained.map(item => {
    const entry = latency?.nodes?.[item.status.node.id];
    const stats = entry?.summary || {};
    return { ...item, entry, values: {
      last: item.status.online ? mainDelay(item.status, oneRtt) : null, loss: stats.sent ? stats.loss : null, sent: stats.sent || null,
      avg: stats.avg ?? null, best: stats.best ?? null, worst: stats.worst ?? null, sd: stats.sd ?? null
    } };
  }), [explained, latency, oneRtt]);
  const matchesFilter = (row, key) => key === 'all' || (key === 'problem' ? row.problem : row.info.state === 'ok');
  const matchesExtra = row => extra === 'all' || (extra === 'loss' ? row.values.loss > 0 : row.info.state === extra);
  const query = search.trim().toLowerCase();
  const shown = rows.filter(row => {
    const { node } = row.status;
    return matchesFilter(row, filter)
      && (!query || `${node.name} ${node.server} ${node.protocol} ${regionOf(row.status)}`.toLowerCase().includes(query))
      && (!technical || ((source === 'all' || node.subscription === source) && (region === 'all' || regionOf(row.status) === region) && matchesExtra(row)));
  });
  if (technical && sort.key) {
    const sign = sort.dir === 'asc' ? 1 : -1;
    shown.sort((a, b) => {
      const [x, y] = [a.values[sort.key], b.values[sort.key]];
      if (x == null || y == null) return (x == null) - (y == null);
      return (x - y) * sign;
    });
  }
  // One scale for every small graph so rows compare at a glance; outliers are clipped.
  const scaleMax = niceCeil(Math.max(50, Math.min(1500, (percentile(shown.map(row => row.values.avg), 0.9) || 100) * 1.3)));
  const chosen = rows.filter(row => selected.has(row.status.node.id)).map(row => row.status.node);
  const chosenIds = chosen.map(node => node.id);
  const allShown = shown.length > 0 && shown.every(row => selected.has(row.status.node.id));
  const selectShown = () => setSelected(current => {
    const next = new Set(current);
    shown.forEach(row => (allShown ? next.delete(row.status.node.id) : next.add(row.status.node.id)));
    return next;
  });
  const test = ids => { setSelected(new Set(ids)); go('test', 'selected'); };
  const clearFilters = () => { setSearch(''); setFilter('all'); setSource('all'); setRegion('all'); setExtra('all'); };

  const places = probes.filter(probe => probe.enabled);
  const lastCheck = lastCheckOf(nodes);
  const ignoredButton = system.excludedCount > 0 && <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setIgnoredOpen(true)}><EyeOff />已忽略的节点（{system.excludedCount}）</Button>;
  const dialog = <ExcludedNodesDialog open={ignoredOpen} onClose={() => setIgnoredOpen(false)} onRestored={reload} notify={notify} />;

  if (!nodes.length) return <>
    <PageHeader title="节点" />
    <Card><Empty icon={Waypoints} title="还没有节点" action={<Button onClick={() => go('subscriptions')}>去加订阅</Button>}>加好订阅，节点会自动出现在这里。</Empty></Card>
    <div className="mt-3">{ignoredButton}</div>{dialog}
  </>;

  return <>
    <PageHeader title="节点" description={lastCheck ? `最近检测：${ago(lastCheck)}` : '还没测过'}
      actions={<Button onClick={() => check()} disabled={running}>{running ? <LoaderCircle className="animate-spin" /> : <Gauge />}{running ? '检测中' : '立即检测'}</Button>} />
    {job && <div className="mb-4 rounded-xl border bg-card px-4 py-3 shadow-sm"><CheckProgress job={job} /></div>}

    <div className="mb-3 flex flex-wrap items-center gap-2">
      <Segmented value={filter} onChange={setFilter} options={FILTERS.map(([key, label]) => [key, `${label} ${rows.filter(row => matchesFilter(row, key)).length}`])} />
      <Segmented value={range} onChange={chooseRange} options={RANGES} />
      <div className="relative min-w-40 flex-1 lg:max-w-xs"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" value={search} onChange={event => setSearch(event.target.value)} placeholder="搜索节点" aria-label="搜索节点" /></div>
      {places.length > 1 && <label className="flex items-center gap-2 text-sm text-muted-foreground">从哪里看<Select className="min-w-32 text-foreground" value={probeId} onChange={chooseProbe} aria-label="从哪里看">{places.map(place => <option key={place.id} value={place.id}>{place.name}{place.online ? '' : '（断开了）'}</option>)}</Select></label>}
      <label className="flex h-9 cursor-pointer items-center gap-2 text-sm text-muted-foreground lg:ml-auto">详细数据<Switch checked={technical} onCheckedChange={chooseTechnical} aria-label="详细数据" /></label>
    </div>
    {technical && <TechnicalTools {...{ rows, nodes, range, source, setSource, region, setRegion, extra, setExtra, sort, saveSort, smoothOn, chooseSmooth, alpha, chooseAlpha, scaleMax, oneRtt }} />}

    <Card className={chosen.length ? 'mb-20' : ''}>
      <div className="flex items-center gap-3 border-b bg-muted/40 px-3 py-2 text-xs text-muted-foreground sm:px-4">
        <label className="flex shrink-0 cursor-pointer items-center gap-3"><input type="checkbox" className="size-4 accent-zinc-900" checked={allShown} disabled={!shown.length}
          ref={element => { if (element) element.indeterminate = !allShown && shown.some(row => selected.has(row.status.node.id)); }} onChange={selectShown} aria-label="全选" />全选</label>
        <span className="flex-1" />
        {technical ? <div className="hidden shrink-0 lg:flex">{COLUMNS.map(column => <button key={column.key} type="button" onClick={() => clickSort(column)}
          className={cn('inline-flex w-14 items-center justify-end gap-0.5 hover:text-foreground', sort.key === column.key && 'font-medium text-foreground')}>{column.label}{sort.key === column.key && (sort.dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}</button>)}</div>
          : <span className="hidden w-28 shrink-0 text-right sm:block">当前延迟</span>}
        <span className={cn('hidden shrink-0 sm:block', technical ? 'w-44' : 'w-64')}>最近 {RANGES.find(([key]) => key === range)[1]}</span>
        <span className="sm:hidden">最近 {RANGES.find(([key]) => key === range)[1]} · 当前延迟</span>
        <span className="hidden w-4 sm:block" />
      </div>
      {!shown.length && <Empty icon={Search} title={filter === 'problem' && !query ? '没有出问题的节点' : '没有符合条件的节点'} action={<Button variant="outline" onClick={clearFilters}>看全部节点</Button>} />}
      <div className="divide-y">{shown.map(row => {
        const { id } = row.status.node;
        return <NodeRow key={id} row={row} technical={technical} scaleMax={scaleMax} smooth={smooth} alpha={Number(alpha)} checked={selected.has(id)} open={expanded.has(id)}
          onSelect={() => setSelected(current => toggled(current, id))} onToggle={() => setExpanded(current => toggled(current, id))}>
          <NodeDetail status={row.status} info={row.info} range={range} smooth={smooth} alpha={Number(alpha)} technical={technical} oneRtt={oneRtt} running={running} busy={busy}
            onCheck={() => check([id])} onTest={() => test([id])} onIgnore={() => ignore([row.status.node])} />
        </NodeRow>;
      })}</div>
    </Card>
    {!chosen.length && ignoredButton && <div className="mt-3">{ignoredButton}</div>}
    {dialog}

    {chosen.length > 0 && <div role="toolbar" aria-label="选中的节点" className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 border-t bg-card px-3 py-2.5 shadow-lg lg:bottom-4 lg:left-52 lg:mx-auto lg:w-fit lg:rounded-xl lg:border">
      <div className="flex flex-wrap items-center justify-center gap-2 max-sm:[&_button:not(:last-child)_svg]:hidden">
        <span className="px-1 text-sm font-medium">选了 {chosen.length} 个</span>
        <Button onClick={() => check(chosenIds)} disabled={running}>{running ? <LoaderCircle className="animate-spin" /> : <Gauge />}检测选中</Button>
        <Button variant="outline" onClick={() => test(chosenIds)}><FlaskConical />去测试</Button>
        <Button variant="outline" onClick={() => ignore(chosen)} disabled={busy}><EyeOff /><span className="hidden sm:inline">不再检测</span><span className="sm:hidden">忽略</span></Button>
        <Button variant="ghost" size="icon" onClick={() => setSelected(new Set())} aria-label="取消选择"><X /></Button>
      </div>
    </div>}
  </>;
}

function NodeRow({ row, technical, scaleMax, smooth, alpha, checked, open, onSelect, onToggle, children }) {
  const { status, info, problem, entry, values } = row;
  const { node } = status;
  const graph = className => (entry ? <Sparkline avg={entry.avg} loss={entry.loss} scaleMax={scaleMax} smooth={smooth} alpha={alpha} className={className} /> : <div className={cn(className, 'rounded bg-muted/50')} />);
  const note = info.state === 'ok' ? '' : [info.label, problem && info.reason, problem && lastedText(info)].filter(Boolean).join(' · ');
  const latency = values.last == null ? <span className="text-muted-foreground">—</span>
    : <><span className="font-medium tabular-nums">{fmtMs(values.last)} ms</span><span className={cn('ml-1.5 inline-block w-7 text-left text-xs', SPEED_TONES[speedWord(values.last)])}>{speedWord(values.last)}</span></>;
  return <div id={rowId(node.id)} className="scroll-mt-4">
    <div onClick={onToggle} className={cn('flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/40 sm:px-4', open && 'bg-muted/30')}>
      <label className="-my-2 -ml-3 shrink-0 cursor-pointer py-4 pl-3 sm:-ml-4 sm:pl-4" onClick={event => event.stopPropagation()}><input type="checkbox" className="block size-4 accent-zinc-900" checked={checked} onChange={onSelect} aria-label={`选择 ${node.name}`} /></label>
      <button type="button" aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
        <Dot tone={dotTone(info.state)} />
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate text-sm font-medium', info.state === 'removed' && 'text-muted-foreground')} title={node.name}>{node.name}</span>
          {note && <span className={cn('block truncate text-xs', toneText(info.tone))} title={note}>{note}</span>}
          {technical && <span className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] tabular-nums text-muted-foreground lg:hidden">{COLUMNS.slice(1).map(({ key, label }) => <span key={key}>{label} {cell(key, values)}</span>)}</span>}
        </span>
      </button>
      {technical ? <div className="hidden shrink-0 text-right text-xs tabular-nums lg:flex">{COLUMNS.map(({ key }) => <span key={key}
        className={cn('w-14', key === 'last' || key === 'avg' ? latencyTone(values[key]) : key === 'loss' && values.loss > 0 ? 'font-medium text-red-700' : 'text-muted-foreground')}>{cell(key, values)}</span>)}</div> : null}
      <div className="w-14 shrink-0 sm:hidden">{graph('block h-6 w-full')}</div>
      <div className={cn('w-[5.75rem] shrink-0 whitespace-nowrap text-right text-sm sm:w-28', technical && 'lg:hidden', values.last == null && 'max-sm:hidden')}>{latency}</div>
      <div className={cn('hidden shrink-0 sm:block', technical ? 'w-44' : 'w-64')}>{graph('block h-8 w-full')}</div>
      <ChevronRight className={cn('hidden size-4 shrink-0 text-muted-foreground transition-transform sm:block', open && 'rotate-90')} />
    </div>
    {open && children}
  </div>;
}

const cell = (key, values) => (key === 'loss' ? fmtLoss(values.loss) : key === 'sent' ? values.sent ?? '-' : fmtMs(values[key]));

// Everything only a technical reader looks for: totals, more filters, sorting and smoothing.
function TechnicalTools({ rows, nodes, range, source, setSource, region, setRegion, extra, setExtra, sort, saveSort, smoothOn, chooseSmooth, alpha, chooseAlpha, scaleMax, oneRtt }) {
  const unique = values => Array.from(new Set(values.filter(Boolean))).sort();
  const active = rows.filter(row => !row.status.node.retired);
  const sum = key => active.reduce((total, row) => total + (row.entry?.summary?.[key] || 0), 0);
  const [sent, lost] = [sum('sent'), sum('lost')];
  const current = active.map(row => row.values.last).filter(value => value != null);
  const lossy = rows.filter(row => row.values.loss > 0).length;
  const sortOptions = COLUMNS.flatMap(({ key, label }) => [[`${key}:asc`, `${label}从低到高`], [`${key}:desc`, `${label}从高到低`]]);
  return <div className="mb-3 grid gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-sm">
    <div className="flex flex-wrap items-center gap-2">
      <Select className="min-w-28" value={source} onChange={setSource} aria-label="订阅"><option value="all">全部订阅</option>{unique(nodes.map(item => item.node.subscription)).map(name => <option key={name} value={name}>{name}</option>)}</Select>
      <Select className="min-w-28" value={region} onChange={setRegion} aria-label="地区"><option value="all">全部地区</option>{unique(nodes.map(regionOf)).map(code => <option key={code} value={code}>{regionFlag(code)} {code}</option>)}</Select>
      <Select className="min-w-28" value={extra} onChange={setExtra} aria-label="更多状态"><option value="all">更多状态</option><option value="loss">有丢包</option><option value="down">连不上</option><option value="blocked">可能被墙</option><option value="partial">有的地方连不上</option><option value="unstable">时好时坏</option><option value="pending">还没测</option><option value="removed">已不在订阅里</option></Select>
      <Select className="min-w-36 lg:hidden" value={sort.key ? `${sort.key}:${sort.dir}` : ''} onChange={value => { const [key, dir] = value.split(':'); saveSort(key ? { key, dir } : NO_SORT); }} aria-label="排序"><option value="">有问题的在前</option>{sortOptions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select>
      <label className="flex h-9 cursor-pointer items-center gap-2 px-1"><Switch checked={smoothOn} onCheckedChange={chooseSmooth} aria-label="平滑曲线" />平滑曲线<span className="text-xs text-muted-foreground">去掉偶尔的尖峰，看长期变化</span></label>
      {smoothOn && <Segmented size="sm" value={alpha} onChange={chooseAlpha} options={ALPHAS} />}
    </div>
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {current.length > 0 && <span>当前平均 {Math.round(current.reduce((a, b) => a + b, 0) / current.length)} ms</span>}
      {sent > 0 && <span>最近 {RANGES.find(([key]) => key === range)[1]}测了 {sent} 次，丢包 {((lost / sent) * 100).toFixed(lost && lost / sent < 0.1 ? 2 : 1)}%</span>}
      {lossy > 0 && <button type="button" className="underline decoration-dotted underline-offset-2 hover:text-foreground" onClick={() => setExtra('loss')}>{lossy} 个节点有丢包</button>}
      <span>小图满格 {scaleMax} ms，红色是丢包</span>
      <span>{oneRtt ? '延迟是一次来回的时间' : '延迟包含建立连接的时间'}</span>
    </div>
  </div>;
}
