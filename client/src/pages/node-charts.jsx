// Charts of the 节点 page, smokeping style: the sparkline of a row and the full chart of a node.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';

// Exponentially weighted moving average; gaps (no data) stay gaps and do not reset the average.
export function ewmaSeries(values, alpha) {
  let state = null;
  return values.map(value => {
    if (value == null) return null;
    state = state == null ? value : alpha * value + (1 - alpha) * state;
    return state;
  });
}

export const fmtMs = value => (value == null ? '-' : value < 10 ? value.toFixed(1) : String(Math.round(value)));
export const fmtLoss = value => (value == null ? '-' : value === 0 ? '0%' : `${value < 10 && !Number.isInteger(value) ? value.toFixed(1) : Math.round(value)}%`);

export function latencyTone(value) {
  if (value == null) return 'text-muted-foreground';
  if (value < 80) return 'text-emerald-700';
  if (value < 150) return 'text-lime-700';
  if (value < 250) return 'text-amber-700';
  if (value < 400) return 'text-orange-700';
  return 'text-red-700';
}

// Smokeping's idea: the delay mark is coloured by the loss in that interval.
const LOSS_COLORS = [[0, '#059669', '0%'], [10, '#ca8a04', '≤10%'], [30, '#ea580c', '≤30%'], [101, '#dc2626', '>30%']];
const lossColor = loss => (loss ? LOSS_COLORS.find(([limit]) => loss <= limit)?.[1] || '#dc2626' : LOSS_COLORS[0][1]);

export function niceCeil(value) {
  if (!(value > 0)) return 10;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(item => item * power >= value);
  return step * power;
}

export function percentile(values, p) {
  const list = values.filter(value => value != null).sort((a, b) => a - b);
  if (!list.length) return null;
  return list[Math.min(list.length - 1, Math.floor(p * (list.length - 1)))];
}

// Inline graph of one row: bars (or the EWMA curve) on a scale shared by all rows, loss in red.
export function Sparkline({ avg, loss, scaleMax, smooth, alpha, className = 'block h-8 w-full' }) {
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
  return <svg viewBox={`0 0 ${n} ${H}`} preserveAspectRatio="none" className={className} aria-hidden="true">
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
export function DetailChart({ data, smooth, alpha, oneRtt }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const { series, start, step } = data;
  const n = series.length;
  const ewma = useMemo(() => ewmaSeries(series.map(item => item?.avg ?? null), alpha), [series, alpha]);
  const yMax = useMemo(() => {
    const tops = series.filter(item => item?.avg != null).map(item => Math.max(item.avg + (item.sd || 0), item.max ?? 0));
    return niceCeil((percentile(tops, 0.97) || 50) * 1.08);
  }, [series]);
  const H = 220;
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
    {width > 0 && shapes && <svg width={width} height={H} onPointerDown={move} onPointerMove={move} onPointerLeave={() => setHover(null)} className="block">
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
    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 sm:pl-12 text-[11px] text-muted-foreground">
      <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-3 rounded bg-emerald-600" />平均</span>
      {smooth && <span className="inline-flex items-center gap-1.5"><span className="h-[3px] w-3 rounded bg-emerald-800" />EWMA</span>}
      <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-3 rounded-sm bg-emerald-500/40" />平均 ± σ</span>
      <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-3 rounded-sm bg-emerald-500/20" />min–max</span>
      <span className="inline-flex items-center gap-1.5">丢包：{LOSS_COLORS.map(([limit, color, text]) => <span key={limit} className="inline-flex items-center gap-1"><span className="h-1 w-3 rounded" style={{ background: color }} />{text}</span>)}</span>
      <span>{oneRtt ? '1-RTT 延迟' : 'HTTP 延迟（含建连）'}</span>
    </div>
  </div>;
}
