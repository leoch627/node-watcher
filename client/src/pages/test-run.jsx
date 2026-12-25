// 做测试: what to test, which nodes, start; then the progress, the resulting picture and older tests.
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlaskConical, LoaderCircle, Play, Square, Trash2, TriangleAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useApp } from '@/lib/app';
import { api, formatTime, readStored, readStoredJSON, Select, writeStored } from '@/lib/shared';
import { Advanced, Callout, Card, Empty, Field } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { ReportViewer } from '@/report-viewer';
import { NodeChoice } from './test-nodes';
import { placeName, plainReason, plainWarning, ProgressBar, testOf, TESTS, took, traffic } from './test-shared';

const SPEED_MODES = { 'download-single': '下载（单线程）', 'download-multi': '下载（多线程）', 'upload-single': '上传（单线程）', 'upload-multi': '上传（多线程）' };
const SOURCE_NAMES = { auto: '自动', fast: 'Fast.com（Netflix）', cloudflare: 'Cloudflare', cachefly: 'CacheFly' };
const HISTORY_SHORT = 6;
// 600 MB is what a gigabit line moves in 5 seconds.
const BYTES_PER_SECOND = 600e6 / 5;

function compile(pattern) {
  const text = pattern.trim();
  if (!text) return null;
  try { return new RegExp(text, 'i'); } catch { return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); }
}

function storedSpeed() {
  const stored = { duration: 5, multiThreads: 8, downloadSource: 'auto', uploadSource: 'auto', ...readStoredJSON('nw-deep-speed') };
  const modes = Array.isArray(stored.modes) ? stored.modes.filter(mode => SPEED_MODES[mode]) : [];
  return { ...stored, modes: modes.length ? modes : ['download-single'] };
}

// The remembered place while it works, else a connected one in China, else any connected one.
function pickPlace(places, wanted) {
  const usable = places.filter(item => item.online !== false);
  return usable.find(item => item.id === wanted) || usable.find(item => item.online && item.region === 'cn')
    || usable.find(item => item.online) || usable[0] || null;
}

export function RunTest({ useSelected }) {
  const { nodes, subscriptions, imports, selected, monitoring, notify, go } = useApp();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [preset, setPreset] = useState(() => { const key = readStored('nw-deep-preset', 'latency'); return TESTS.some(item => item.key === key) ? key : 'latency'; });
  const [placeId, setPlaceId] = useState(() => readStored('nw-deep-backend', ''));
  const [scope, setScope] = useState(() => (useSelected && selected.size ? 'pick' : 'all'));
  const [picked, setPicked] = useState(() => new Set(useSelected ? selected : []));
  const [include, setInclude] = useState('');
  const [exclude, setExclude] = useState('');
  const [speed, setSpeed] = useState(storedSpeed);
  const [unlockNames, setUnlockNames] = useState(null);
  const [viewId, setViewId] = useState(null);
  const [sort, setSort] = useState('');
  const [starting, setStarting] = useState(false);
  const resultRef = useRef(null);
  const wasRunning = useRef(false);
  const current = data?.current;
  const running = current?.status === 'running';

  const load = async () => {
    try { setData(await api('/api/deep-tests')); setLoadError(''); } catch (error) { setLoadError(error.message); }
  };
  const showResult = () => {
    if (window.innerWidth < 1280) requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  useEffect(() => {
    load();
    api('/api/unlock').then(({ settings, scripts }) => setUnlockNames(settings.scripts.map(id => scripts.find(item => item.id === id)?.name || id))).catch(() => setUnlockNames([]));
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
  const inScope = active.filter(({ node }) => (scope === 'pick' ? picked.has(node.id) : scope === 'all' || node.source?.id === scope));
  const wanted = compile(include);
  const unwanted = compile(exclude);
  const chosen = inScope.filter(({ node }) => (!wanted || wanted.test(node.name)) && (!unwanted || !unwanted.test(node.name)));

  const places = (data?.backends || []).filter(item => item.enabled);
  const place = pickPlace(places, placeId);
  const test = testOf(preset);
  const bytes = chosen.length * speed.modes.length * speed.duration * BYTES_PER_SECOND;
  const blocker = !data ? '正在加载…' : !place ? '没有能用的检测点'
    : !inScope.length ? '先选至少一个节点' : !chosen.length ? '没有节点符合「高级」里的筛选'
      : preset === 'speed' && !speed.modes.length ? '在「高级」里至少选一种测法' : '';

  const choosePlace = id => { setPlaceId(id); writeStored('nw-deep-backend', id); };
  const start = async () => {
    if (preset === 'speed' && !confirm(`这次测速大约会用掉 ${traffic(bytes)} 流量，确定开始？\n\n${chosen.length} 个节点，每个测 ${speed.modes.length} 轮。这是按千兆网速估算的，网速慢就用得少。`)) return;
    setStarting(true);
    try {
      writeStored('nw-deep-preset', preset);
      if (preset === 'speed') writeStored('nw-deep-speed', JSON.stringify(speed));
      await api('/api/deep-tests', {
        method: 'POST',
        body: JSON.stringify({
          preset, backendId: place.id, nodeIds: chosen.map(item => item.node.id),
          sourceId: scope !== 'all' && scope !== 'pick' ? scope : undefined,
          include, exclude, options: preset === 'speed' ? speed : {}
        })
      });
      setViewId(null);
      await load();
    } catch (error) { notify(plainReason(error.message), true); } finally { setStarting(false); }
  };
  const stop = async () => {
    try { await api(`/api/deep-tests/${current.id}/cancel`, { method: 'POST', body: '{}' }); await load(); } catch (error) { notify(error.message, true); }
  };
  const remove = async item => {
    if (!confirm(`删除 ${formatTime(item.startedAt)} 的「${testOf(item.preset).label}」结果？删除后找不回来。`)) return;
    try {
      await api(`/api/deep-tests/${item.id}`, { method: 'DELETE' });
      if (viewId === item.id) setViewId(null);
      await load();
    } catch (error) { notify(error.message, true); }
  };

  if (!data && loadError) return <Callout tone="danger" title="没能加载测试" action={<Button size="sm" variant="outline" onClick={load}>重试</Button>}>{loadError}</Callout>;
  const history = data?.history || [];
  const shown = history.find(item => item.id === viewId) || history[0];
  // A test that failed before its first result is not in the history, so it is reported on its own.
  const failed = current?.status === 'failed' ? current : null;
  const lost = current && !running && !history.some(item => item.id === current.id) ? current : null;

  return <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[400px_minmax(0,1fr)]">
    {running ? <Running job={current} onStop={stop} />
      : !active.length ? <Card><Empty icon={FlaskConical} title="还没有节点可以测" action={<Button onClick={() => go('subscriptions')}>去添加订阅</Button>}>先添加订阅，节点会自动出现。</Empty></Card>
        : <Card>
          <div className="grid gap-6 p-5">
            <Step title="想测什么">
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="想测什么">{TESTS.map(({ key, label, hint, icon: Icon }) => <button key={key} type="button" role="radio" aria-checked={preset === key} onClick={() => setPreset(key)}
                className={cn('flex flex-col items-start gap-1 rounded-lg border p-3.5 text-left transition-colors', preset === key ? 'border-foreground bg-muted/50 ring-1 ring-foreground' : 'hover:bg-muted/50')}>
                <span className="flex items-center gap-2 text-base font-semibold"><Icon className="size-5" />{label}</span><span className="text-xs leading-5 text-muted-foreground">{hint}</span>
              </button>)}</div>
              {preset === 'unlock' && <p className="text-xs leading-5 text-muted-foreground">
                {unlockNames === null ? '正在加载项目…' : unlockNames.length ? `会测：${unlockNames.join('、')}。` : '会测默认的项目。'}
                <LinkButton onClick={() => go('settings', 'unlock')}>改项目</LinkButton>
              </p>}
            </Step>
            <Step title="测哪些节点">
              <NodeChoice nodes={active} sources={sources} scope={scope} setScope={setScope} picked={picked} setPicked={setPicked} oneRtt={monitoring?.unifiedDelay !== false} />
              {chosen.length !== inScope.length && <p className="text-xs text-muted-foreground">按「高级」里的筛选，{inScope.length} 个里测 {chosen.length} 个。</p>}
            </Step>
            {data && !place ? <Callout tone="warning" title={places.length ? '检测点都连不上' : '还没有检测点'} action={<Button size="sm" variant="outline" onClick={() => go('settings', 'places')}>去设置</Button>}>要有一个检测点才能测。</Callout>
              : place && <PlaceLine places={places} place={place} wanted={placeId} onChange={choosePlace} />}
            <div className="grid gap-2">
              <Button className="h-12 text-base" onClick={start} disabled={starting || Boolean(blocker)}>{starting ? <LoaderCircle className="animate-spin" /> : <Play />}开始{chosen.length ? `测 ${chosen.length} 个节点` : ''}</Button>
              {blocker ? <p className="text-center text-xs text-muted-foreground">{blocker}</p>
                : preset === 'speed' && <p className="text-center text-xs text-amber-800">预计用掉约 {traffic(bytes)} 流量（按千兆网速估算）</p>}
            </div>
          </div>
          <Advanced>
            <div className="grid gap-4 p-5">
              {preset === 'speed' && <SpeedOptions speed={speed} setSpeed={setSpeed} downloadSources={data?.downloadSources} uploadSources={data?.uploadSources} />}
              <Field label="只测名字里有这些的" hint="多个用 | 隔开，也可以写正则"><Input value={include} onChange={event => setInclude(event.target.value)} placeholder="香港|日本" /></Field>
              <Field label="跳过名字里有这些的"><Input value={exclude} onChange={event => setExclude(event.target.value)} placeholder="剩余|到期" /></Field>
            </div>
          </Advanced>
        </Card>}

    <div ref={resultRef} className="grid min-w-0 scroll-mt-4 grid-cols-[minmax(0,1fr)] gap-5">
      {failed && !viewId && <Problem title={`这次「${testOf(failed.preset).label}」没有测成`} job={failed} />}
      {lost && !failed && <Callout title={lost.status === 'cancelled' ? '已停止，还没有测出结果' : '这次测试没有保存结果'} />}
      {lost && !failed && <Warnings list={lost.warnings} />}
      {shown ? <>
        {(viewId || shown.id !== failed?.id) && (shown.status === 'failed' ? <Problem title="这次没有测完" job={shown} /> : <Warnings list={shown.warnings} />)}
        <Result item={shown} sort={sort} setSort={setSort} />
        <HistoryList list={history} shownId={shown.id} onOpen={item => { setViewId(item.id); showResult(); }} onRemove={remove} />
      </> : <Card>{data ? <Empty icon={FlaskConical} title="还没有测试结果">测完后，结果图片会显示在这里，可以下载。</Empty>
        : <div className="flex h-64 items-center justify-center"><LoaderCircle className="size-5 animate-spin text-muted-foreground" aria-label="加载中" /></div>}</Card>}
    </div>
  </div>;
}

function Step({ title, children }) {
  return <section className="grid gap-3"><h2 className="text-base font-semibold">{title}</h2>{children}</section>;
}

function LinkButton({ children, ...props }) {
  return <button type="button" className="ml-1 underline underline-offset-4 hover:text-foreground" {...props}>{children}</button>;
}

function PlaceLine({ places, place, wanted, onChange }) {
  const [open, setOpen] = useState(false);
  const missing = wanted && place.id !== wanted ? places.find(item => item.id === wanted) : null;
  return <div className="grid gap-2 text-xs text-muted-foreground">
    <p>{missing ? `「${missing.name}」连不上，这次` : ''}从「{place.name}」测{places.length > 1 && !open && <LinkButton onClick={() => setOpen(true)}>换一个</LinkButton>}</p>
    {open && <Select aria-label="从哪里测" className="text-foreground" value={places.some(item => item.id === wanted) ? wanted : ''} onChange={onChange}>
      <option value="">自动选</option>
      {places.map(item => <option key={item.id} value={item.id} disabled={item.online === false}>{placeName(item)}{item.online === false ? ' · 连不上' : ''}</option>)}
    </Select>}
  </div>;
}

function SpeedOptions({ speed, setSpeed, downloadSources, uploadSources }) {
  const set = change => setSpeed(value => ({ ...value, ...change }));
  const toggle = mode => set({ modes: speed.modes.includes(mode) ? speed.modes.filter(item => item !== mode) : [...speed.modes, mode] });
  const choices = (list, value) => [...new Set([...(list?.length ? list : ['auto']), value])].map(key => <option key={key} value={key}>{SOURCE_NAMES[key] || key}</option>);
  return <>
    <div className="grid gap-2 text-sm font-medium">怎么测（选几种就测几轮）
      <div className="grid gap-2 font-normal sm:grid-cols-2">{Object.entries(SPEED_MODES).map(([mode, label]) => <label key={mode} className="flex h-10 cursor-pointer items-center gap-2.5 rounded-md border bg-background px-3">
        <input type="checkbox" className="size-4 accent-zinc-900" checked={speed.modes.includes(mode)} onChange={() => toggle(mode)} />{label}
      </label>)}</div>
    </div>
    <div className="grid grid-cols-2 gap-4">
      <Field label="每轮几秒"><NumberInput min={1} max={30} value={speed.duration} onChange={duration => set({ duration })} /></Field>
      <Field label="多线程用几个"><NumberInput min={2} max={32} value={speed.multiThreads} onChange={multiThreads => set({ multiThreads })} /></Field>
      <Field label="从哪里下载"><Select value={speed.downloadSource} onChange={downloadSource => set({ downloadSource })}>{choices(downloadSources, speed.downloadSource)}</Select></Field>
      <Field label="上传到哪里"><Select value={speed.uploadSource} onChange={uploadSource => set({ uploadSource })}>{choices(uploadSources, speed.uploadSource)}</Select></Field>
    </div>
  </>;
}

// Accepts whole numbers in range while typing; anything else goes back to the last good one on leaving.
function NumberInput({ value, onChange, min, max }) {
  const [text, setText] = useState(String(value));
  const valid = input => /^\d+$/.test(input) && Number(input) >= min && Number(input) <= max;
  return <Input type="number" inputMode="numeric" min={min} max={max} value={text}
    onChange={event => { setText(event.target.value); if (valid(event.target.value)) onChange(Number(event.target.value)); }}
    onBlur={() => { if (!valid(text)) setText(String(value)); }} />;
}

function Running({ job, onStop }) {
  const [now, setNow] = useState(Date.now);
  const [stopping, setStopping] = useState(false);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const { label, icon: Icon } = testOf(job.preset);
  const stop = async () => { setStopping(true); await onStop(); setStopping(false); };
  return <Card>
    <div className="grid gap-4 p-5">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-foreground text-background"><Icon className="size-5" /></span>
        <div className="min-w-0"><h2 className="text-base font-semibold">正在测{label.replace('测速', '速度')}</h2><p className="text-xs leading-5 text-muted-foreground">{job.nodeCount} 个节点，从「{job.backend.name}」测，已用 {took(now - Date.parse(job.startedAt))}</p></div>
      </div>
      <ProgressBar done={job.completed} total={job.total} />
      <div className="grid gap-1 text-sm">
        {job.stage?.count > 1 && <p>第 {job.stage.index} 轮，共 {job.stage.count} 轮：{job.stage.label}</p>}
        <p className="truncate text-muted-foreground">{job.current ? `刚测完：${job.current}` : job.queuing ? `排队中，前面还有 ${job.queuing} 个` : '正在等第一个结果…'}</p>
      </div>
      <Warnings list={job.warnings} />
      <Button variant="outline" className="h-11" onClick={stop} disabled={stopping}>{stopping ? <LoaderCircle className="animate-spin" /> : <Square />}停止</Button>
    </div>
  </Card>;
}

function Warnings({ list }) {
  if (!list?.length) return null;
  return <Callout tone="warning" icon={TriangleAlert}>{list.map(text => <div key={text} className="break-words leading-6">{plainWarning(text)}</div>)}</Callout>;
}

function Problem({ title, job }) {
  const reason = plainReason(job.error);
  const extra = (job.warnings || []).filter(text => !job.error || !text.endsWith(job.error));
  return <>
    <Callout tone="danger" icon={TriangleAlert} title={title}>
      <div className="break-words">{reason}</div>
      {job.error && reason !== job.error && <details className="mt-1"><summary className="cursor-pointer">原始信息</summary><div className="break-words">{job.error}</div></details>}
    </Callout>
    <Warnings list={extra} />
  </>;
}

const unfinished = item => (item.status === 'failed' ? '没测完' : item.status === 'cancelled' ? '中途停止' : '');

function Result({ item, sort, setSort }) {
  const { label } = testOf(item.preset);
  const usedSort = item.preset === 'topology' || (sort === 'speed' && item.preset !== 'speed') ? '' : sort;
  const url = `/api/deep-tests/${item.id}/report.png?t=${encodeURIComponent(item.finishedAt || '')}${usedSort ? `&sort=${usedSort}` : ''}`;
  return <ReportViewer key={item.id} src={url} downloadHref={`${url}&download=1`} alt={`${label} · ${item.backend.name} · ${formatTime(item.startedAt)}`}
    toolbar={<><div className="truncate text-sm font-semibold">{label} · {item.backend.name}</div>
      <div className="text-xs leading-5 text-muted-foreground">{formatTime(item.startedAt)} · {item.nodeCount} 个节点 · {took(item.durationMs)}{item.trafficBytes ? ` · 用了 ${traffic(item.trafficBytes)}` : ''}{unfinished(item) ? ` · ${unfinished(item)}，测了 ${item.completed} / ${item.total}` : ''}</div></>}
    controls={item.preset !== 'topology' && <Select value={usedSort} onChange={setSort} className="w-40" aria-label="排序"><option value="">按原来的顺序</option><option value="rtt">延迟低的在前</option><option value="http">打开网页快的在前</option>{item.preset === 'speed' && <option value="speed">速度快的在前</option>}</Select>} />;
}

function HistoryList({ list, shownId, onOpen, onRemove }) {
  const [all, setAll] = useState(false);
  const rows = all ? list : list.slice(0, HISTORY_SHORT);
  return <Card title="以前的测试" description={list.length >= 30 ? '只保留最近 30 次' : undefined}>
    <div className="mt-2 divide-y border-t">{rows.map(item => {
      const { label, icon: Icon } = testOf(item.preset);
      return <div key={item.id} className={cn('flex items-center gap-1 pr-3', item.id === shownId && 'bg-muted/60')}>
        <button type="button" onClick={() => onOpen(item)} aria-current={item.id === shownId || undefined} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-5 text-left hover:bg-muted/40">
          <Icon className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{label} · {item.backend.name}</span><span className="block text-xs leading-5 text-muted-foreground">{formatTime(item.startedAt)} · {item.nodeCount} 个节点</span></span>
          {unfinished(item) && <Badge variant={item.status === 'failed' ? 'danger' : 'warning'}>{unfinished(item)}</Badge>}
        </button>
        <Button size="icon" variant="ghost" className="text-muted-foreground hover:text-red-700" onClick={() => onRemove(item)} aria-label={`删除 ${formatTime(item.startedAt)} 的结果`}><Trash2 /></Button>
      </div>;
    })}</div>
    {list.length > HISTORY_SHORT && <button type="button" className="w-full border-t py-3 text-sm text-muted-foreground hover:text-foreground" onClick={() => setAll(!all)}>{all ? '收起' : `看全部 ${list.length} 次`}</button>}
  </Card>;
}
