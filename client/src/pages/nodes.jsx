// Main page: per-node latency and loss over the last 24 h / 3 d / 7 d, smokeping style.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, EyeOff, Gauge, LoaderCircle, Search, Zap } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tooltip } from '@/components/ui/tooltip';
import { api, formatTime, mainDelay, PageHeader, readStored, regionFlag, Segmented, Select, writeStored } from '@/lib/shared';

const RANGES = [['24', '24 小时'], ['72', '3 天'], ['168', '7 天']];
const ALPHAS = [['0.5', '弱'], ['0.3', '中'], ['0.15', '强']];

// Exponentially weighted moving average; gaps (no data) stay gaps and do not reset the average.
export function ewmaSeries(values, alpha) {
  let state = null;
  return values.map(value => {
    if (value == null) return null;
    state = state == null ? value : alpha * value + (1 - alpha) * state;
    return state;
  });
}

const fmtMs = value => (value == null ? '-' : value < 10 ? value.toFixed(1) : String(Math.round(value)));
const fmtLoss = value => (value == null ? '-' : value === 0 ? '0%' : `${value < 10 && !Number.isInteger(value) ? value.toFixed(1) : Math.round(value)}%`);

function latencyTone(value) {
  if (value == null) return 'text-muted-foreground';
  if (value < 80) return 'text-emerald-700';
  if (value < 150) return 'text-lime-700';
  if (value < 250) return 'text-amber-700';
  if (value < 400) return 'text-orange-700';
  return 'text-red-700';
}

function lossClass(value) {
  if (value == null) return 'text-muted-foreground';
  if (value === 0) return 'text-muted-foreground';
  if (value < 5) return 'bg-red-50 text-red-700 ring-1 ring-inset ring-red-200';
  if (value < 20) return 'bg-red-100 text-red-800 ring-1 ring-inset ring-red-300';
  return 'bg-red-600 text-white';
}

// Smokeping's idea: the delay mark is coloured by the loss in that interval.
const LOSS_COLORS = [[0, '#059669', '0%'], [10, '#ca8a04', '≤10%'], [30, '#ea580c', '≤30%'], [101, '#dc2626', '>30%']];
const lossColor = loss => (loss ? LOSS_COLORS.find(([limit]) => loss <= limit)?.[1] || '#dc2626' : LOSS_COLORS[0][1]);

function niceCeil(value) {
  if (!(value > 0)) return 10;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(item => item * power >= value);
  return step * power;
}

function percentile(values, p) {
  const list = values.filter(value => value != null).sort((a, b) => a - b);
  if (!list.length) return null;
  return list[Math.min(list.length - 1, Math.floor(p * (list.length - 1)))];
}

// Inline graph of one row: bars (or the EWMA curve) on a scale shared by all rows, loss in red.
function Sparkline({ avg, loss, scaleMax, smooth, alpha }) {
  const n = avg.length;
  const H = 32;
  const height = value => Math.max(1.2, Math.min(1, value / scaleMax) * (H - 3));
  const paths = useMemo(() => {
    let lossPath = '';
    let heavy = '';
    for (let i = 0; i < n; i += 1) {
      const value = loss[i];
      if (!value) continue;
      if (value >= 50) heavy += `M${i} 0h1V${H}h-1Z`;
      else lossPath += `M${i} ${H * 0.25}h1V${H}h-1Z`;
    }
    if (!smooth) {
      let bars = '';
      for (let i = 0; i < n; i += 1) {
        const value = avg[i];
        if (value == null) continue;
        bars += `M${i + 0.12} ${H}V${(H - height(value)).toFixed(2)}h0.76V${H}Z`;
      }
      return { lossPath, heavy, bars, line: '', area: '' };
    }
    const values = ewmaSeries(avg, alpha);
    let line = '';
    let area = '';
    let run = [];
    const flush = () => {
      if (!run.length) return;
      if (run.length === 1) run.push([run[0][0] + 0.5, run[0][1]]);
      line += `M${run.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}`;
      area += `M${run[0][0].toFixed(2)} ${H}L${run.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}L${run.at(-1)[0].toFixed(2)} ${H}Z`;
      run = [];
    };
    values.forEach((value, i) => {
      if (value == null) flush();
      else run.push([i + 0.5, H - height(value)]);
    });
    flush();
    return { lossPath, heavy, bars: '', line, area };
  }, [avg, loss, scaleMax, smooth, alpha]);
  return <svg viewBox={`0 0 ${n} ${H}`} preserveAspectRatio="none" className="block h-8 w-full" aria-hidden="true">
    <line x1="0" y1={H - 0.5} x2={n} y2={H - 0.5} stroke="#e4e4e7" strokeWidth="1" vectorEffect="non-scaling-stroke" />
    {paths.lossPath && <path d={paths.lossPath} fill="#f87171" opacity="0.75" />}
    {paths.heavy && <path d={paths.heavy} fill="#dc2626" />}
    {paths.bars && <path d={paths.bars} fill="#10b981" />}
    {paths.area && <path d={paths.area} fill="#10b981" opacity="0.22" />}
    {paths.line && <path d={paths.line} fill="none" stroke="#059669" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
  </svg>;
}

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

const two = value => String(value).padStart(2, '0');
const clock = time => { const d = new Date(time); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
const dayLabel = time => { const d = new Date(time); return `${two(d.getMonth() + 1)}/${two(d.getDate())}`; };

// Full chart of one node: min–max smoke, mean ± σ, mean (or EWMA) coloured by loss, hover details.
function DetailChart({ data, smooth, alpha, oneRtt }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const { series, start, step } = data;
  const n = series.length;
  const ewma = useMemo(() => ewmaSeries(series.map(item => item?.avg ?? null), alpha), [series, alpha]);
  const yMax = useMemo(() => {
    const tops = series.filter(item => item?.avg != null).map(item => Math.max(item.avg + (item.sd || 0), item.max ?? 0));
    return niceCeil((percentile(tops, 0.97) || 50) * 1.08);
  }, [series]);
  const H = 240;
  const M = { left: 48, right: 12, top: 10, bottom: 26 };
  const plotW = Math.max(10, width - M.left - M.right);
  const plotH = H - M.top - M.bottom;
  const bw = plotW / n;
  const X = i => M.left + i * bw;
  const Y = value => M.top + plotH - Math.min(1, Math.max(0, value / yMax)) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => Math.round(yMax * f));
  const span = n * step;
  const labels = useMemo(() => {
    const out = [];
    const end = start + span;
    if (span > 36 * 3600000) {
      const d = new Date(start); d.setHours(24, 0, 0, 0);
      for (let t = d.getTime(); t < end; t += 86400000) out.push({ t, text: dayLabel(t) });
    } else {
      const every = span > 12 * 3600000 ? 4 : 2;
      const d = new Date(start); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1);
      for (let t = d.getTime(); t < end; t += 3600000) if (new Date(t).getHours() % every === 0) out.push({ t, text: new Date(t).getHours() === 0 ? dayLabel(t) : clock(t) });
    }
    return out;
  }, [start, span]);
  const move = event => {
    const rect = event.currentTarget.getBoundingClientRect();
    const index = Math.floor((event.clientX - rect.left - M.left) / bw);
    setHover(index >= 0 && index < n ? index : null);
  };
  const shapes = useMemo(() => {
    if (!width) return null;
    let smoke = '';
    let sigma = '';
    const lossCols = [];
    const w = Math.max(0.6, bw).toFixed(2);
    series.forEach((item, i) => {
      if (!item) return;
      const x = X(i).toFixed(1);
      const lost = item.total - item.ok;
      if (lost) lossCols.push({ x: X(i), loss: (lost / item.total) * 100 });
      if (item.avg == null) return;
      if (item.min != null && item.max != null) smoke += `M${x} ${Y(item.max).toFixed(1)}h${w}V${Y(item.min).toFixed(1)}h-${w}Z`;
      if (item.sd) sigma += `M${x} ${Y(item.avg + item.sd).toFixed(1)}h${w}V${Y(Math.max(0, item.avg - item.sd)).toFixed(1)}h-${w}Z`;
    });
    // A polyline through the bucket centres, broken where a bucket has no delay.
    const polyline = values => {
      let d = '';
      let run = [];
      const flush = () => {
        if (run.length > 1) d += `M${run.join('L')}`;
        else if (run.length === 1) { const [x, y] = run[0].split(' ').map(Number); d += `M${(x - bw / 2).toFixed(1)} ${y}h${Math.max(1.5, bw).toFixed(1)}`; }
        run = [];
      };
      values.forEach((value, i) => { if (value == null) flush(); else run.push(`${(X(i) + bw / 2).toFixed(1)} ${Y(value).toFixed(1)}`); });
      flush();
      return d;
    };
    return { smoke, sigma, lossCols, raw: polyline(series.map(item => item?.avg ?? null)), smooth: polyline(ewma) };
  }, [series, ewma, width, yMax]);
  const item = hover != null ? series[hover] : null;
  const tipLeft = hover != null ? Math.min(Math.max(X(hover) + bw / 2 - 90, 0), Math.max(0, width - 180)) : 0;
  return <div ref={ref} className="relative select-none">
    {width > 0 && shapes && <svg width={width} height={H} onMouseMove={move} onMouseLeave={() => setHover(null)} className="block">
      {ticks.map(value => <g key={value}>
        <line x1={M.left} x2={width - M.right} y1={Y(value)} y2={Y(value)} stroke={value ? '#f1f1f3' : '#d4d4d8'} />
        <text x={M.left - 8} y={Y(value) + 4} textAnchor="end" fontSize="11" fill="#71717a">{value}</text>
      </g>)}
      <text x={12} y={M.top + plotH / 2} transform={`rotate(-90 12 ${M.top + plotH / 2})`} textAnchor="middle" fontSize="11" fill="#a1a1aa">ms</text>
      {labels.map(({ t, text }) => { const x = M.left + ((t - start) / span) * plotW; return <g key={t}>
        <line x1={x} x2={x} y1={M.top} y2={M.top + plotH} stroke="#f1f1f3" />
        <text x={x} y={H - 8} textAnchor="middle" fontSize="11" fill="#71717a">{text}</text>
      </g>; })}
      {shapes.lossCols.map(({ x, loss }) => <rect key={x} x={x} y={M.top} width={Math.max(1, bw)} height={plotH} fill="#ef4444" opacity={loss >= 100 ? 0.22 : 0.04 + 0.1 * (loss / 100)} />)}
      <path d={shapes.smoke} fill="#10b981" opacity="0.12" />
      <path d={shapes.sigma} fill="#10b981" opacity="0.2" />
      <path d={shapes.raw} fill="none" stroke={smooth ? '#10b981' : '#059669'} strokeOpacity={smooth ? 0.45 : 1} strokeWidth={smooth ? 1 : 1.5} strokeLinejoin="round" />
      {smooth && <path d={shapes.smooth} fill="none" stroke="#065f46" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" />}
      {shapes.lossCols.map(({ x, loss }) => <rect key={`m${x}`} x={x} y={M.top + plotH - 4} width={Math.max(1, bw)} height={4} fill={lossColor(loss)} />)}
      {hover != null && <line x1={X(hover) + bw / 2} x2={X(hover) + bw / 2} y1={M.top} y2={M.top + plotH} stroke="#18181b" strokeOpacity="0.35" strokeDasharray="3 3" />}
    </svg>}
    {hover != null && <div className="pointer-events-none absolute top-1 z-10 w-[180px] rounded-md border bg-popover px-3 py-2 text-xs shadow-md" style={{ left: tipLeft }}>
      <div className="mb-1 font-medium">{dayLabel(start + hover * step)} {clock(start + hover * step)}–{clock(start + (hover + 1) * step)}</div>
      {!item ? <div className="text-muted-foreground">无检测数据</div> : <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 tabular-nums">
        <span className="text-muted-foreground">平均</span><span className={latencyTone(item.avg)}>{fmtMs(item.avg)} ms</span>
        {smooth && <><span className="text-muted-foreground">EWMA</span><span>{fmtMs(ewma[hover])} ms</span></>}
        <span className="text-muted-foreground">最低 / 最高</span><span>{fmtMs(item.min)} / {fmtMs(item.max)} ms</span>
        <span className="text-muted-foreground">抖动 σ</span><span>{fmtMs(item.sd)} ms</span>
        <span className="text-muted-foreground">丢包</span><span className={item.total - item.ok ? 'text-red-700' : ''}>{item.total - item.ok}/{item.total}（{Math.round(((item.total - item.ok) / item.total) * 100)}%）</span>
      </div>}
    </div>}
    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 pl-12 text-[11px] text-muted-foreground">
      <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-3 rounded bg-emerald-600" />平均</span>
      {smooth && <span className="inline-flex items-center gap-1.5"><span className="h-[3px] w-3 rounded bg-emerald-800" />EWMA</span>}
      <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-3 rounded-sm bg-emerald-500/40" />平均 ± σ</span>
      <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-3 rounded-sm bg-emerald-500/20" />最低–最高</span>
      <span className="inline-flex items-center gap-1.5">丢包：{LOSS_COLORS.map(([limit, color, text]) => <span key={limit} className="inline-flex items-center gap-1"><span className="h-1 w-3 rounded" style={{ background: color }} />{text}</span>)}</span>
      <span>{oneRtt ? '1-RTT 延迟' : 'HTTP 延迟（含建连）'}</span>
    </div>
  </div>;
}

function NodeDetail({ status, probeId, range, smooth, alpha, oneRtt }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = () => api(`/api/nodes/${encodeURIComponent(status.node.id)}/latency?hours=${range}${probeId ? `&probe=${encodeURIComponent(probeId)}` : ''}`)
      .then(result => { if (active) { setData(result); setError(''); } })
      .catch(err => { if (active) setError(err.message); });
    load();
    const timer = setInterval(load, 60000);
    return () => { active = false; clearInterval(timer); };
  }, [status.node.id, probeId, range]);
  const node = status.node;
  const diagnosis = status.blocked ? [status.blocked.summary, status.blocked.detail].join(' · ') : status.online === false ? [status.diagnosis?.summary || status.error, status.diagnosis?.detail].filter(Boolean).join(' · ') : '';
  return <div className="grid gap-3 px-4 py-4 sm:px-6">
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span className="font-mono">{node.server}:{node.port}</span>
      <span>{String(node.protocol || '').toUpperCase()}</span>
      {node.subscription && <span>来源：{node.subscription}</span>}
      {status.uptime?.['30d']?.totalChecks ? <span>30 天在线率 {status.uptime['30d'].uptimePercentage}%</span> : null}
      {status.lastCheck && <span>最近检测 {formatTime(status.lastCheck)}</span>}
      {diagnosis && <span className="text-red-700">{diagnosis}</span>}
    </div>
    {error ? <div className="py-10 text-center text-sm text-red-700">{error}</div>
      : !data ? <div className="flex h-[240px] items-center justify-center"><LoaderCircle className="size-5 animate-spin text-muted-foreground" /></div>
        : data.summary.sent === 0 ? <div className="flex h-[120px] items-center justify-center text-sm text-muted-foreground">这段时间还没有检测数据</div>
          : <DetailChart data={data} smooth={smooth} alpha={alpha} oneRtt={oneRtt} />}
  </div>;
}

function statusTip(status) {
  if (status.node.retired) return '订阅更新后已不包含这个节点，不再检测；显示的是最后一次结果。';
  if (status.online == null) return '待检测';
  if (status.blocked && status.online) return `在线\n${status.blocked.summary}`;
  if (status.online) return `在线${status.flapping ? '\n频繁掉线，已暂停该节点的告警' : ''}`;
  return [
    '离线',
    status.blocked?.summary || status.diagnosis?.summary || status.error,
    status.blocked?.detail || status.diagnosis?.detail,
    status.outageStart || status.downSince ? `${formatTime(status.outageStart || status.downSince)} 起离线` : '',
    status.consecutiveFailures > 1 ? `连续失败 ${status.consecutiveFailures} 次` : ''
  ].filter(Boolean).join('\n');
}

function StatusDot({ status }) {
  const tone = status.node.retired ? 'bg-zinc-300' : status.online == null ? 'bg-zinc-300' : status.online ? (status.flapping ? 'bg-amber-500' : 'bg-emerald-500') : 'bg-red-500';
  return <Tooltip content={statusTip(status)}><span className={`inline-block size-2 shrink-0 rounded-full ${tone} ${status.online === false && !status.node.retired ? 'ring-4 ring-red-500/15' : ''}`} /></Tooltip>;
}

// Column definitions: key, label, hidden-below class, value for sorting, first sort direction.
const COLUMNS = [
  { key: 'loss', label: '丢包', className: '', first: 'desc' },
  { key: 'sent', label: '次数', className: 'hidden xl:table-cell', first: 'desc' },
  { key: 'last', label: '当前', className: 'hidden sm:table-cell', first: 'asc' },
  { key: 'avg', label: '平均', className: 'hidden sm:table-cell', first: 'asc' },
  { key: 'best', label: '最低', className: 'hidden lg:table-cell', first: 'asc' },
  { key: 'worst', label: '最高', className: 'hidden lg:table-cell', first: 'asc' },
  { key: 'sd', label: '抖动', className: 'hidden md:table-cell', first: 'asc' }
];

function SortHeader({ column, sort, onSort, className = '' }) {
  const active = sort.key === column.key;
  return <th className={`whitespace-nowrap px-2 py-2.5 text-right font-medium ${column.className} ${className}`}>
    <button type="button" onClick={() => onSort(column)} className={`inline-flex items-center gap-0.5 hover:text-foreground ${active ? 'text-foreground' : ''}`}>
      {column.label}{active ? (sort.dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />) : null}
    </button>
  </th>;
}

export function LatencyPage({
  nodes, summary, probes, activeProbe, onProbeChange, oneRtt, interval, selected, setSelected,
  busy, healthJob, onHealthCheck, onExclude, onBatchExclude, onDeepTest, excludedCount, onShowExcluded, lastCheck, notify
}) {
  const [range, setRange] = useState(() => (RANGES.some(([key]) => key === readStored('nw-latency-range', '')) ? readStored('nw-latency-range', '') : '168'));
  const [smooth, setSmooth] = useState(() => readStored('nw-ewma', '0') === '1');
  const [alpha, setAlpha] = useState(() => (ALPHAS.some(([key]) => key === readStored('nw-ewma-alpha', '')) ? readStored('nw-ewma-alpha', '') : '0.3'));
  const [sort, setSort] = useState(() => { try { return JSON.parse(readStored('nw-latency-sort', '')) || { key: '', dir: 'asc' }; } catch { return { key: '', dir: 'asc' }; } });
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [regionFilter, setRegionFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [expanded, setExpanded] = useState(() => new Set());
  const [latency, setLatency] = useState(null);
  const probeId = activeProbe?.id || '';
  const healthRunning = healthJob?.status === 'running';

  const loadLatency = () => api(`/api/nodes/latency?hours=${range}${probeId ? `&probe=${encodeURIComponent(probeId)}` : ''}`)
    .then(setLatency).catch(error => notify(error.message, true));
  useEffect(() => {
    loadLatency();
    const timer = setInterval(loadLatency, 60000);
    return () => clearInterval(timer);
  }, [range, probeId]);
  useEffect(() => { if (healthJob?.finishedAt) loadLatency(); }, [healthJob?.finishedAt]);

  const chooseRange = value => { setRange(value); writeStored('nw-latency-range', value); };
  const chooseSmooth = value => { setSmooth(value); writeStored('nw-ewma', value ? '1' : '0'); };
  const chooseAlpha = value => { setAlpha(value); writeStored('nw-ewma-alpha', value); };
  const onSort = column => {
    const next = sort.key !== column.key ? { key: column.key, dir: column.first } : sort.dir === column.first ? { key: column.key, dir: column.first === 'asc' ? 'desc' : 'asc' } : { key: '', dir: 'asc' };
    setSort(next);
    writeStored('nw-latency-sort', JSON.stringify(next));
  };
  const toggleExpanded = id => setExpanded(current => { const next = new Set(current); next.has(id) ? next.delete(id) : next.add(id); return next; });

  const sources = useMemo(() => Array.from(new Set(nodes.map(item => item.node.subscription).filter(Boolean))).sort(), [nodes]);
  const regions = useMemo(() => Array.from(new Set(nodes.map(item => item.node.region || item.media?.exit?.region).filter(Boolean))).sort(), [nodes]);
  const rows = useMemo(() => nodes.map(status => {
    const entry = latency?.nodes?.[status.node.id];
    const stats = entry?.summary || {};
    return {
      status, entry,
      values: {
        loss: stats.sent ? stats.loss : null, sent: stats.sent || null,
        last: status.online ? mainDelay(status, oneRtt) : null,
        avg: stats.avg ?? null, best: stats.best ?? null, worst: stats.worst ?? null, sd: stats.sd ?? null
      }
    };
  }), [nodes, latency, oneRtt]);
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = rows.filter(({ status, values }) => {
      const region = status.node.region || status.media?.exit?.region || '';
      return (!query || `${status.node.name} ${status.node.server} ${status.node.protocol} ${region}`.toLowerCase().includes(query))
        && (sourceFilter === 'all' || status.node.subscription === sourceFilter)
        && (regionFilter === 'all' || region === regionFilter)
        && (statusFilter === 'all'
          || (statusFilter === 'retired' && status.node.retired)
          || (statusFilter === 'loss' && values.loss > 0)
          || (!status.node.retired && ((statusFilter === 'online' && status.online === true)
            || (statusFilter === 'offline' && status.online === false)
            || (statusFilter === 'pending' && status.online == null))));
    });
    if (!sort.key) return list;
    const sign = sort.dir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const va = a.values[sort.key];
      const vb = b.values[sort.key];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return (va - vb) * sign;
    });
  }, [rows, search, sourceFilter, regionFilter, statusFilter, sort]);
  // One scale for every inline graph so rows compare at a glance; outliers are clipped.
  const scaleMax = useMemo(() => niceCeil(Math.max(50, Math.min(1500, (percentile(filtered.map(row => row.values.avg), 0.9) || 100) * 1.3))), [filtered]);

  const active = rows.filter(row => !row.status.node.retired);
  const sent = active.reduce((sum, row) => sum + (row.entry?.summary?.sent || 0), 0);
  const lost = active.reduce((sum, row) => sum + (row.entry?.summary?.lost || 0), 0);
  const current = active.map(row => row.values.last).filter(value => value != null);
  const lossNodes = rows.filter(row => row.values.loss > 0).length;
  const allSelected = filtered.length > 0 && filtered.every(row => selected.has(row.status.node.id));
  const someSelected = !allSelected && filtered.some(row => selected.has(row.status.node.id));
  const selectAll = () => setSelected(currentSet => {
    const next = new Set(currentSet);
    for (const row of filtered) { if (allSelected) next.delete(row.status.node.id); else next.add(row.status.node.id); }
    return next;
  });
  const select = id => setSelected(currentSet => { const next = new Set(currentSet); next.has(id) ? next.delete(id) : next.add(id); return next; });
  const rangeLabel = RANGES.find(([key]) => key === range)?.[1];
  const colCount = 4 + COLUMNS.length;

  return <>
    <PageHeader title="延迟监控" description={`${summary.total} 个节点${summary.retired ? `，另有 ${summary.retired} 个已不在订阅中` : ''} · 每 ${interval} 分钟检测一次 · 最近检测 ${formatTime(lastCheck)}`} actions={<>
      {selected.size > 0 && <Button variant="outline" className="text-red-700 hover:text-red-800" onClick={onBatchExclude} disabled={Boolean(busy)}><EyeOff />排除选中（{selected.size}）</Button>}
      {selected.size > 0 && <Button variant="outline" onClick={onDeepTest}><Zap />深度测试选中（{selected.size}）</Button>}
      <Button onClick={onHealthCheck} disabled={Boolean(busy) || healthRunning}>{busy === 'health' || healthRunning ? <LoaderCircle className="animate-spin" /> : <Gauge />}{selected.size > 0 ? `检测选中的 ${selected.size} 个` : '立即检测'}</Button>
    </>} />

    <section className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat label="在线" value={<>{summary.online}<span className="text-base font-normal text-muted-foreground"> / {summary.total}</span></>} detail={summary.pending ? `${summary.pending} 个待检测` : summary.total ? `${Math.round(summary.online / summary.total * 100)}% 可用` : '-'} tone="text-emerald-700" />
      <Stat label="离线" value={summary.offline} detail="最近一轮检测" tone={summary.offline ? 'text-red-700' : ''} />
      <Stat label="当前平均延迟" value={current.length ? <>{Math.round(current.reduce((a, b) => a + b, 0) / current.length)}<span className="text-base font-normal text-muted-foreground"> ms</span></> : '-'} detail={oneRtt ? '1-RTT 延迟' : 'HTTP 延迟（含建连）'} />
      <Stat label={`${rangeLabel}丢包率`} value={sent ? `${((lost / sent) * 100).toFixed(lost && lost / sent < 0.1 ? 2 : 1)}%` : '-'} detail={lossNodes ? <button type="button" className="underline decoration-dotted underline-offset-2 hover:text-foreground" onClick={() => setStatusFilter('loss')}>{lossNodes} 个节点有丢包</button> : `${sent} 次检测`} tone={lost ? 'text-red-700' : ''} />
    </section>

    {healthRunning && <div className="mb-5 rounded-lg border bg-card p-4 shadow-sm"><div className="flex items-center justify-between text-sm"><span className="flex min-w-0 items-center gap-2"><LoaderCircle className="size-4 shrink-0 animate-spin" /><span className="truncate">正在检测节点延迟与连通性</span></span><span className="ml-4 shrink-0 font-mono text-xs">{healthJob.completed}/{healthJob.total}</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-200"><div className="h-full bg-zinc-800 transition-all" style={{ width: `${healthJob.total ? healthJob.completed / healthJob.total * 100 : 0}%` }} /></div></div>}

    <div className="mb-3 flex flex-wrap items-center gap-2">
      {probes.filter(item => item.enabled).length > 1 && <Select aria-label="探针" className="min-w-36" value={probeId} onChange={value => { onProbeChange(value); setSelected(new Set()); }}>{probes.filter(item => item.enabled).map(item => <option key={item.id} value={item.id}>{item.name}{!item.online ? '（离线）' : ''}</option>)}</Select>}
      <div className="relative min-w-48 flex-1 sm:max-w-xs"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" value={search} onChange={e => setSearch(e.target.value)} placeholder="搜索节点、地址、地区" /></div>
      <Select className="min-w-28" value={sourceFilter} onChange={setSourceFilter} aria-label="来源"><option value="all">全部来源</option>{sources.map(source => <option key={source}>{source}</option>)}</Select>
      <Select className="min-w-24" value={regionFilter} onChange={setRegionFilter} aria-label="地区"><option value="all">全部地区</option>{regions.map(code => <option key={code} value={code}>{regionFlag(code)} {code}</option>)}</Select>
      <Select className="min-w-24" value={statusFilter} onChange={setStatusFilter} aria-label="状态"><option value="all">全部状态</option><option value="online">在线</option><option value="offline">离线</option><option value="loss">有丢包</option><option value="pending">待检测</option><option value="retired">已不在订阅中</option></Select>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Segmented value={range} onChange={chooseRange} options={RANGES} />
        <div className="flex h-9 items-center gap-2 rounded-md border bg-background px-3">
          <Tooltip content="用指数加权移动平均（EWMA）平滑延迟曲线，过滤偶发尖峰，看清长期趋势；统计数字不受影响"><label className="flex cursor-pointer items-center gap-2 text-sm"><Switch checked={smooth} onCheckedChange={chooseSmooth} aria-label="EWMA 平滑" />EWMA 平滑</label></Tooltip>
          {smooth && <Segmented size="sm" value={alpha} onChange={chooseAlpha} options={ALPHAS} />}
        </div>
      </div>
    </div>

    <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
      <table className="w-full border-collapse text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="hidden w-9 py-2.5 pl-3 pr-1 text-left sm:table-cell">{filtered.length > 0 && <input type="checkbox" className="size-4 align-middle accent-zinc-900" checked={allSelected} ref={el => { if (el) el.indeterminate = someSelected; }} onChange={selectAll} aria-label="全选当前筛选节点" />}</th>
            <th className="py-2.5 pl-3 pr-2 text-left font-medium sm:pl-2">节点</th>
            {COLUMNS.map(column => <SortHeader key={column.key} column={column} sort={sort} onSort={onSort} />)}
            <th className="w-[38%] min-w-[96px] px-2 py-2.5 text-left font-medium sm:min-w-[140px] sm:px-3"><span className="inline-flex items-center gap-2 whitespace-nowrap"><span className="sm:hidden">延迟</span><span className="hidden sm:inline">{rangeLabel}延迟{smooth ? ' · EWMA' : ''}</span><Tooltip content={`所有节点共用同一刻度，满格 = ${scaleMax} ms（超出的截断）；红色竖条为丢包，越红丢得越多。`}><span className="hidden cursor-help font-normal text-muted-foreground/80 underline decoration-dotted underline-offset-2 lg:inline">满格 {scaleMax} ms</span></Tooltip></span></th>
            <th className="hidden w-10 md:table-cell" />
          </tr>
        </thead>
        <tbody>
          {filtered.length === 0 && <tr><td colSpan={colCount} className="h-32 text-center text-sm text-muted-foreground">{nodes.length ? '没有符合条件的节点' : '还没有节点，先在「来源」里添加订阅'}</td></tr>}
          {filtered.map(({ status, entry, values }) => {
            const id = status.node.id;
            const open = expanded.has(id);
            const retired = status.node.retired;
            return <React.Fragment key={id}>
              <tr className={`group cursor-pointer border-t transition-colors hover:bg-muted/40 ${open ? 'bg-muted/30' : ''} ${retired ? 'text-muted-foreground' : ''}`} onClick={() => toggleExpanded(id)}>
                <td className="hidden py-2 pl-3 pr-1 sm:table-cell" onClick={event => event.stopPropagation()}><input type="checkbox" className="size-4 align-middle accent-zinc-900" checked={selected.has(id)} onChange={() => select(id)} aria-label={`选择 ${status.node.name}`} /></td>
                <td className="min-w-[140px] max-w-[140px] py-2 pl-3 pr-2 sm:max-w-[280px] sm:pl-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <ChevronRight className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-90' : ''}`} />
                    <StatusDot status={status} />
                    <span className="truncate font-medium" title={status.node.name}>{status.node.name}</span>
                    {status.flapping && <Badge variant="warning" className="h-5 px-1.5">抖动</Badge>}
                    {status.blocked && <Badge variant="danger" className="h-5 shrink-0 px-1.5">疑似被墙</Badge>}
                  </div>
                  <div className="mt-0.5 truncate pl-[30px] text-[11px] text-muted-foreground">
                    <span className={`sm:hidden ${status.online === false && !retired ? 'text-red-700' : latencyTone(values.last)}`}>{status.online === false && !retired ? '超时' : values.last != null ? `${fmtMs(values.last)} ms` : ''}</span>
                    <span className="sm:hidden">{values.last != null || status.online === false ? ' · ' : ''}</span>
                    {retired ? '已不在订阅中 · ' : ''}{[status.node.subscription, String(status.node.protocol || '').toUpperCase()].filter(Boolean).join(' · ')}
                  </div>
                </td>
                <td className="whitespace-nowrap px-1 py-2 text-right tabular-nums sm:px-2"><span className={`inline-flex min-w-11 justify-end rounded px-1.5 py-0.5 text-xs font-medium ${lossClass(values.loss)}`}>{fmtLoss(values.loss)}</span></td>
                <td className="hidden whitespace-nowrap px-2 py-2 text-right text-xs tabular-nums text-muted-foreground xl:table-cell">{values.sent ?? '-'}</td>
                <td className="hidden whitespace-nowrap px-2 py-2 text-right font-mono text-xs tabular-nums sm:table-cell">{status.online === false && !retired ? <span className="font-sans text-red-700">超时</span> : <span className={latencyTone(values.last)}>{fmtMs(values.last)}</span>}</td>
                <td className={`hidden whitespace-nowrap px-2 py-2 text-right font-mono text-xs font-medium tabular-nums sm:table-cell ${latencyTone(values.avg)}`}>{fmtMs(values.avg)}</td>
                <td className="hidden whitespace-nowrap px-2 py-2 text-right font-mono text-xs tabular-nums text-muted-foreground lg:table-cell">{fmtMs(values.best)}</td>
                <td className="hidden whitespace-nowrap px-2 py-2 text-right font-mono text-xs tabular-nums text-muted-foreground lg:table-cell">{fmtMs(values.worst)}</td>
                <td className="hidden whitespace-nowrap px-2 py-2 text-right font-mono text-xs tabular-nums text-muted-foreground md:table-cell">{fmtMs(values.sd)}</td>
                <td className="px-2 py-1.5 sm:px-3">{entry ? <Sparkline avg={entry.avg} loss={entry.loss} scaleMax={scaleMax} smooth={smooth} alpha={Number(alpha)} /> : <div className="h-8 rounded bg-muted/50" />}</td>
                <td className="hidden pr-2 text-right md:table-cell" onClick={event => event.stopPropagation()}>
                  <Tooltip content="排除这个节点：不再显示和检测（可在「已排除」中恢复）"><Button size="icon" variant="ghost" className="size-7 text-muted-foreground opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100" onClick={() => onExclude(status.node)} aria-label={`排除 ${status.node.name}`}><EyeOff /></Button></Tooltip>
                </td>
              </tr>
              {open && <tr className="border-t bg-muted/15"><td colSpan={colCount}><NodeDetail status={status} probeId={probeId} range={range} smooth={smooth} alpha={Number(alpha)} oneRtt={oneRtt} /></td></tr>}
            </React.Fragment>;
          })}
        </tbody>
      </table>
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>点击一行查看详细曲线（最低–最高、平均 ± σ、丢包）。统计基于 30 分钟分桶，{oneRtt ? '延迟为 1-RTT 延迟' : '延迟为 HTTP 延迟（含建连）'}，可在设置里切换。</span>
      <span className="flex items-center gap-2">
        {selected.size > 0 && <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>取消选择（{selected.size}）</Button>}
        {excludedCount > 0 && <Button size="sm" variant="outline" onClick={onShowExcluded}><EyeOff />已排除 {excludedCount}</Button>}
        <span>显示 {filtered.length} / {nodes.length}</span>
      </span>
    </div>
  </>;
}

function Stat({ label, value, detail, tone }) {
  return <div className="min-w-0 rounded-lg border bg-card px-4 py-3.5 shadow-sm">
    <div className="text-xs font-medium text-muted-foreground">{label}</div>
    <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone || ''}`}>{value}</div>
    <div className="mt-0.5 truncate text-xs text-muted-foreground">{detail}</div>
  </div>;
}

export function NodesPage() {
  return null;
}
