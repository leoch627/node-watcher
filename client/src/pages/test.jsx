// Deep tests: pick a test, a miaospeed backend and the nodes (a visible checklist), run, and view /
// download the PNG report. Settings on the left, progress, report and history on the right.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Gauge, History, LoaderCircle, LockOpen, Network, Play, Search, Settings2, Square, Timer, Trash2, TriangleAlert, Zap } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, backendTypeLabels, formatTime, mainDelay, readStored, readStoredJSON, Select, writeStored } from '@/lib/shared';
import { ReportViewer } from '@/report-viewer';

const PRESETS = [
  { key: 'latency', label: '延迟', icon: Timer, hint: 'RTT / HTTP 延迟 + UDP NAT 类型' },
  { key: 'speed', label: '测速', icon: Gauge, hint: '下载 / 上传速度，消耗流量' },
  { key: 'topology', label: '拓扑', icon: Network, hint: '入口与落地的地区、ASN、复用' },
  { key: 'unlock', label: '解锁', icon: LockOpen, hint: '流媒体 / AI 等解锁情况' }
];
const presetIcon = key => PRESETS.find(item => item.key === key)?.icon || Zap;
const speedModeLabels = { 'download-single': '单线程下载', 'download-multi': '多线程下载', 'upload-single': '单线程上传', 'upload-multi': '多线程上传' };
const sourceLabels = { auto: '自动（微软/谷歌）', fast: 'Fast.com', cloudflare: 'Cloudflare', cachefly: 'CacheFly' };
const uploadLabels = { auto: '自动（Cloudflare）', cloudflare: 'Cloudflare' };
const statusLabels = { running: '进行中', completed: '完成', failed: '失败', cancelled: '已取消' };
const statusVariants = { running: 'outline', completed: 'success', failed: 'danger', cancelled: 'warning' };

function compile(pattern) {
  const text = String(pattern || '').trim();
  if (!text) return null;
  try { return new RegExp(text, 'i'); } catch { return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); }
}

const seconds = ms => {
  const total = Math.round((ms || 0) / 1000);
  return total >= 60 ? `${Math.floor(total / 60)}分${total % 60}秒` : `${total}秒`;
};

function Step({ index, title, aside, children }) {
  return <div className="grid gap-2.5">
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2 text-sm font-semibold"><span className="flex size-5 items-center justify-center rounded-full bg-foreground text-[11px] font-semibold text-background">{index}</span>{title}</div>
      {aside}
    </div>
    {children}
  </div>;
}

function NodePicker({ nodes, sources, scope, setScope, include, setInclude, exclude, setExclude, unchecked, setUnchecked, preselected, oneRtt, disabled }) {
  const [advanced, setAdvanced] = useState(Boolean(exclude));
  const counts = useMemo(() => {
    const map = new Map();
    for (const node of nodes) map.set(node.node.source?.id, (map.get(node.node.source?.id) || 0) + 1);
    return map;
  }, [nodes]);
  const inc = compile(include);
  const exc = compile(exclude);
  const candidates = nodes.filter(({ node }) => (scope === '__selected__' ? preselected.has(node.id) : scope === 'all' || node.source?.id === scope)
    && (!inc || inc.test(node.name)) && (!exc || !exc.test(node.name)));
  const chosen = candidates.filter(({ node }) => !unchecked.has(node.id));
  const toggle = id => setUnchecked(current => { const next = new Set(current); next.has(id) ? next.delete(id) : next.add(id); return next; });
  const setAll = on => setUnchecked(current => {
    const next = new Set(current);
    for (const { node } of candidates) { if (on) next.delete(node.id); else next.add(node.id); }
    return next;
  });
  const chip = (key, label, count) => <button key={key} type="button" disabled={disabled} onClick={() => setScope(key)}
    className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors ${scope === key ? 'border-foreground bg-foreground text-background' : 'bg-background hover:bg-muted'}`}>
    {label}<span className={scope === key ? 'text-background/70' : 'text-muted-foreground'}>{count}</span>
  </button>;
  return <div className="grid gap-2.5">
    <div className="flex flex-wrap gap-1.5">
      {preselected.size > 0 && chip('__selected__', '节点页勾选的', preselected.size)}
      {chip('all', '全部', nodes.length)}
      {sources.map(source => counts.get(source.id) ? chip(source.id, source.name, counts.get(source.id)) : null)}
    </div>
    <div className="relative"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" value={include} onChange={e => setInclude(e.target.value)} placeholder="筛选：关键字或正则，如 香港|HK" disabled={disabled} /></div>
    {advanced ? <Input value={exclude} onChange={e => setExclude(e.target.value)} placeholder="排除：如 剩余|到期|官网" disabled={disabled} />
      : <button type="button" className="justify-self-start text-xs text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-foreground" onClick={() => setAdvanced(true)}>+ 添加排除条件</button>}
    <div className="overflow-hidden rounded-md border">
      <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-1.5 text-xs">
        <span className="text-muted-foreground">已选 <span className={`font-semibold tabular-nums ${chosen.length ? 'text-foreground' : 'text-red-700'}`}>{chosen.length}</span> / {candidates.length}</span>
        <span className="flex gap-1"><Button size="sm" variant="ghost" className="h-6" onClick={() => setAll(true)} disabled={disabled}>全选</Button><Button size="sm" variant="ghost" className="h-6" onClick={() => setAll(false)} disabled={disabled}>全不选</Button></span>
      </div>
      <div className="max-h-64 overflow-y-auto">
        {candidates.length === 0 && <div className="py-8 text-center text-xs text-muted-foreground">没有符合条件的节点</div>}
        {candidates.map(status => {
          const delay = status.online ? mainDelay(status, oneRtt) : null;
          return <label key={status.node.id} className={`flex cursor-pointer items-center gap-2.5 border-b px-3 py-1.5 text-sm last:border-b-0 hover:bg-muted/40 ${unchecked.has(status.node.id) ? 'text-muted-foreground' : ''}`}>
            <input type="checkbox" className="size-4 shrink-0 accent-zinc-900" checked={!unchecked.has(status.node.id)} onChange={() => toggle(status.node.id)} disabled={disabled} />
            <span className={`size-1.5 shrink-0 rounded-full ${status.online === true ? 'bg-emerald-500' : status.online === false ? 'bg-red-500' : 'bg-zinc-300'}`} />
            <span className="min-w-0 flex-1 truncate" title={status.node.name}>{status.node.name}</span>
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">{status.online === false ? '离线' : delay != null ? `${delay}ms` : ''}</span>
          </label>;
        })}
      </div>
    </div>
  </div>;
}

export function DeepTestView({ subscriptions, imports, nodes = [], selectedIds = new Set(), defaultUseSelected = false, onConsumedSelected, oneRtt, onOpenSettings, notify }) {
  const [data, setData] = useState({ current: null, history: [], presets: {}, backends: [], downloadSources: [], uploadSources: [] });
  const [loaded, setLoaded] = useState(false);
  const [preset, setPreset] = useState(() => readStored('nw-deep-preset', 'latency'));
  const [backendId, setBackendId] = useState(() => readStored('nw-deep-backend', ''));
  const [scope, setScope] = useState(() => (defaultUseSelected && selectedIds.size > 0 ? '__selected__' : 'all'));
  const [include, setInclude] = useState('');
  const [exclude, setExclude] = useState('');
  const [unchecked, setUnchecked] = useState(() => new Set());
  const [preselected, setPreselected] = useState(() => new Set(defaultUseSelected ? selectedIds : []));
  const [unlockScripts, setUnlockScripts] = useState(null);
  const [speed, setSpeed] = useState(() => {
    const stored = { duration: 5, multiThreads: 8, downloadSource: 'auto', uploadSource: 'auto', ...readStoredJSON('nw-deep-speed') };
    return { ...stored, modes: Array.isArray(stored.modes) ? stored.modes.filter(mode => speedModeLabels[mode]) : ['download-single'] };
  });
  const [viewId, setViewId] = useState(null);
  const [sort, setSort] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const viewerRef = useRef(null);
  const running = data.current?.status === 'running';
  const wasRunning = useRef(false);

  useEffect(() => {
    if (defaultUseSelected && selectedIds.size > 0) {
      setPreselected(new Set(selectedIds));
      setScope('__selected__');
      onConsumedSelected?.();
    }
  }, [defaultUseSelected]);
  const load = async () => {
    try { setData(await api('/api/deep-tests')); setLoaded(true); } catch (error) { notify(error.message, true); }
  };
  useEffect(() => { load(); api('/api/unlock').then(result => setUnlockScripts(result.settings.scripts.map(id => result.scripts.find(item => item.id === id)?.name || id))).catch(() => setUnlockScripts([])); }, []);
  useEffect(() => { const timer = setInterval(load, running ? 1500 : 10000); return () => clearInterval(timer); }, [running]);
  useEffect(() => { if (!running) return undefined; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [running]);
  useEffect(() => {
    if (running) {
      wasRunning.current = true;
      setPreset(data.current.preset);
      setBackendId(data.current.backend.id);
    } else if (wasRunning.current) {
      wasRunning.current = false;
      setViewId(null);
    }
  }, [running, data.current?.id]);

  const backends = data.backends.filter(item => item.enabled);
  const backend = backends.find(item => item.id === backendId) || backends.find(item => item.online) || backends[0];
  const sources = [...subscriptions, ...imports].map(item => ({ id: item.id, name: item.name }));
  const active = useMemo(() => nodes.filter(item => !item.node.retired), [nodes]);
  const inc = compile(include);
  const exc = compile(exclude);
  const chosen = active.filter(({ node }) => (scope === '__selected__' ? preselected.has(node.id) : scope === 'all' || node.source?.id === scope)
    && (!inc || inc.test(node.name)) && (!exc || !exc.test(node.name)) && !unchecked.has(node.id));
  const shown = data.history.find(item => item.id === viewId) || data.history[0];
  const current = data.current;

  const blocker = !backend ? '没有可用的 miaospeed 后端，请先在「设置」中添加'
    : backend.online === false ? `后端 ${backend.name} 离线`
      : chosen.length === 0 ? '至少选择一个节点'
        : preset === 'speed' && !speed.modes.length ? '至少选择一种测速方式' : '';

  const start = async () => {
    if (blocker) return notify(blocker, true);
    if (preset === 'speed' && !confirm(`测速会消耗大量流量（每个节点每轮约 时长 × 带宽，千兆节点 5 秒约 600MB）。\n本次：${chosen.length} 个节点 × ${speed.modes.length} 轮，确定开始？`)) return;
    setBusy(true);
    try {
      writeStored('nw-deep-preset', preset); writeStored('nw-deep-backend', backend.id);
      if (preset === 'speed') writeStored('nw-deep-speed', JSON.stringify(speed));
      await api('/api/deep-tests', {
        method: 'POST',
        body: JSON.stringify({
          preset, backendId: backend.id, nodeIds: chosen.map(item => item.node.id),
          sourceId: scope !== 'all' && scope !== '__selected__' ? scope : undefined,
          include, exclude, options: preset === 'speed' ? speed : {}
        })
      });
      setViewId(null);
      await load();
    } catch (error) { notify(error.message, true); } finally { setBusy(false); }
  };
  const cancel = async () => { try { await api(`/api/deep-tests/${current.id}/cancel`, { method: 'POST', body: '{}' }); await load(); } catch (error) { notify(error.message, true); } };
  const remove = async item => { if (!confirm('删除这条测试记录？')) return; try { await api(`/api/deep-tests/${item.id}`, { method: 'DELETE' }); if (viewId === item.id) setViewId(null); await load(); } catch (error) { notify(error.message, true); } };
  const open = item => {
    setViewId(item.id);
    if (window.innerWidth < 1280) viewerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const reportUrl = item => `/api/deep-tests/${item.id}/report.png?t=${encodeURIComponent(item.finishedAt || '')}${sort ? `&sort=${sort}` : ''}`;
  const toggleMode = mode => setSpeed(s => ({ ...s, modes: s.modes.includes(mode) ? s.modes.filter(item => item !== mode) : [...s.modes, mode] }));
  const presetLabel = PRESETS.find(item => item.key === preset)?.label;

  return <div className="grid items-start gap-6 xl:grid-cols-[400px_minmax(0,1fr)]">
    <section className="flex flex-col rounded-lg border bg-card shadow-sm xl:sticky xl:top-6 xl:max-h-[calc(100vh-8.5rem)]">
      <div className="grid gap-6 p-5 xl:min-h-0 xl:overflow-y-auto">
      <Step index={1} title="测试类型">
        <div className="grid grid-cols-2 gap-2">
          {PRESETS.map(item => {
            const Icon = item.icon;
            const selected = preset === item.key;
            return <button key={item.key} type="button" disabled={running} onClick={() => setPreset(item.key)}
              className={`flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors disabled:opacity-60 ${selected ? 'border-foreground bg-foreground/[0.03] ring-1 ring-foreground' : 'hover:bg-muted/50'}`}>
              <Icon className={`mt-0.5 size-4 shrink-0 ${selected ? '' : 'text-muted-foreground'}`} />
              <span className="min-w-0"><span className="block text-sm font-medium">{item.label}</span><span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">{item.hint}</span></span>
            </button>;
          })}
        </div>
      </Step>

      <Step index={2} title="测试后端">
        {backends.length === 0 ? <div className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">{loaded ? <>还没有可用后端，<button type="button" className="underline" onClick={onOpenSettings}>去设置添加</button></> : '加载中…'}</div>
          : <div className="grid gap-1.5">{backends.map(item => {
            const selected = backend?.id === item.id;
            return <button key={item.id} type="button" disabled={running || item.online === false} onClick={() => setBackendId(item.id)}
              className={`flex items-center gap-2.5 rounded-md border px-3 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${selected ? 'border-foreground ring-1 ring-foreground' : 'hover:bg-muted/50'}`}>
              <span className={`size-2 shrink-0 rounded-full ${item.online ? 'bg-emerald-500' : item.online === false ? 'bg-red-500' : 'bg-zinc-300'}`} />
              <span className="min-w-0 flex-1 truncate font-medium">{item.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{backendTypeLabels[item.type]}{item.online === false ? ' · 离线' : item.version ? ` · ${item.version}` : ''}</span>
              {selected && <Check className="size-4 shrink-0" />}
            </button>;
          })}</div>}
      </Step>

      <Step index={3} title="测试节点">
        <NodePicker nodes={active} sources={sources} scope={scope} setScope={setScope} include={include} setInclude={setInclude} exclude={exclude} setExclude={setExclude}
          unchecked={unchecked} setUnchecked={setUnchecked} preselected={preselected} oneRtt={oneRtt} disabled={running} />
      </Step>

      {preset === 'speed' && <Step index={4} title="测速方式">
        <div className="grid grid-cols-2 gap-1.5">{Object.entries(speedModeLabels).map(([mode, label]) => {
          const on = speed.modes.includes(mode);
          return <button key={mode} type="button" disabled={running} onClick={() => toggleMode(mode)} className={`flex h-9 items-center justify-center gap-1.5 rounded-md border text-sm transition-colors ${on ? 'border-foreground bg-foreground text-background' : 'hover:bg-muted/50'}`}>
            {on && <Check className="size-3.5" />}{mode.endsWith('multi') ? label.replace('多', `${speed.multiThreads || 8} `) : label}
          </button>;
        })}</div>
        <div className="grid grid-cols-2 gap-2.5">
          <label className="grid gap-1 text-xs font-medium text-muted-foreground">每轮时长（秒）<Input type="number" min={1} max={30} value={speed.duration} onChange={e => setSpeed(s => ({ ...s, duration: Number(e.target.value) }))} disabled={running} /></label>
          <label className="grid gap-1 text-xs font-medium text-muted-foreground">多线程数<Input type="number" min={2} max={32} value={speed.multiThreads} onChange={e => setSpeed(s => ({ ...s, multiThreads: Number(e.target.value) }))} disabled={running} /></label>
          <label className="grid gap-1 text-xs font-medium text-muted-foreground">下载文件<Select value={speed.downloadSource} onChange={value => setSpeed(s => ({ ...s, downloadSource: value }))} disabled={running}>{(data.downloadSources.length ? data.downloadSources : ['auto']).map(key => <option key={key} value={key}>{sourceLabels[key] || key}</option>)}</Select></label>
          <label className="grid gap-1 text-xs font-medium text-muted-foreground">上传地址<Select value={speed.uploadSource} onChange={value => setSpeed(s => ({ ...s, uploadSource: value }))} disabled={running}>{(data.uploadSources?.length ? data.uploadSources : ['auto']).map(key => <option key={key} value={key}>{uploadLabels[key] || key}</option>)}</Select></label>
        </div>
        {speed.modes.some(mode => mode.startsWith('upload')) && <p className="text-xs text-muted-foreground">上传测速需要后端以 <code className="font-mono">-upload</code> 启动（本机和面板生成的部署命令已带上）。</p>}
      </Step>}

      {preset === 'unlock' && <Step index={4} title="解锁项目" aside={<Button size="sm" variant="ghost" onClick={onOpenSettings}><Settings2 />修改</Button>}>
        <div className="flex flex-wrap gap-1.5">{unlockScripts === null ? <span className="text-xs text-muted-foreground">加载中…</span> : unlockScripts.length ? unlockScripts.map(name => <Badge key={name} variant="outline">{name}</Badge>) : <span className="text-xs text-muted-foreground">使用默认项目</span>}</div>
      </Step>}

      </div>
      <div className="grid gap-2 border-t bg-card px-5 py-4">
        {running ? <Button variant="outline" className="h-10" onClick={cancel}><Square />停止当前测试</Button>
          : <Button className="h-10" onClick={start} disabled={busy || Boolean(blocker)}>{busy ? <LoaderCircle className="animate-spin" /> : <Play />}开始{presetLabel}测试{chosen.length ? ` · ${chosen.length} 个节点` : ''}</Button>}
        {!running && blocker && <p className="text-center text-xs text-muted-foreground">{blocker}</p>}
        {!running && !blocker && preset === 'speed' && <p className="flex items-center justify-center gap-1.5 text-xs text-amber-700"><TriangleAlert className="size-3.5" />{chosen.length} 个节点 × {speed.modes.length} 轮，会消耗大量流量</p>}
      </div>
    </section>

    <div className="grid min-w-0 gap-6">
      {current && running && <RunningCard job={current} now={now} onCancel={cancel} />}
      {current && !running && current.status === 'failed' && <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">上次测试失败：{current.error}</div>}
      {current && current.warnings?.length > 0 && <div className="grid gap-1 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{current.warnings.map(text => <div key={text}>{text}</div>)}</div>}

      <div ref={viewerRef} className="scroll-mt-20">
        {shown ? <ReportViewer key={shown.id} src={reportUrl(shown)} downloadHref={`${reportUrl(shown)}&download=1`} alt={`${shown.label} · ${shown.backend.name} · ${formatTime(shown.startedAt)}`}
          toolbar={<div className="flex min-w-0 items-center gap-3">
            <div className="min-w-0"><div className="truncate text-sm font-semibold">{shown.label} · {shown.backend.name}</div><div className="truncate text-xs text-muted-foreground">{formatTime(shown.startedAt)} · {shown.nodeCount} 个节点 · {seconds(shown.durationMs)}{shown.status !== 'completed' ? ` · ${statusLabels[shown.status]} ${shown.completed}/${shown.total}` : ''}</div></div>
            {shown.preset !== 'topology' && <Select value={sort} onChange={setSort} className="w-32 shrink-0" aria-label="排序"><option value="">原始顺序</option><option value="rtt">按 RTT</option><option value="http">按 HTTP 延迟</option>{shown.preset === 'speed' && <option value="speed">按平均速度</option>}</Select>}
          </div>} />
          : <div className="flex min-h-64 flex-col items-center justify-center gap-2 rounded-lg border border-dashed bg-card px-6 py-16 text-center">
            <Zap className="size-6 text-muted-foreground" />
            <div className="text-sm font-medium">{loaded ? '还没有测试报告' : '加载中…'}</div>
            {loaded && <div className="max-w-sm text-xs text-muted-foreground">在左侧选择测试类型、后端和节点，点击开始。完成后报告会显示在这里，可以全屏查看或下载 PNG。</div>}
          </div>}
      </div>

      {data.history.length > 0 && <section>
        <h2 className="mb-2.5 flex items-center gap-2 text-sm font-semibold"><History className="size-4" />测试记录<span className="font-normal text-muted-foreground">（保留最近 30 条）</span></h2>
        <div className="divide-y overflow-hidden rounded-lg border bg-card shadow-sm">
          {data.history.map(item => {
            const Icon = presetIcon(item.preset);
            const selected = shown?.id === item.id;
            return <div key={item.id} className={`group flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/40 ${selected ? 'bg-muted/60' : ''}`} onClick={() => open(item)}>
              <span className={`flex size-8 shrink-0 items-center justify-center rounded-md border ${selected ? 'border-foreground bg-foreground text-background' : 'bg-muted/40'}`}><Icon className="size-4" /></span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-sm"><span className="font-medium">{item.label}</span><span className="truncate text-muted-foreground">{item.backend.name}</span></div>
                <div className="text-xs tabular-nums text-muted-foreground">{formatTime(item.startedAt)} · {item.nodeCount} 个节点 · {seconds(item.durationMs)}</div>
              </div>
              {item.status !== 'completed' && <Badge variant={statusVariants[item.status] || 'outline'}>{statusLabels[item.status] || item.status}</Badge>}
              <Button size="icon" variant="ghost" className="size-8 text-muted-foreground opacity-60 hover:text-red-700 group-hover:opacity-100" onClick={event => { event.stopPropagation(); remove(item); }} aria-label="删除记录"><Trash2 /></Button>
            </div>;
          })}
        </div>
      </section>}
    </div>
  </div>;
}

function RunningCard({ job, now, onCancel }) {
  const percent = job.total ? Math.round((job.completed / job.total) * 100) : 0;
  const Icon = presetIcon(job.preset);
  return <section className="rounded-lg border bg-card p-5 shadow-sm">
    <div className="flex items-start gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-foreground text-background"><Icon className="size-5" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 text-sm"><span className="font-semibold">{job.label}进行中</span><span className="text-muted-foreground">{job.backend.name} · {job.nodeCount} 个节点 · 已用 {seconds(now - Date.parse(job.startedAt))}</span></div>
        <div className="mt-1 truncate text-xs text-muted-foreground">
          {job.stage && job.stage.count > 1 ? `第 ${job.stage.index}/${job.stage.count} 轮 ${job.stage.label} · ` : ''}
          {job.current ? `刚完成：${job.current}` : job.queuing ? `排队中（前面 ${job.queuing} 个任务）` : '等待后端返回结果…'}
        </div>
      </div>
      <Button size="sm" variant="outline" onClick={onCancel}><Square />停止</Button>
    </div>
    <div className="mt-4 flex items-center gap-3">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-200"><div className="h-full rounded-full bg-zinc-900 transition-all" style={{ width: `${percent}%` }} /></div>
      <span className="w-20 text-right font-mono text-xs tabular-nums">{job.completed}/{job.total}</span>
    </div>
  </section>;
}

export function TestPage() {
  return null;
}
