// 深度测试: parameters on the left; progress, report and history on the right.
import { useEffect, useMemo, useRef, useState } from 'react';
import { LoaderCircle, Play, Square, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useApp } from '@/lib/app';
import { api, formatTime, readStored, readStoredJSON, Segmented, Select, writeStored } from '@/lib/shared';
import { DataTable, Field, NoData, Note, Panel, TD, TR } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { ReportViewer } from '@/report-viewer';
import { compile, NodeChoice } from './test-nodes';
import { jobTitle, probeLine, ProgressBar, STATUS_LABELS, STATUS_VARIANTS, testLabel, TESTS, took, traffic } from './test-shared';

const SPEED_MODES = { 'download-single': '单线程下载', 'download-multi': '多线程下载', 'upload-single': '单线程上传', 'upload-multi': '多线程上传' };
const DOWNLOAD_NAMES = { auto: 'auto (INTL)', fast: 'Fast.com', cloudflare: 'Cloudflare', cachefly: 'CacheFly' };
const UPLOAD_NAMES = { auto: 'auto (INTL)', cloudflare: 'Cloudflare' };
// The estimate assumes a node that fills 1 Gbps: 600 MB in 5 seconds.
const BYTES_PER_SECOND = 600e6 / 5;

const whole = (value, min, max, fallback) => (Number.isInteger(value) && value >= min && value <= max ? value : fallback);
function storedSpeed() {
  const stored = { downloadSource: 'auto', uploadSource: 'auto', ...readStoredJSON('nw-deep-speed') };
  const modes = Array.isArray(stored.modes) ? stored.modes.filter(mode => SPEED_MODES[mode]) : [];
  return { ...stored, duration: whole(stored.duration, 1, 30, 5), multiThreads: whole(stored.multiThreads, 2, 32, 8), modes: modes.length ? modes : ['download-single'] };
}

// The remembered probe while it is usable, else one online in China, else any online one.
function pickProbe(probes, wanted) {
  const usable = probes.filter(item => item.online !== false);
  return usable.find(item => item.id === wanted) || usable.find(item => item.online && item.region === 'cn')
    || usable.find(item => item.online) || usable[0] || null;
}

export function RunTest({ useSelected }) {
  const { nodes, subscriptions, imports, selected, monitoring, notify, go } = useApp();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [preset, setPreset] = useState(() => { const key = readStored('nw-deep-preset', 'latency'); return TESTS.some(item => item.key === key) ? key : 'latency'; });
  const [probeId, setProbeId] = useState(() => readStored('nw-deep-backend', ''));
  const [scope, setScope] = useState(() => (useSelected && selected.size ? 'selected' : 'all'));
  const [unchecked, setUnchecked] = useState(() => new Set());
  const [include, setInclude] = useState('');
  const [exclude, setExclude] = useState('');
  const [speed, setSpeed] = useState(storedSpeed);
  const [unlock, setUnlock] = useState({ names: null, error: '' });
  const [viewId, setViewId] = useState(null);
  const [sort, setSort] = useState('');
  const [starting, setStarting] = useState(false);
  const resultRef = useRef(null);
  const wasRunning = useRef(false);
  const loadSeq = useRef(0);
  const current = data?.current;
  const running = current?.status === 'running';

  // Only the newest request counts: a slow poll must not undo what a start or stop just showed.
  const load = async () => {
    const seq = ++loadSeq.current;
    try {
      const result = await api('/api/deep-tests');
      if (seq === loadSeq.current) { setData(result); setLoadError(''); }
    } catch (error) { if (seq === loadSeq.current) setLoadError(error.message); }
  };
  const showResult = () => {
    if (window.innerWidth < 1280) requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  useEffect(() => {
    load();
    api('/api/unlock').then(({ settings, scripts }) => setUnlock({ names: settings.scripts.map(id => scripts.find(item => item.id === id)?.name || id), error: '' }))
      .catch(error => setUnlock({ names: [], error: error.message }));
  }, []);
  useEffect(() => { const timer = setInterval(load, running ? 1500 : 10000); return () => clearInterval(timer); }, [running]);
  useEffect(() => {
    if (running) { wasRunning.current = true; return; }
    if (!wasRunning.current) return;
    wasRunning.current = false;
    setViewId(null);
    showResult();
  }, [running, current?.id]);

  const active = useMemo(() => nodes.filter(item => !item.node.retired), [nodes]);
  const sources = [...subscriptions, ...imports]
    .map(({ id, name }) => ({ id, name, count: active.filter(item => item.node.source?.id === id).length })).filter(item => item.count);
  const wanted = compile(include);
  const unwanted = compile(exclude);
  const matched = active.filter(({ node }) => (scope === 'selected' ? selected.has(node.id) : scope === 'all' || node.source?.id === scope)
    && (!wanted.test || wanted.test(node.name)) && (!unwanted.test || !unwanted.test(node.name)));
  const chosen = matched.filter(({ node }) => !unchecked.has(node.id));

  const probes = (data?.backends || []).filter(item => item.enabled);
  const probe = pickProbe(probes, probeId);
  const missing = probe && probeId && probe.id !== probeId ? probes.find(item => item.id === probeId) : null;
  const bytes = chosen.length * speed.modes.length * speed.duration * BYTES_PER_SECOND;
  const blocker = !data ? '' : !probe ? (probes.length ? '所有探针离线' : '无可用探针')
    : !chosen.length ? '未选择节点' : preset === 'speed' && !speed.modes.length ? '未选择测速模式' : '';

  const chooseProbe = id => { setProbeId(id); writeStored('nw-deep-backend', id); };
  const start = async () => {
    if (preset === 'speed' && !confirm(`测速预计消耗约 ${traffic(bytes)} 流量（按 1 Gbps 估算），确定开始？\n\n${chosen.length} 节点 × ${speed.modes.length} 模式 × ${speed.duration} s`)) return;
    setStarting(true);
    try {
      writeStored('nw-deep-preset', preset);
      if (preset === 'speed') writeStored('nw-deep-speed', JSON.stringify(speed));
      await api('/api/deep-tests', {
        method: 'POST',
        body: JSON.stringify({
          preset, backendId: probe.id, nodeIds: chosen.map(item => item.node.id),
          sourceId: scope !== 'all' && scope !== 'selected' ? scope : undefined,
          include, exclude, options: preset === 'speed' ? speed : {}
        })
      });
      setViewId(null);
      await load();
      showResult();
    } catch (error) { notify(error.message, true); } finally { setStarting(false); }
  };
  const stop = async () => {
    try { await api(`/api/deep-tests/${current.id}/cancel`, { method: 'POST', body: '{}' }); } catch (error) { notify(error.message, true); }
    await load();
  };
  const remove = async item => {
    if (!confirm(`删除测试记录「${jobTitle(item)}」？`)) return;
    try {
      await api(`/api/deep-tests/${item.id}`, { method: 'DELETE' });
      if (viewId === item.id) setViewId(null);
      await load();
    } catch (error) { notify(error.message, true); }
  };

  const history = data?.history || [];
  const shown = history.find(item => item.id === viewId) || history[0];
  // A job without a single result is not kept in the history, so its outcome is shown on its own.
  const unsaved = current && !running && !history.some(item => item.id === current.id) && current.status !== 'completed' ? current : null;

  return <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 xl:grid-cols-[380px_minmax(0,1fr)]">
    <Panel title="参数" className="flex flex-col xl:sticky xl:top-3 xl:h-[calc(100vh-5rem)]">
      <div className="flex flex-col gap-2.5 p-3 xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
        <div className="grid shrink-0 gap-1">
          <Segmented size="sm" className="grid! grid-cols-4" value={preset} onChange={setPreset} options={TESTS.map(item => [item.key, item.label])} />
          <span className="text-[11px] text-muted-foreground">{TESTS.find(item => item.key === preset).measures}</span>
        </div>
        <Field label="探针" className="shrink-0" hint={missing ? `${missing.name} 离线，改用 ${probe.name}` : null}>
          <Select value={probe?.id || ''} onChange={chooseProbe} disabled={!probe}>
            {!probe && <option value="">{!data ? '加载中' : probes.length ? '所有探针离线' : '无可用探针'}</option>}
            {probes.map(item => <option key={item.id} value={item.id} disabled={item.online === false}>{probeLine(item)}</option>)}
          </Select>
        </Field>
        {data && !probe && <button type="button" className="shrink-0 text-left text-xs underline underline-offset-2" onClick={() => go('settings', 'probes')}>探针设置</button>}
        {preset === 'speed' && <SpeedOptions speed={speed} setSpeed={setSpeed} downloadSources={data?.downloadSources} uploadSources={data?.uploadSources} />}
        {preset === 'unlock' && <div className="grid shrink-0 gap-1 text-xs">
          <div className="flex items-center justify-between font-medium"><span>解锁脚本{unlock.names ? <span className="ml-1 font-normal text-muted-foreground">({unlock.names.length})</span> : null}</span><button type="button" className="font-normal text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => go('settings', 'unlock')}>修改</button></div>
          {unlock.error ? <span className="text-red-700">{unlock.error}</span> : <div className="flex flex-wrap gap-1">{unlock.names === null ? '加载中' : unlock.names.map(name => <span key={name} className="rounded border bg-muted/50 px-1.5 py-0.5 text-[11px]">{name}</span>)}</div>}
        </div>}
        <NodeChoice total={active.length} sources={sources} selectedCount={active.filter(item => selected.has(item.node.id)).length} scope={scope} setScope={setScope}
          include={include} setInclude={setInclude} exclude={exclude} setExclude={setExclude} invalid={{ include: wanted.invalid, exclude: unwanted.invalid }}
          matched={matched} chosenCount={chosen.length} unchecked={unchecked} setUnchecked={setUnchecked} oneRtt={monitoring?.unifiedDelay !== false} />
      </div>
      <div className="flex shrink-0 items-center gap-3 border-t px-3 py-2">
        <Button onClick={start} disabled={!data || starting || running || Boolean(blocker)}>{starting || running ? <LoaderCircle className="animate-spin" /> : <Play />}{running ? '运行中' : `开始（${chosen.length} 节点）`}</Button>
        <span className="text-[11px] text-muted-foreground">{blocker || (preset === 'speed' ? <span className="text-amber-800">{chosen.length} × {speed.modes.length} 模式 × {speed.duration} s ≈ {traffic(bytes)}（按 1 Gbps）</span> : '')}</span>
      </div>
    </Panel>

    <div ref={resultRef} className="grid min-w-0 scroll-mt-3 grid-cols-[minmax(0,1fr)] gap-3">
      {loadError && <Note tone="danger" action={<Button size="sm" variant="outline" onClick={load}>重试</Button>}>/api/deep-tests：{loadError}</Note>}
      {running && <Running key={current.id} job={current} onStop={stop} />}
      {unsaved && <Outcome job={unsaved} />}
      {shown && <Outcome job={shown} />}
      {shown ? <Report item={shown} sort={sort} setSort={setSort} />
        : <Panel title="报告"><NoData>{data ? '无报告' : loadError ? '-' : '加载中'}</NoData></Panel>}
      <Panel title="历史" meta={`${history.length} 条，保留最近 30 条`}>
        <HistoryTable list={history} shownId={shown?.id} onOpen={item => { setViewId(item.id); showResult(); }} onRemove={remove} />
      </Panel>
    </div>
  </div>;
}

function SpeedOptions({ speed, setSpeed, downloadSources, uploadSources }) {
  const set = change => setSpeed(value => ({ ...value, ...change }));
  const toggle = mode => set({ modes: speed.modes.includes(mode) ? speed.modes.filter(item => item !== mode) : [...speed.modes, mode] });
  const choices = (list, value, names) => [...new Set([...(list?.length ? list : ['auto']), value])].map(key => <option key={key} value={key}>{names[key] || key}</option>);
  return <>
    <div className="grid shrink-0 gap-1 text-xs"><span className="font-medium">模式</span>
      <div className="grid grid-cols-2 gap-x-2 gap-y-1">{Object.entries(SPEED_MODES).map(([mode, label]) => <label key={mode} className="flex h-6 cursor-pointer items-center gap-2">
        <input type="checkbox" className="size-3.5 accent-zinc-900" checked={speed.modes.includes(mode)} onChange={() => toggle(mode)} />{label}
      </label>)}</div>
    </div>
    <div className="grid shrink-0 grid-cols-2 gap-2">
      <Field label="时长" unit="秒/模式，1–30"><NumberInput min={1} max={30} value={speed.duration} onChange={duration => set({ duration })} /></Field>
      <Field label="线程数" unit="多线程，2–32"><NumberInput min={2} max={32} value={speed.multiThreads} onChange={multiThreads => set({ multiThreads })} /></Field>
      <Field label="下载源"><Select value={speed.downloadSource} onChange={downloadSource => set({ downloadSource })}>{choices(downloadSources, speed.downloadSource, DOWNLOAD_NAMES)}</Select></Field>
      <Field label="上传源"><Select value={speed.uploadSource} onChange={uploadSource => set({ uploadSource })}>{choices(uploadSources, speed.uploadSource, UPLOAD_NAMES)}</Select></Field>
    </div>
    {speed.modes.some(mode => mode.startsWith('upload')) && <span className="shrink-0 text-[11px] text-muted-foreground">上传测速要求探针以 <code>-upload</code> 启动</span>}
  </>;
}

// Accepts whole numbers in range while typing; anything else goes back to the last good one on leaving.
function NumberInput({ value, onChange, min, max }) {
  const [text, setText] = useState(String(value));
  const valid = input => /^\d+$/.test(input) && Number(input) >= min && Number(input) <= max;
  return <Input type="number" inputMode="numeric" className="font-mono" min={min} max={max} value={text} aria-invalid={!valid(text)}
    onChange={event => { setText(event.target.value); if (valid(event.target.value)) onChange(Number(event.target.value)); }}
    onBlur={() => { if (!valid(text)) setText(String(value)); }} />;
}

function Running({ job, onStop }) {
  const [now, setNow] = useState(Date.now);
  const [stopping, setStopping] = useState(false);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const stop = async () => { setStopping(true); await onStop(); setStopping(false); };
  const facts = [
    ['阶段', job.stage?.label ? `${job.stage.index}/${job.stage.count} ${job.stage.label}` : testLabel(job)],
    ['完成', `${job.completed} / ${job.total}`], ['排队', job.queuing ?? 0],
    ['用时', took(now - Date.parse(job.startedAt))], ['当前节点', job.current || '-']
  ];
  return <Panel title="运行中" meta={`${testLabel(job)} · ${job.backend.name} · ${job.nodeCount} 节点 · ${formatTime(job.startedAt)}`}
    action={<Button size="sm" variant="outline" onClick={stop} disabled={stopping}>{stopping ? <LoaderCircle className="animate-spin" /> : <Square />}停止</Button>}>
    <dl className="flex flex-wrap gap-x-6 gap-y-1.5 px-3 py-2 text-xs">{facts.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-[11px] text-muted-foreground">{label}</dt><dd className="truncate font-mono tabular-nums">{value}</dd></div>)}</dl>
    <ProgressBar done={job.completed} total={job.total} className="mx-3 mb-2.5" />
    {job.warnings?.length > 0 && <Lines list={job.warnings} className="border-t bg-amber-50 px-3 py-1.5 text-xs text-amber-900" />}
  </Panel>;
}

const Lines = ({ list, className }) => <div className={className}>{list.map((text, index) => <div key={index} className="break-words">{text}</div>)}</div>;

// Error and warnings of a finished job, as the backend wrote them.
function Outcome({ job }) {
  const failed = job.status === 'failed';
  if (!failed && !job.warnings?.length && job.completed > 0) return null;
  return <Note tone={failed ? 'danger' : 'warning'}>
    <div className="font-medium">{jobTitle(job)} · {STATUS_LABELS[job.status] || job.status} · {job.completed}/{job.total}</div>
    {job.error && <div>{job.error}</div>}
    {job.warnings?.length > 0 && <Lines list={job.warnings} />}
  </Note>;
}

function Report({ item, sort, setSort }) {
  const usedSort = item.preset === 'topology' || (sort === 'speed' && item.preset !== 'speed') ? '' : sort;
  const url = `/api/deep-tests/${item.id}/report.png?t=${encodeURIComponent(item.finishedAt || '')}${usedSort ? `&sort=${usedSort}` : ''}`;
  return <ReportViewer key={item.id} src={url} downloadHref={`${url}&download=1`} alt={jobTitle(item)}
    toolbar={<><span className="text-sm font-semibold">{testLabel(item)}</span><span className="text-xs text-muted-foreground">{item.backend.name} · {formatTime(item.startedAt)} · {item.nodeCount} 节点 · {took(item.durationMs)}{item.trafficBytes ? ` · ${traffic(item.trafficBytes)}` : ''}</span></>}
    controls={item.preset !== 'topology' && <Select value={usedSort} onChange={setSort} className="w-36" aria-label="排序"><option value="">原始顺序</option><option value="rtt">按 RTT</option><option value="http">按 HTTP 延迟</option>{item.preset === 'speed' && <option value="speed">按平均速度</option>}</Select>} />;
}

// What the job was started with: speed passes and sources, script count, name filters.
function parameters(item) {
  const { options = {}, filter = {} } = item;
  const passes = options.passes || [];
  return [
    passes.length ? `${passes.map(pass => pass.label).join('、')} ${options.duration}s` : '',
    passes.some(pass => pass.direction === 'download') ? `下载源 ${options.downloadSource}` : '',
    passes.some(pass => pass.direction === 'upload') ? `上传源 ${options.uploadSource}` : '',
    options.scripts?.length ? `${options.scripts.length} 脚本` : '',
    filter.include ? `包含 ${filter.include}` : '', filter.exclude ? `排除 ${filter.exclude}` : '',
    item.trafficBytes ? traffic(item.trafficBytes) : ''
  ].filter(Boolean).join(' · ');
}

const RIGHT = 'text-right';
const HEAD = ['时间', '类型', '探针', { label: '节点数', className: RIGHT }, { label: '完成/总数', className: RIGHT }, { label: '用时', className: RIGHT }, '状态', '参数', '错误', ''];

function HistoryTable({ list, shownId, onOpen, onRemove }) {
  if (!list.length) return <NoData>无记录</NoData>;
  return <DataTable head={HEAD} minWidth={850}>{list.map(item => {
    const open = item.id === shownId;
    const error = [item.error, ...(item.warnings || [])].filter(Boolean).join('\n');
    const params = parameters(item);
    return <TR key={item.id} className={cn('cursor-pointer', open && 'bg-muted/60')} onClick={() => onOpen(item)}>
      <TD first className={cn('whitespace-nowrap font-mono tabular-nums', open && 'bg-zinc-100')}><button type="button" aria-current={open || undefined} className={open ? 'font-semibold' : undefined}>{formatTime(item.startedAt)}</button></TD>
      <TD className="whitespace-nowrap">{testLabel(item)}</TD>
      <TD className="whitespace-nowrap">{item.backend.name}</TD>
      <TD num>{item.nodeCount}</TD>
      <TD num>{item.completed}/{item.total}</TD>
      <TD num>{took(item.durationMs)}</TD>
      <TD><Badge className="h-5 px-1.5 text-[11px]" variant={STATUS_VARIANTS[item.status] || 'outline'}>{STATUS_LABELS[item.status] || item.status}</Badge></TD>
      <TD className="max-w-32 truncate text-muted-foreground" title={params}>{params || '-'}</TD>
      <TD className={cn('min-w-44 max-w-xl whitespace-pre-line break-words', item.error ? 'text-red-700' : 'text-amber-800')}>{error || <span className="text-muted-foreground">-</span>}</TD>
      <TD className="w-8 py-0.5 text-right"><Button size="sm" variant="ghost" className="text-muted-foreground hover:text-red-700" onClick={event => { event.stopPropagation(); onRemove(item); }} aria-label={`删除 ${formatTime(item.startedAt)}`}><Trash2 /></Button></TD>
    </TR>;
  })}</DataTable>;
}
