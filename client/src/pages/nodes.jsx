// Home page: every node with all its numbers in one dense table, the failing ones first.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Columns3, EyeOff, FlaskConical, Gauge, LoaderCircle, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useApp } from '@/lib/app';
import { ago, STATE_LABELS } from '@/lib/explain';
import { api, formatTime, mainDelay, readStored, regionFlag, Segmented, Select, writeStored } from '@/lib/shared';
import { DataTable, Dot, NoData, Note, TD, TR } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { ExcludedNodesDialog } from './excluded-dialog';
import { fmtLoss, fmtMs, latencyTone, niceCeil, percentile, Sparkline } from './node-charts';
import { dotTone, probeViews, problemTexts, STATE_ORDER, toneText, useExcludeNodes, useExplainedNodes, useNodeCheck } from './node-common';
import { NodeDetail } from './node-detail';
import { StatusStrip } from './node-status';

const RANGES = [['24', '24h'], ['72', '3d'], ['168', '7d']];
const NO_SORT = { key: '', dir: 'asc' };
const HIDDEN_KEY = 'nw-node-columns-hidden';

const storedList = key => { try { const value = JSON.parse(readStored(key, '[]')); return Array.isArray(value) ? value : []; } catch { return []; } };
const storedSort = () => { try { const value = JSON.parse(readStored('nw-latency-sort', '')); return typeof value?.key === 'string' ? { key: value.key, dir: value.dir === 'desc' ? 'desc' : 'asc' } : NO_SORT; } catch { return NO_SORT; } };
const validAlpha = value => Number(value) >= 0.01 && Number(value) <= 1;
const storedAlpha = () => { const value = readStored('nw-ewma-alpha', '0.3'); return validAlpha(value) ? value : '0.3'; };
const regionOf = status => status.node.region || status.media?.exit?.region || '';
const toggled = (set, id) => { const next = new Set(set); if (!next.delete(id)) next.add(id); return next; };
const unique = values => [...new Set(values.filter(Boolean))].sort();
const rowId = id => `node-${id}`;
const decoded = text => { try { return decodeURIComponent(text); } catch { return text; } };
const uptimeOf = (row, key) => { const item = row.status.uptime?.[key]; return item?.totalChecks ? item.uptimePercentage : null; };
const uptimeTone = value => (value == null || value >= 99 ? '' : value >= 95 ? 'text-amber-700' : 'text-red-700');
const Clip = ({ children, title = children, className }) => <span title={title || undefined} className={cn('block truncate', className)}>{children || '-'}</span>;

// key, label, first: direction of the first click, value: what sorting compares, cell: what is shown.
// text columns are left aligned, the others are numbers.
function buildColumns({ probes, activeProbe, oneRtt, scaleMax, smooth, alpha }) {
  const number = (key, label, first, value, tone, format = fmtMs, title) => ({ key, label, first, value, title, cell: row => <span className={tone?.(value(row))}>{format(value(row))}</span> });
  const stat = (key, label, field, first, tone, format, title) => number(key, label, first, row => (row.entry?.summary?.sent ? row.entry.summary[field] ?? null : null), tone, format, title);
  const percent = value => (value == null ? '-' : `${value}%`);
  const lossTone = value => (value >= 5 ? 'font-medium text-red-700' : value >= 1 ? 'text-amber-700' : '');
  return [
    { key: 'name', label: '节点', text: true, first: 'asc', value: row => row.status.node.name },
    { key: 'state', label: '状态', text: true, first: 'asc', value: row => STATE_ORDER.indexOf(row.info.state), cell: row => <span className={cn('whitespace-nowrap', toneText(row.info.tone))}>{row.info.label}</span> },
    { key: 'protocol', label: '协议', text: true, first: 'asc', value: row => row.status.node.protocol || '', cell: row => row.status.node.protocol },
    ...probeViews({}, probes, null).map(({ probe }) => ({
      key: `probe:${probe.id}`, label: probe.name, first: 'asc', title: `${probe.name} 的${oneRtt ? ' RTT' : ' HTTP 延迟'}（ms）${probe.online ? '' : '；探针离线，为最后一次结果'}`,
      // Offline sorts after every delay, untested last.
      value: row => { const view = row.views.find(item => item.probe.id === probe.id); return view.online == null ? null : view.online ? mainDelay(view, oneRtt) ?? 1e8 : 1e9; },
      cell: row => {
        const view = row.views.find(item => item.probe.id === probe.id);
        const delay = view.online ? mainDelay(view, oneRtt) : null;
        const tone = !probe.online || row.info.state === 'removed' ? 'text-muted-foreground' : view.online === false ? 'font-medium text-red-700' : latencyTone(delay);
        return <span className={tone} title={`RTT ${fmtMs(view.rtt)} ms / HTTP ${fmtMs(view.responseTime)} ms\n${formatTime(view.lastCheck)}`}>{view.online == null ? '-' : view.online ? (delay == null ? '在线' : fmtMs(delay)) : '离线'}</span>;
      }
    })),
    number('last', 'RTT', 'asc', row => (row.status.online ? row.status.rtt ?? null : null), latencyTone, fmtMs, `当前 1-RTT 延迟（ms），探针 ${activeProbe?.name || '-'}`),
    number('http', 'HTTP', 'asc', row => (row.status.online ? row.status.responseTime ?? null : null), null, fmtMs, 'HTTP 延迟（ms，含建连）'),
    stat('loss', '丢包', 'loss', 'desc', lossTone, fmtLoss),
    { key: 'since', label: '离线时长 / 起始', text: true, first: 'asc', value: row => Date.parse(row.info.since) || null, cell: row => (row.info.since ? <span className="whitespace-nowrap font-mono tabular-nums"><span className="text-red-700">{ago(row.info.since)}</span> <span className="text-muted-foreground">{formatTime(row.info.since)}</span></span> : '-') },
    { key: 'error', label: '诊断 / 错误', text: true, first: 'asc', value: row => problemTexts(row.info).join(' · ') || null, cell: row => { const texts = problemTexts(row.info); return <Clip className={cn('w-64', toneText(row.info.tone))} title={texts.join('\n')}>{texts.join(' · ')}</Clip>; } },
    stat('avg', '平均', 'avg', 'asc', latencyTone), stat('best', '最低', 'best', 'asc'), stat('worst', '最高', 'worst', 'desc'),
    stat('sd', 'RTT σ', 'sd', 'desc', null, fmtMs, '延迟标准差（ms）'),
    stat('sent', '次数', 'sent', 'desc', null, value => value ?? '-', '所选时间段的检测次数'),
    { key: 'graph', label: `0–${scaleMax} ms`, text: true, title: `统一纵轴，满格 ${scaleMax} ms；红色为丢包${smooth ? `；EWMA α=${alpha}` : ''}`, menu: '延迟图',
      cell: row => <div className="w-40">{row.entry && <Sparkline avg={row.entry.avg} loss={row.entry.loss} scaleMax={scaleMax} smooth={smooth} alpha={alpha} className="block h-5 w-full" />}</div> },
    ...['24h', '7d', '30d'].map(key => number(`up${key}`, `${key} 在线率`, 'asc', row => uptimeOf(row, key), uptimeTone, percent)),
    number('fails', '连续失败', 'desc', row => row.status.consecutiveFailures ?? null, value => (value > 0 ? 'text-red-700' : 'text-muted-foreground'), value => value ?? '-'),
    { key: 'address', label: '地址:端口', text: true, first: 'asc', value: row => `${row.status.node.server}:${row.status.node.port}`, cell: row => <Clip className="max-w-52 font-mono">{`${row.status.node.server}:${row.status.node.port}`}</Clip> },
    { key: 'source', label: '订阅', text: true, first: 'asc', value: row => row.status.node.subscription || '', cell: row => <Clip className="max-w-28">{row.status.node.subscription}</Clip> },
    { key: 'checked', label: '上次检测', text: true, first: 'desc', value: row => Date.parse(row.status.lastCheck) || null, cell: row => <span className="whitespace-nowrap font-mono tabular-nums text-muted-foreground">{formatTime(row.status.lastCheck)}</span> }
  ];
}

const compare = (x, y) => (typeof x === 'string' ? x.localeCompare(y, 'zh-CN', { numeric: true }) : x - y);

export function NodesPage({ section: rawSection }) {
  const section = decoded(rawSection || '');
  const { nodes, probes, activeProbe, chooseProbe, monitoring, system, selected, setSelected, reload, notify, go } = useApp();
  const explained = useExplainedNodes();
  const { check, running } = useNodeCheck();
  const { exclude, busy } = useExcludeNodes();
  const [range, setRange] = useState(() => { const value = readStored('nw-latency-range', ''); return RANGES.some(([key]) => key === value) ? value : '168'; });
  const [smooth, setSmooth] = useState(() => readStored('nw-ewma', '0') === '1');
  const [alphaText, setAlphaText] = useState(storedAlpha);
  const [sort, setSort] = useState(storedSort);
  const [hidden, setHidden] = useState(() => new Set(storedList(HIDDEN_KEY)));
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [source, setSource] = useState('all');
  const [region, setRegion] = useState('all');
  const [protocol, setProtocol] = useState('all');
  const [expanded, setExpanded] = useState(() => new Set(section ? [section] : []));
  const [latency, setLatency] = useState(null);
  const [excludedOpen, setExcludedOpen] = useState(false);
  const [tableRef, tableWidth] = useWidth();
  const probeId = activeProbe?.id || '';
  const oneRtt = monitoring?.unifiedDelay !== false;
  const alpha = validAlpha(alphaText) ? Number(alphaText) : 0.3;
  const rangeLabel = RANGES.find(([key]) => key === range)[1];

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

  const chooseRange = value => { setRange(value); writeStored('nw-latency-range', value); };
  const chooseSmooth = value => { setSmooth(value); writeStored('nw-ewma', value ? '1' : '0'); };
  const chooseAlpha = value => { setAlphaText(value); if (validAlpha(value)) writeStored('nw-ewma-alpha', value); };
  const chooseHidden = next => { setHidden(next); writeStored(HIDDEN_KEY, JSON.stringify([...next])); };
  // First click sorts, the second turns the order around, the third goes back to failing nodes first.
  const clickSort = column => {
    const next = sort.key !== column.key ? { key: column.key, dir: column.first }
      : sort.dir === column.first ? { key: column.key, dir: column.first === 'asc' ? 'desc' : 'asc' } : NO_SORT;
    setSort(next);
    writeStored('nw-latency-sort', JSON.stringify(next));
  };

  const rows = useMemo(() => explained.map(item => ({
    ...item, entry: latency?.nodes?.[item.status.node.id], views: probeViews(item.status, probes, activeProbe),
    delay: item.status.online ? mainDelay(item.status, oneRtt) : null
  })), [explained, latency, probes, activeProbe, oneRtt]);
  const query = search.trim().toLowerCase();
  const matchesState = row => filter === 'all' || (filter === 'problem' ? row.problem : filter === 'loss' ? row.entry?.summary?.loss > 0 : row.info.state === filter);
  const filtered = rows.filter(row => {
    const { node } = row.status;
    const code = regionOf(row.status);
    return matchesState(row) && (source === 'all' || node.subscription === source) && (region === 'all' || code === region) && (protocol === 'all' || node.protocol === protocol)
      && (!query || `${node.name} ${node.server}:${node.port} ${node.protocol} ${code}`.toLowerCase().includes(query));
  });
  // One scale for every sparkline so rows compare at a glance; outliers are clipped.
  const scaleMax = niceCeil(Math.max(50, Math.min(1500, (percentile(filtered.map(row => row.entry?.summary?.avg), 0.9) || 100) * 1.3)));
  const columns = buildColumns({ probes, activeProbe, oneRtt, scaleMax, smooth, alpha });
  const sorting = columns.find(column => column.key === sort.key && column.value);
  const shown = !sorting ? filtered : [...filtered].sort((a, b) => {
    const [x, y] = [sorting.value(a), sorting.value(b)];
    if (x == null || y == null) return (x == null) - (y == null);
    return compare(x, y) * (sort.dir === 'asc' ? 1 : -1);
  });
  const visible = columns.slice(1).filter(column => !hidden.has(column.key));

  const chosen = rows.filter(row => selected.has(row.status.node.id)).map(row => row.status.node);
  const chosenIds = chosen.map(node => node.id);
  const allShown = shown.length > 0 && shown.every(row => selected.has(row.status.node.id));
  const selectShown = () => setSelected(current => {
    const next = new Set(current);
    shown.forEach(row => (allShown ? next.delete(row.status.node.id) : next.add(row.status.node.id)));
    return next;
  });
  const test = ids => { setSelected(new Set(ids)); go('test', 'selected'); };
  const filtering = query || [filter, source, region, protocol].some(value => value !== 'all');
  const clearFilters = () => { setSearch(''); setFilter('all'); setSource('all'); setRegion('all'); setProtocol('all'); };

  const sortable = column => (!column.value ? column.label
    : <button type="button" onClick={() => clickSort(column)} className={cn('inline-flex items-center gap-0.5 hover:text-foreground', sort.key === column.key && 'text-foreground')}>{column.label}{sort.key === column.key && (sort.dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}</button>);
  const head = [
    { label: <span className="flex items-center gap-2"><input type="checkbox" className="size-3.5 accent-zinc-900" checked={allShown} disabled={!shown.length}
      ref={element => { if (element) element.indeterminate = !allShown && shown.some(row => selected.has(row.status.node.id)); }} onChange={selectShown} aria-label="全选" />{sortable(columns[0])}<span className="font-normal">{filtering ? `${shown.length}/${rows.length}` : ''}</span></span> },
    ...visible.map(column => ({ label: sortable(column), title: column.title, className: column.text ? '' : 'text-right' }))
  ];
  const filterSelect = (label, value, onChange, options) => <Select className="w-[calc(50%-0.25rem)] sm:w-24" value={value} onChange={onChange} aria-label={label}><option value="all">{label}</option>{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</Select>;
  const same = list => unique(list).map(value => [value, value]);

  return <>
    <h1 className="sr-only">节点</h1>
    <StatusStrip rows={rows} filter={filter} setFilter={setFilter} rangeLabel={rangeLabel} oneRtt={oneRtt} onShowExcluded={() => setExcludedOpen(true)} />
    {!nodes.length ? <Note action={<Button size="sm" variant="outline" onClick={() => go('subscriptions')}>添加订阅</Button>}>没有节点。添加订阅或节点链接后自动开始巡检。</Note> : <>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs lg:gap-1.5">
        <div className="relative w-full sm:w-48"><Search className="absolute left-2.5 top-2 size-4 text-muted-foreground" /><Input className="pl-8" value={search} onChange={event => setSearch(event.target.value)} placeholder="名称 / 地址 / 协议 / 地区" aria-label="搜索节点" /></div>
        {filterSelect('订阅', source, setSource, same(nodes.map(item => item.node.subscription)))}
        {filterSelect('地区', region, setRegion, unique(nodes.map(regionOf)).map(code => [code, `${regionFlag(code)} ${code}`]))}
        {filterSelect('协议', protocol, setProtocol, same(nodes.map(item => item.node.protocol)))}
        {filterSelect('状态', filter, setFilter, [['problem', '全部异常'], ['loss', '有丢包'], ...Object.entries(STATE_LABELS)])}
        {filtering && <Button variant="ghost" size="icon" onClick={clearFilters} title="清除筛选" aria-label="清除筛选"><X /></Button>}
        <Segmented size="sm" value={range} onChange={chooseRange} options={RANGES} />
        <label className="flex items-center gap-1.5 text-muted-foreground" title="RTT、丢包、平均等统计取自该探针">探针<Select className="w-28 text-foreground" value={probeId} onChange={chooseProbe} aria-label="统计所用探针">{probes.filter(probe => probe.enabled || probe.id === probeId).map(probe => <option key={probe.id} value={probe.id}>{probe.name}{probe.online ? '' : '（离线）'}</option>)}</Select></label>
        <label className="flex cursor-pointer items-center gap-1.5 text-muted-foreground">EWMA<Switch checked={smooth} onCheckedChange={chooseSmooth} aria-label="EWMA" /></label>
        <label className="flex items-center gap-1 text-muted-foreground" title="EWMA 平滑系数，0.01–1，越小越平滑">α<Input type="number" min="0.01" max="1" step="0.05" className={cn('w-14 px-2 text-foreground', !validAlpha(alphaText) && 'border-red-500')} disabled={!smooth} value={alphaText} onChange={event => chooseAlpha(event.target.value)} onBlur={() => { if (!validAlpha(alphaText)) setAlphaText(storedAlpha()); }} aria-label="EWMA α" /></label>
        <ColumnMenu columns={columns.slice(1)} hidden={hidden} onChange={chooseHidden} />
        <Button size="sm" onClick={() => check()} disabled={running}>{running ? <LoaderCircle className="animate-spin" /> : <Gauge />}立即检测</Button>
        {chosen.length > 0 && <div role="toolbar" aria-label="选中的节点" className="flex flex-wrap items-center gap-1.5 rounded-md bg-zinc-200/70 px-2 py-0.5">
          <span className="font-medium">已选 {chosen.length}</span>
          <Button size="sm" variant="outline" onClick={() => check(chosenIds)} disabled={running} title={`探针：${activeProbe?.name || '-'}`}><Gauge />检测选中</Button>
          <Button size="sm" variant="outline" onClick={() => test(chosenIds)}><FlaskConical />深度测试</Button>
          <Button size="sm" variant="outline" onClick={() => exclude(chosen)} disabled={busy}><EyeOff />排除</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} aria-label="取消选择"><X /></Button>
        </div>}
      </div>
      <div ref={tableRef} className="overflow-hidden rounded-md border bg-card">
        {/* The table scrolls in its own box on large screens, so its header and scrollbar stay in reach. */}
        <DataTable head={head} minWidth={0} className="lg:max-h-[calc(100vh-1.5rem)] lg:overflow-y-auto [&>table>thead_th]:sticky [&>table>thead_th]:top-0 [&>table>thead_th]:z-20 [&>table>thead_th]:bg-zinc-100 [&>table>thead_th:first-child]:z-30">
          {shown.map(row => {
            const { node } = row.status;
            const open = expanded.has(node.id);
            const checked = selected.has(node.id);
            const shade = checked || open ? 'bg-zinc-100' : 'bg-card group-hover:bg-zinc-50';
            return <Fragment key={node.id}>
              <TR id={rowId(node.id)} className={cn('group cursor-pointer scroll-mt-8 hover:bg-zinc-50', (checked || open) && 'bg-zinc-100 hover:bg-zinc-100', row.info.state === 'removed' && 'text-muted-foreground')} onClick={() => { if (!window.getSelection()?.toString()) setExpanded(current => toggled(current, node.id)); }}>
                <TD first className={shade}><div className="flex items-center gap-2">
                  <label className="-my-1.5 -ml-3 cursor-pointer py-1.5 pl-3" onClick={event => event.stopPropagation()}><input type="checkbox" className="block size-3.5 accent-zinc-900" checked={checked} onChange={() => setSelected(current => toggled(current, node.id))} aria-label={`选择 ${node.name}`} /></label>
                  <Dot tone={dotTone(row.info.state)} title={row.info.label} />
                  <button type="button" aria-expanded={open} title={node.name} className="flex min-w-0 items-center gap-1 text-left font-medium"><span className="max-w-32 truncate sm:max-w-56">{node.name}</span><ChevronRight className={cn('size-3 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} /></button>
                </div></TD>
                {visible.map(column => <TD key={column.key} num={!column.text} className={column.key === 'graph' ? 'py-1' : ''}>{column.cell(row)}</TD>)}
              </TR>
              {open && <tr><td colSpan={visible.length + 1} className="p-0"><div className="sticky left-0" style={{ width: tableWidth || '100%' }}>
                <NodeDetail status={row.status} info={row.info} range={range} smooth={smooth} alpha={alpha} oneRtt={oneRtt} running={running} busy={busy}
                  onCheck={() => check([node.id])} onTest={() => test([node.id])} onExclude={() => exclude([node])} />
              </div></td></tr>}
            </Fragment>;
          })}
        </DataTable>
        {!shown.length && <NoData>没有符合筛选条件的节点 <button type="button" className="underline" onClick={clearFilters}>清除筛选</button></NoData>}
      </div>
    </>}
    <ExcludedNodesDialog open={excludedOpen} onClose={() => setExcludedOpen(false)} onRestored={reload} notify={notify} />
  </>;
}

// Visible width of the table box, for the details of an open row; excludes a vertical scrollbar.
function useWidth() {
  const [element, setElement] = useState(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!element) return undefined;
    const box = element.firstElementChild;
    const observer = new ResizeObserver(() => setWidth(box.clientWidth));
    observer.observe(box);
    return () => observer.disconnect();
  }, [element]);
  return [setElement, width];
}

function ColumnMenu({ columns, hidden, onChange }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = event => { if (event.type === 'keydown' ? event.key === 'Escape' : !box.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  const count = columns.filter(column => hidden.has(column.key)).length;
  return <div ref={box} className="relative">
    <Button size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}><Columns3 />列{count > 0 && ` −${count}`}</Button>
    {open && <div role="group" aria-label="显示的列" className="z-40 rounded-md border bg-popover p-2 shadow-lg max-sm:fixed max-sm:inset-x-3 max-sm:bottom-20 sm:absolute sm:right-0 sm:top-full sm:mt-1 sm:w-72">
      <div className="grid grid-cols-2 gap-x-3">{columns.map(column => <label key={column.key} className="flex min-w-0 cursor-pointer items-center gap-2 rounded px-1 py-1 hover:bg-accent"><input type="checkbox" className="size-3.5 shrink-0 accent-zinc-900" checked={!hidden.has(column.key)} onChange={() => onChange(toggled(hidden, column.key))} /><span className="truncate">{column.menu || column.label}</span></label>)}</div>
      <Button size="sm" variant="ghost" className="mt-1" disabled={!count} onClick={() => onChange(new Set())}>全部显示</Button>
    </div>}
  </div>;
}
