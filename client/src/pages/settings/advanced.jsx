import { useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useApp } from '@/lib/app';
import { duration } from '@/lib/explain';
import { api, Select } from '@/lib/shared';
import { Panel } from '@/lib/ui';
import { cn } from '@/lib/utils';

// Settings that save themselves. `send(patch)` writes only what changed; writes go out one after the
// other, so the last choice always wins. `local` lies over the server's values while the page is
// open, so a refresh that started before a save cannot bring the old value back. `status` holds one
// entry per key: { state: 'saving' | 'saved' | 'error', text }. `quiet`: the page shows it, no toast.
export function useAutoSave(send, { after, quiet = false } = {}) {
  const { reload, notify } = useApp();
  const [local, setLocal] = useState({});
  const [status, setStatus] = useState({});
  const state = useRef({ queue: Promise.resolve(), count: 0, latest: {}, confirmed: {} }).current;
  // Resolves to null, or to the error. With its own `send`, the caller reports the outcome itself.
  const save = (patch, ownSend) => {
    const keys = Object.keys(patch);
    const version = ++state.count;
    for (const key of keys) state.latest[key] = version;
    setLocal(current => ({ ...current, ...patch }));
    const mark = (list, value) => setStatus(current => ({ ...current, ...Object.fromEntries(list.map(key => [key, value])) }));
    mark(keys, { state: 'saving' });
    const run = state.queue.then(async () => {
      const newest = () => keys.filter(key => state.latest[key] === version);
      if (!ownSend && !newest().length) return null;
      try {
        await (ownSend || send)(patch);
      } catch (error) {
        const back = newest();
        setLocal(current => {
          const next = { ...current };
          for (const key of back) {
            if (key in state.confirmed) next[key] = state.confirmed[key];
            else delete next[key];
          }
          return next;
        });
        mark(back, { state: 'error', text: error.message });
        if (!ownSend && !quiet) notify(`保存失败：${error.message}`, true);
        return error;
      }
      Object.assign(state.confirmed, patch);
      mark(newest(), { state: 'saved' });
      if (!ownSend && !quiet) notify('已保存');
      Promise.resolve((after || reload)()).catch(() => {});
      return null;
    });
    state.queue = run;
    return run;
  };
  return { local, save, status };
}

const MONITORING_DEFAULTS = {
  checkIntervalMinutes: 5, timeoutSeconds: 10, retryAttempts: 1, failureThreshold: 2, recoveryThreshold: 2, notifyRecovery: true,
  flapDetection: true, flapCount: 3, flapWindowMinutes: 60, mutedHosts: [], subscriptionRefreshMinutes: 30, pruneRemovedNodes: false,
  customHealthCheckUrl: '', unifiedDelay: true
};

function useMonitoring() {
  const { monitoring } = useApp();
  const { local, save, status } = useAutoSave(patch => api('/api/system/monitoring', { method: 'PUT', body: JSON.stringify(patch) }), { quiet: true });
  return { values: { ...MONITORING_DEFAULTS, ...monitoring, ...local }, save, status };
}

// One parameter: name, unit / range and what became of the last change, above its control.
export function Param({ label, unit, hint, status, error, className, children }) {
  const failure = error || (status?.state === 'error' ? status.text : '');
  return <div className={cn('grid min-w-0 content-start gap-1 text-xs', className)}>
    <div className="flex min-h-4 items-baseline justify-between gap-2">
      <span className="min-w-0 font-medium">{label}{unit && <span className="ml-1 font-normal text-muted-foreground">({unit})</span>}</span>
      {!failure && status?.state === 'saving' && <span className="shrink-0 text-[11px] text-muted-foreground">保存中</span>}
      {!failure && status?.state === 'saved' && <span role="status" className="shrink-0 text-[11px] text-emerald-700">已保存</span>}
    </div>
    {children}
    {/* Out of the flow: a field checked on blur must not move the button that is just being clicked. */}
    {failure ? <div className={cn('relative', hint && 'h-4')}><span role="alert" className="absolute inset-x-0 top-0 z-10 bg-card text-[11px] leading-4 break-words text-red-700">{failure}</span></div>
      : hint && <span className="text-[11px] leading-4 text-muted-foreground">{hint}</span>}
  </div>;
}

// Saves on Enter or when the cursor leaves; Esc drops the edit. `parse` throws on a bad entry, which
// stays in the box with its error and is not sent.
function CommitParam({ label, unit, hint, status, className, value, parse, onSave, ...props }) {
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  const commit = () => {
    if (draft === null) return;
    try {
      const next = parse(draft.trim());
      setDraft(null);
      setError('');
      if (next !== value) onSave(next);
    } catch (problem) { setError(`未保存：${problem.message}`); }
  };
  return <Param label={label} unit={unit} hint={hint} status={draft === null ? status : null} error={error} className={className}>
    <Input {...props} aria-label={label} aria-invalid={Boolean(error)} value={draft ?? String(value)} onChange={event => { setDraft(event.target.value); setError(''); }} onBlur={commit}
      className={cn('px-2 font-mono', error && 'border-red-400')}
      onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); commit(); }
        if (event.key === 'Escape') { setDraft(null); setError(''); }
      }} />
  </Param>;
}

export function NumberParam({ unit, min, max, ...props }) {
  return <CommitParam {...props} unit={`${unit ? `${unit}, ` : ''}${min}–${max}`} inputMode="numeric" parse={text => {
    const number = Number(text);
    if (!text || !Number.isInteger(number) || number < min || number > max) throw new Error(`必须是 ${min}–${max} 的整数`);
    return number;
  }} />;
}

export function SwitchParam({ label, hint, status, checked, onChange, disabled }) {
  return <Param label={label} hint={hint} status={status}>
    <div className="flex h-8 items-center gap-2"><Switch checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={label} /><span className="text-muted-foreground">{checked ? '开' : '关'}</span></div>
  </Param>;
}

function parseUrl(text) {
  if (!text) return '';
  let url = null;
  try { url = new URL(text); } catch { /* reported below */ }
  if (!url || !['http:', 'https:'].includes(url.protocol)) throw new Error('必须以 http:// 或 https:// 开头');
  return text;
}

function parseHosts(text) {
  const hosts = [...new Set(text.toLowerCase().split(/[\s,，]+/).filter(Boolean))];
  const bad = hosts.find(host => !/^[a-z0-9._:-]+$/.test(host));
  if (bad) throw new Error(`${bad} 不是域名或 IP`);
  return hosts.join(', ');
}

const Grid = ({ children }) => <div className="grid grid-cols-2 gap-x-4 gap-y-4 p-3 pb-4 sm:grid-cols-3 xl:grid-cols-4">{children}</div>;
const time = minutes => (minutes ? duration(minutes * 60000) : '0m');

// What the current values add up to. An outage starts somewhere between two checks, hence the ranges.
function derive(values) {
  const { checkIntervalMinutes: every, failureThreshold: fail, recoveryThreshold: pass, flapCount, flapWindowMinutes: span } = values;
  // One drop needs a failed and a successful check, so drops are at least two rounds apart.
  const mostDrops = Math.floor((span - 1) / (2 * every)) + 1;
  const flapping = values.flapDetection !== false;
  return [
    ['离线告警', `${time((fail - 1) * every)} – ${time(fail * every)}`, `(失败阈值 − 1) × 周期 – 失败阈值 × 周期 = ${fail} × ${every}m`],
    ['恢复通知', values.notifyRecovery === false ? '关' : `${time((pass - 1) * every)} – ${time(pass * every)}`, `(恢复阈值 − 1) × 周期 – 恢复阈值 × 周期 = ${pass} × ${every}m`],
    ['判定抖动', flapping ? `${time(span)} 内掉线 ≥ ${flapCount} 次` : '关', flapping ? `之后暂停该节点告警，${time(span)} 无状态变化后通知最终状态` : '每次离线 / 恢复都按阈值告警',
      flapping && mostDrops < flapCount ? `按当前周期，窗口内最多记到 ${mostDrops} 次掉线，不会触发` : ''],
    ['定时检测', `${Math.floor(1440 / every)} 次 / 天`, '每节点、每探针，1440 ÷ 周期'],
    ['订阅刷新', `${Math.floor(1440 / values.subscriptionRefreshMinutes)} 次 / 天`, '未单独设置间隔的订阅']
  ];
}

const PRUNE_WARNING = '开启后，已移出订阅的节点会立即从列表删除，之后刷新订阅时也会自动删除。继续？';

export function AdvancedSettings() {
  const { values, save, status } = useMonitoring();
  const bind = key => ({ value: values[key], status: status[key], onSave: value => save({ [key]: value }) });
  const toggle = key => ({ checked: values[key], status: status[key], onChange: value => save({ [key]: value }) });
  return <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 lg:grid-cols-[minmax(0,1fr)_19rem]">
    <div className="grid min-w-0 gap-3">
      <Panel title="巡检"><Grid>
        <NumberParam label="巡检周期" unit="分钟" min={1} max={1440} {...bind('checkIntervalMinutes')} />
        <NumberParam label="超时" unit="秒" min={1} max={10} {...bind('timeoutSeconds')} />
        <NumberParam label="重试次数" min={0} max={3} {...bind('retryAttempts')} />
        <Param label="延迟口径" status={status.unifiedDelay}>
          <Select aria-label="延迟口径" value={String(values.unifiedDelay !== false)} onChange={value => save({ unifiedDelay: value === 'true' })}><option value="true">1-RTT</option><option value="false">HTTP（含建连）</option></Select>
        </Param>
        <CommitParam className="col-span-full" label="探测 URL" type="url" autoCapitalize="none" placeholder="http://www.gstatic.com/generate_204" {...bind('customHealthCheckUrl')} value={values.customHealthCheckUrl || ''} parse={parseUrl} />
      </Grid></Panel>
      <Panel title="告警判定"><Grid>
        <NumberParam label="失败阈值" unit="次" min={1} max={10} {...bind('failureThreshold')} />
        <NumberParam label="恢复阈值" unit="次" min={1} max={10} {...bind('recoveryThreshold')} />
        <SwitchParam label="恢复通知" {...toggle('notifyRecovery')} />
        <SwitchParam label="抖动抑制" {...toggle('flapDetection')} />
        <NumberParam label="抖动窗口" unit="分钟" min={10} max={1440} {...bind('flapWindowMinutes')} />
        <NumberParam label="抖动次数" unit="次" min={2} max={10} {...bind('flapCount')} />
        <CommitParam className="col-span-full" label="静音入口" unit="域名 / IP，逗号分隔" hint="照常检测和记录日志，不推送离线 / 恢复 / 抖动，也不计入大面积故障比例" autoCapitalize="none" spellCheck={false} placeholder="cf.example.com"
          status={status.mutedHosts} value={(values.mutedHosts || []).join(', ')} parse={parseHosts} onSave={text => save({ mutedHosts: text ? text.split(', ') : [] })} />
      </Grid></Panel>
      <Panel title="订阅"><Grid>
        <NumberParam label="订阅刷新间隔" unit="分钟" min={1} max={1440} {...bind('subscriptionRefreshMinutes')} />
        <SwitchParam label="自动删除已移出订阅的节点" {...toggle('pruneRemovedNodes')} onChange={value => { if (!value || confirm(PRUNE_WARNING)) save({ pruneRemovedNodes: value }); }} />
      </Grid></Panel>
    </div>
    <Panel title="按当前参数推算"><dl className="divide-y text-xs">{derive(values).map(([label, value, formula, warning]) => <div key={label} className="px-3 py-2">
      <div className="flex items-baseline justify-between gap-3"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-mono tabular-nums">{value}</dd></div>
      <div className="mt-0.5 text-[11px] text-muted-foreground">{formula}</div>
      {warning && <div className="mt-0.5 text-[11px] text-amber-700">{warning}</div>}
    </div>)}</dl></Panel>
  </div>;
}
