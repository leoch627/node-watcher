import { useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { useApp } from '@/lib/app';
import { api } from '@/lib/shared';
import { Advanced, Card, ChoiceRow, Row, Rows, SwitchRow } from '@/lib/ui';

// Settings that save themselves. `send(patch)` writes only what changed; writes go out one after the
// other, so the last choice always wins. `local` lies over the server's values while the page is
// open, so a refresh that started before a save cannot bring the old value back.
export function useAutoSave(send, { after } = {}) {
  const { reload, notify } = useApp();
  const [local, setLocal] = useState({});
  const state = useRef({ queue: Promise.resolve(), count: 0, latest: {}, confirmed: {} }).current;
  // Resolves to null, or to the error. With its own `send`, the caller reports the outcome itself.
  const save = (patch, ownSend) => {
    const keys = Object.keys(patch);
    const version = ++state.count;
    for (const key of keys) state.latest[key] = version;
    setLocal(current => ({ ...current, ...patch }));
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
        if (!ownSend) notify(`没保存成功：${error.message}`, true);
        return error;
      }
      Object.assign(state.confirmed, patch);
      if (!ownSend) notify('已保存');
      Promise.resolve((after || reload)()).catch(() => {});
      return null;
    });
    state.queue = run;
    return run;
  };
  return { local, save };
}

const MONITORING_DEFAULTS = {
  checkIntervalMinutes: 5, timeoutSeconds: 10, retryAttempts: 1, failureThreshold: 2, recoveryThreshold: 2, notifyRecovery: true,
  flapDetection: true, flapCount: 3, flapWindowMinutes: 60, subscriptionRefreshMinutes: 30, pruneRemovedNodes: false,
  customHealthCheckUrl: '', unifiedDelay: true
};

export function useMonitoring() {
  const { monitoring } = useApp();
  const { local, save } = useAutoSave(patch => api('/api/system/monitoring', { method: 'PUT', body: JSON.stringify(patch) }));
  return { values: { ...MONITORING_DEFAULTS, ...monitoring, ...local }, save };
}

// 90 -> "1 小时 30 分钟"
export function minutesText(total) {
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const minutes = total % 60;
  return [days && `${days} 天`, hours && `${hours} 小时`, minutes && `${minutes} 分钟`].filter(Boolean).join(' ');
}

// Saves on Enter or when the cursor leaves. `parse` throws on a bad entry, which puts the old value back.
function CommitInput({ value, parse, onSave, ...props }) {
  const { notify } = useApp();
  const [draft, setDraft] = useState(null);
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    if (draft.trim() === String(value)) return;
    try {
      const next = parse(draft.trim());
      if (next !== value) onSave(next);
    } catch (error) { notify(`${error.message}，已恢复原来的值`, true); }
  };
  return <Input {...props} value={draft ?? String(value)} onChange={event => setDraft(event.target.value)} onBlur={commit}
    onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }} />;
}

export function NumberInput({ min, max, ...props }) {
  return <CommitInput {...props} inputMode="numeric" className="w-16 text-center" parse={text => {
    const number = Number(text);
    if (!text || !Number.isInteger(number) || number < min || number > max) throw new Error(`请填 ${min} 到 ${max} 之间的整数`);
    return number;
  }} />;
}

export function NumberRow({ title, hint, unit, ...props }) {
  return <Row title={title} hint={hint}><NumberInput aria-label={title} {...props} /><span className="text-sm text-muted-foreground">{unit}</span></Row>;
}

function parseUrl(text) {
  if (!text) return '';
  let url = null;
  try { url = new URL(text); } catch { /* reported below */ }
  if (!url || !['http:', 'https:'].includes(url.protocol)) throw new Error('网址要以 http:// 或 https:// 开头');
  return text;
}

const PRUNE_WARNING = '改成「一起删掉」？\n\n以后订阅里没有的节点会直接从列表消失。现在标着「已不在订阅里」的节点也会马上删掉。';

export function AdvancedSettings() {
  const { values, save } = useMonitoring();
  const set = key => value => save({ [key]: value });
  return <Card>
    <Rows>
      <ChoiceRow title="多久检测一次" hint={`节点连不上约 ${minutesText(values.checkIntervalMinutes * values.failureThreshold)}后提醒你`} value={values.checkIntervalMinutes}
        options={[1, 3, 5, 10, 30, 60].map(item => [item, `${minutesText(item)}${item === 5 ? '（推荐）' : ''}`])} format={minutesText} onChange={set('checkIntervalMinutes')} />
      <ChoiceRow title="订阅多久更新一次" value={values.subscriptionRefreshMinutes}
        options={[15, 30, 60, 360, 1440].map(item => [item, minutesText(item)])} format={minutesText} onChange={set('subscriptionRefreshMinutes')} />
      <ChoiceRow title="订阅里删掉的节点怎么办" value={values.pruneRemovedNodes} options={[[false, '保留在列表里'], [true, '一起删掉']]}
        onChange={value => { if (!value || confirm(PRUNE_WARNING)) save({ pruneRemovedNodes: value }); }} />
    </Rows>
    <Advanced title="技术参数"><Rows>
      <NumberRow title="测一个节点最多等多久" hint="超过就算这次连不上" unit="秒" value={values.timeoutSeconds} min={1} max={10} onSave={set('timeoutSeconds')} />
      <NumberRow title="没测通时再试几次" unit="次" value={values.retryAttempts} min={0} max={3} onSave={set('retryAttempts')} />
      <SwitchRow title="延迟只算来回一趟的时间" hint="和 Clash 的「统一延迟」一样；关掉会加上建立连接的时间，数字更大" checked={values.unifiedDelay !== false} onChange={set('unifiedDelay')} />
      <Row title="用哪个网址测节点" hint="留空就用默认网址"><CommitInput aria-label="用哪个网址测节点" type="url" className="w-72 max-w-[calc(100vw-5rem)]" placeholder="http://www.gstatic.com/generate_204"
        value={values.customHealthCheckUrl || ''} parse={parseUrl} onSave={set('customHealthCheckUrl')} /></Row>
    </Rows></Advanced>
  </Card>;
}
