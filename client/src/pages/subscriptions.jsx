import { useEffect, useState } from 'react';
import { ChevronDown, LoaderCircle, Pencil, Plus, RefreshCw, Rss, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useApp } from '@/lib/app';
import { ago } from '@/lib/explain';
import { api, formatTime, PageHeader, Select } from '@/lib/shared';
import { Advanced, Card, Dot, Empty, Field } from '@/lib/ui';
import { cn } from '@/lib/utils';

const ERRORS = [
  [/timeout|timed? ?out|ETIMEDOUT|ECONNABORTED/i, '对方一直没有回应'],
  [/ENOTFOUND/, '网址打不开，这个域名不存在'],
  [/EAI_AGAIN/, '查不到这个域名，面板的网络可能有问题'],
  [/ECONNREFUSED/, '对方拒绝了连接'],
  [/ECONNRESET|socket hang up|EPIPE/i, '连接中途断开了'],
  [/ENETUNREACH|EHOSTUNREACH/, '连不到对方的服务器'],
  [/certificate|CERT_|self.signed/i, '对方网站的安全证书有问题'],
  [/EPROTO|SSL|TLS/, '和对方建立不了安全连接'],
  [/maxContentLength/, '内容太大，不像是订阅'],
  [/redirects/i, '网址一直在跳转，打不开'],
  [/Invalid subscription URL|Invalid URL/i, '链接格式不对'],
  [/Unsupported node format|No supported nodes|Invalid Shadowsocks/i, '没有识别到能用的节点'],
  [/Failed to fetch|NetworkError|Load failed|Unexpected (token|end)|not valid JSON|JSON\.parse|^HTTP \d+$/i, '面板没有正常回应，稍后再试']
];

// Words a technical error for a person. Text that is already Chinese, or unknown, stays as it is.
export function humanError(raw) {
  const text = String(raw || '');
  if (/[\u4e00-\u9fff]/.test(text)) return text;
  const status = Number(/status code (\d{3})/.exec(text)?.[1]);
  if (status === 401 || status === 403) return `对方不让访问（${status}），链接可能失效了`;
  if (status === 404 || status === 410) return `链接失效了（${status}）`;
  if (status === 429) return '更新太频繁，对方暂时不让访问（429）';
  if (status >= 500) return `对方网站出故障了（${status}）`;
  if (status) return `对方没有给出内容（${status}）`;
  return ERRORS.find(([pattern]) => pattern.test(text))?.[1] || text || '原因不明';
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(0)} MB`;
  if (value < 1024 ** 4) return `${(value / 1024 ** 3).toFixed(value < 100 * 1024 ** 3 ? 1 : 0)} GB`;
  return `${(value / 1024 ** 4).toFixed(2)} TB`;
}

// "每 30 分钟", "每 6 小时", "每天"
function everyText(minutes) {
  if (minutes === 1440) return '每天';
  if (minutes % 1440 === 0) return `每 ${minutes / 1440} 天`;
  if (minutes === 60) return '每小时';
  if (minutes % 60 === 0) return `每 ${minutes / 60} 小时`;
  return `每 ${minutes} 分钟`;
}
const refreshText = (minutes, globalRefresh) => (minutes === 0 ? '不自动更新' : everyText(minutes ?? globalRefresh));

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

const splitLines = text => text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
const isLink = line => /^https?:\/\/\S+$/i.test(line);
// Nothing but web addresses is one subscription each; anything else is nodes.
function detectKind(text) {
  const lines = splitLines(text);
  if (!lines.length) return '';
  return lines.every(isLink) ? 'subscription' : 'nodes';
}
// http://user:pass@host:port or http://1.2.3.4:8080 is a proxy rather than a subscription.
function looksLikeProxy(link) {
  try {
    const url = new URL(link);
    return Boolean(url.username) || (Boolean(url.port) && url.pathname === '/' && !url.search);
  } catch { return false; }
}

// minutes: null follows the general setting, 0 never. Any other stored value stays selectable.
function RefreshField({ value, onChange, globalRefresh }) {
  const [custom, setCustom] = useState(false);
  const options = [60, 360, 1440];
  if (value && !options.includes(value) && !custom) options.push(value);
  return <div className="grid gap-2">
    <Field label="多久更新一次"><Select value={custom ? 'custom' : value === null ? 'default' : String(value)} onChange={picked => {
      setCustom(picked === 'custom');
      if (picked !== 'custom') onChange(picked === 'default' ? null : Number(picked)); else if (!value) onChange(720);
    }}>
      <option value="default">跟随默认（{everyText(globalRefresh)}）</option>
      {options.map(minutes => <option key={minutes} value={minutes}>{everyText(minutes)}</option>)}
      <option value="0">不自动更新</option>
      <option value="custom">自己填…</option>
    </Select></Field>
    {custom && <label className="flex items-center gap-2 text-sm">每<Input className="w-28" type="number" inputMode="numeric" min="1" max="10080" step="1" required aria-label="更新间隔（分钟）" value={value ?? ''} onChange={event => onChange(event.target.value === '' ? '' : Number(event.target.value))} />分钟</label>}
  </div>;
}

// How many nodes the pasted text holds, looked up while typing.
function usePreview(content, enabled) {
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    setPreview(null);
    if (!enabled || !content.trim()) return undefined;
    let active = true;
    const timer = setTimeout(() => {
      api('/api/imports/preview', { method: 'POST', body: JSON.stringify({ content }) })
        .then(data => { if (active) setPreview(data); })
        .catch(error => { if (active) setPreview({ failed: humanError(error.message) }); });
    }, 400);
    return () => { active = false; clearTimeout(timer); };
  }, [content, enabled]);
  return preview;
}

function PreviewLine({ preview }) {
  if (!preview) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />正在识别</p>;
  if (preview.failed) return <p className="text-sm text-red-700">{preview.failed}</p>;
  const { nodeCount, nodes = [], errors } = preview;
  if (!nodeCount) return <p className="text-sm text-red-700">没有识别到能用的节点，检查一下贴的内容</p>;
  const lines = errors.map(item => item.line).filter(Boolean);
  return <div className="min-w-0 text-sm">
    <p><span className="font-medium text-emerald-700">识别到 {nodeCount} 个节点</span>{errors.length > 0 && <span className="text-amber-700">，{errors.length >= 20 ? '至少 ' : ''}{errors.length} 行认不出{lines.length > 0 && lines.length <= 5 ? `（第 ${lines.join('、')} 行）` : ''}</span>}</p>
    <p className="mt-0.5 line-clamp-2 break-words text-xs leading-5 text-muted-foreground">{nodes.slice(0, 6).map(item => item.name).join('、')}{nodeCount > 6 ? ' 等' : ''}</p>
  </div>;
}

const PASTE_BOX = 'min-h-28 max-h-[40vh] break-all text-base sm:text-sm';

function AddDialog({ onClose, onSaved, globalRefresh, notify }) {
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [refresh, setRefresh] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const kind = detectKind(text);
  const links = kind === 'subscription' ? [...new Set(splitLines(text))] : [];
  const preview = usePreview(text, kind === 'nodes');
  const change = value => { setText(value); setError(''); };

  const submit = async event => {
    event.preventDefault(); setBusy(true); setError('');
    let left = links;
    try {
      if (kind === 'nodes') {
        await api('/api/imports', { method: 'POST', body: JSON.stringify({ name: name.trim() || '手动添加的节点', content: text }) });
      } else {
        for (const [index, url] of links.entries()) {
          const base = name.trim() || hostOf(url) || '订阅';
          await api('/api/subscriptions', { method: 'POST', body: JSON.stringify({ name: name.trim() && links.length > 1 ? `${base} ${index + 1}` : base, url, refreshMinutes: refresh }) });
          left = links.slice(index + 1);
        }
      }
      onClose(); await onSaved(); notify(kind === 'nodes' ? '节点已添加' : '订阅已添加');
    } catch (failure) {
      // Links added before the failure must not be added again by the next try.
      if (left.length && left.length < links.length) { setText(left.join('\n')); onSaved().catch(() => {}); }
      setError(humanError(failure.message));
    } finally { setBusy(false); }
  };

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent aria-describedby={undefined}><form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <DialogHeader><DialogTitle>添加订阅</DialogTitle></DialogHeader>
      <Field label="贴上订阅链接，或者节点链接、Clash 配置"><Textarea autoFocus rows={4} className={PASTE_BOX} spellCheck={false} autoCapitalize="none" value={text} onChange={event => change(event.target.value)} placeholder="https://…" /></Field>
      {kind === 'nodes' && <PreviewLine preview={preview} />}
      {kind === 'subscription' && (links.some(looksLikeProxy)
        ? <p className="text-sm text-amber-700">这看起来是 HTTP 代理，不是订阅，暂时测不了这种节点。确定是订阅的话可以继续添加。</p>
        : <p className="text-sm text-muted-foreground">{links.length > 1 ? `这是 ${links.length} 个订阅` : '这是订阅链接'}，会自动更新节点</p>)}
      {error && <p role="alert" className="text-sm text-red-700">没有添加成功：{error}</p>}
      <Advanced className="-mx-6 border-b" title="高级" hint={kind === 'nodes' ? '名字' : '名字、多久更新一次'}><div className="grid gap-4 px-6 py-4">
        <Field label="名字"><Input value={name} onChange={event => setName(event.target.value)} placeholder={kind === 'nodes' ? '手动添加的节点' : hostOf(links[0]) || '不填就用网址'} /></Field>
        {kind !== 'nodes' && <RefreshField value={refresh} onChange={setRefresh} globalRefresh={globalRefresh} />}
      </div></Advanced>
      <DialogFooter><Button type="button" variant="outline" onClick={onClose} disabled={busy}>取消</Button>
        <Button disabled={busy || !kind || (kind === 'nodes' && preview?.nodeCount === 0)}>{busy && <LoaderCircle className="animate-spin" />}{busy ? '正在添加' : '添加'}</Button></DialogFooter>
    </form></DialogContent>
  </Dialog>;
}

function EditSubscription({ item, onClose, onSaved, globalRefresh, notify }) {
  const [name, setName] = useState(item.name || '');
  const [url, setUrl] = useState(item.url || '');
  const [reveal, setReveal] = useState(false);
  const [refresh, setRefresh] = useState(item.refreshMinutes ?? null);
  const [busy, setBusy] = useState(false);
  const submit = async event => {
    event.preventDefault(); setBusy(true);
    const changes = {
      ...(name.trim() !== item.name ? { name: name.trim() } : {}), ...(url.trim() !== item.url ? { url: url.trim() } : {}),
      ...(refresh !== (item.refreshMinutes ?? null) ? { refreshMinutes: refresh } : {})
    };
    try {
      if (Object.keys(changes).length) await api(`/api/subscriptions/${item.id}`, { method: 'PATCH', body: JSON.stringify(changes) });
      onClose(); await onSaved(); notify('已保存');
    } catch (error) { notify(`没有保存成功：${humanError(error.message)}`, true); }
    finally { setBusy(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent aria-describedby={undefined}><form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <DialogHeader><DialogTitle>编辑订阅</DialogTitle></DialogHeader>
      <Field label="名字"><Input className="text-base sm:text-sm" value={name} onChange={event => setName(event.target.value)} pattern=".*\S.*" title="请填写名字" required /></Field>
      {reveal
        ? <Field label="订阅链接"><Input type="url" autoFocus className="text-base sm:text-sm" value={url} onChange={event => setUrl(event.target.value)} spellCheck={false} required /></Field>
        : <div className="grid gap-1.5 text-sm"><span className="font-medium">订阅链接</span><div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-muted-foreground">{hostOf(item.url)}/••••••</span><Button type="button" size="sm" variant="outline" onClick={() => setReveal(true)}>查看或修改</Button></div></div>}
      <Advanced className="-mx-6 border-b" hint={`多久更新一次：${refreshText(item.refreshMinutes, globalRefresh)}`}><div className="px-6 py-4"><RefreshField value={refresh} onChange={setRefresh} globalRefresh={globalRefresh} /></div></Advanced>
      <DialogFooter><Button type="button" variant="outline" onClick={onClose} disabled={busy}>取消</Button><Button disabled={busy}>{busy && <LoaderCircle className="animate-spin" />}保存</Button></DialogFooter>
    </form></DialogContent>
  </Dialog>;
}

function EditImport({ item, onClose, onSaved, notify }) {
  const [name, setName] = useState(item.name || '');
  const [saved, setSaved] = useState(null);
  const [content, setContent] = useState('');
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const changed = saved !== null && content !== saved;
  const preview = usePreview(content, changed);
  useEffect(() => {
    let active = true;
    api(`/api/imports/${item.id}`).then(data => {
      if (active) { setSaved(data.import?.content || ''); setContent(data.import?.content || ''); }
    }).catch(error => { if (active) setFailed(humanError(error.message)); });
    return () => { active = false; };
  }, [item.id]);
  const submit = async event => {
    event.preventDefault(); setBusy(true);
    const changes = { ...(name.trim() !== item.name ? { name: name.trim() } : {}), ...(changed ? { content } : {}) };
    try {
      if (Object.keys(changes).length) await api(`/api/imports/${item.id}`, { method: 'PATCH', body: JSON.stringify(changes) });
      onClose(); await onSaved(); notify('已保存');
    } catch (error) { notify(`没有保存成功：${humanError(error.message)}`, true); }
    finally { setBusy(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent aria-describedby={undefined}><form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <DialogHeader><DialogTitle>编辑节点</DialogTitle></DialogHeader>
      <Field label="名字"><Input className="text-base sm:text-sm" value={name} onChange={event => setName(event.target.value)} pattern=".*\S.*" title="请填写名字" required /></Field>
      <Field label="节点链接或 Clash 配置"><Textarea rows={8} className={PASTE_BOX} spellCheck={false} value={content} disabled={saved === null} placeholder={failed ? '' : '正在读取…'} onChange={event => setContent(event.target.value)} /></Field>
      {failed && <p role="alert" className="text-sm text-red-700">没有读到原来的内容：{failed}</p>}
      {changed && content.trim() && <PreviewLine preview={preview} />}
      <DialogFooter><Button type="button" variant="outline" onClick={onClose} disabled={busy}>取消</Button>
        <Button disabled={busy || (changed && (!content.trim() || preview?.nodeCount === 0))}>{busy && <LoaderCircle className="animate-spin" />}保存</Button></DialogFooter>
    </form></DialogContent>
  </Dialog>;
}

// Used traffic and expiry. Coloured only when there is little left.
function Quota({ userinfo }) {
  if (!userinfo) return null;
  const used = (Number(userinfo.upload) || 0) + (Number(userinfo.download) || 0);
  const total = Number(userinfo.total) || 0;
  const percent = total > 0 ? Math.round(used / total * 100) : null;
  const expire = userinfo.expire ? new Date(Number(userinfo.expire) * 1000) : null;
  const days = expire ? Math.ceil((expire - Date.now()) / 86400000) : null;
  const date = expire && new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }).format(expire);
  if (!total && !used && !expire) return null;
  const level = percent >= 90 ? 'text-red-700' : percent >= 75 ? 'text-amber-700' : '';
  return <div className="mt-3 max-w-md text-xs leading-5 text-muted-foreground">
    <div className="flex flex-wrap justify-between gap-x-4">
      {total > 0 ? <span className={cn('tabular-nums', level && 'font-medium', level)}>已用 {formatBytes(used)}，共 {formatBytes(total)}</span> : used > 0 && <span>已用 {formatBytes(used)}</span>}
      {expire && <span title={date} className={cn(days <= 0 ? 'font-medium text-red-700' : days <= 7 && 'font-medium text-amber-700')}>{expire <= Date.now() ? `已在 ${date} 到期` : days <= 30 ? `还有 ${days} 天到期` : `${date} 到期`}</span>}
    </div>
    {total > 0 && <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-200"><div className={cn('h-full rounded-full', percent >= 90 ? 'bg-red-500' : percent >= 75 ? 'bg-amber-500' : 'bg-zinc-500')} style={{ width: `${Math.min(100, percent)}%` }} /></div>}
  </div>;
}

// The state of one entry in a sentence.
function describe(item, health) {
  if (item.enabled === false) return { tone: 'idle', text: '已停用，不检测里面的节点' };
  if (!health) return { tone: 'idle', text: item.isSub ? '还没更新过' : '还没读取' };
  if (!health.ok) {
    if (!item.isSub) return { tone: 'bad', text: '没有识别到能用的节点' };
    return { tone: health.stale ? 'warn' : 'bad', failed: true, reason: humanError(health.error), raw: health.error,
      text: health.stale ? `更新失败，先用上次的 ${health.nodeCount} 个节点` : '更新失败，还没有节点' };
  }
  if (!item.isSub) return { tone: 'ok', text: health.errors ? `正常，有 ${health.errors} 行认不出` : '正常' };
  return { tone: 'ok', text: health.lastSuccessAt ? `正常，${ago(health.lastSuccessAt)}更新` : '正常' };
}

function DetailLine({ label, children }) {
  return <div className="flex gap-3"><dt className="w-20 shrink-0 text-muted-foreground">{label}</dt><dd className="min-w-0 break-words">{children}</dd></div>;
}

function SourceCard({ item, health, enabled, busy, refreshing, globalRefresh, onToggle, onRefresh, onEdit, onRemove }) {
  const [open, setOpen] = useState(false);
  const state = describe(item, health);
  const count = health?.nodeCount ?? item.nodeCount;
  // A failed update already names its number of nodes.
  const counts = [!state.failed && count != null && `${count} 个节点`, health?.retiredCount && `另有 ${health.retiredCount} 个已不在订阅里`].filter(Boolean).join('，');
  const traffic = health?.userinfo;
  return <Card>
    <div className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="break-words text-base font-semibold">{item.name}</h2>
          <p className="mt-1 text-sm leading-6"><Dot tone={state.tone} className="mr-2" />{state.text}</p>
          {state.failed && <p className="text-xs leading-5 text-muted-foreground" title={state.raw}>原因：{state.reason}</p>}
          {item.enabled !== false && counts && <p className="text-xs leading-5 text-muted-foreground">{counts}</p>}
        </div>
        <Switch checked={enabled} onCheckedChange={onToggle} aria-label={`启用 ${item.name}`} />
      </div>
      {item.enabled !== false && <Quota userinfo={traffic} />}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {item.isSub && <Button variant="outline" onClick={onRefresh} disabled={busy || item.enabled === false}>{refreshing ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}{refreshing ? '正在更新' : '立即更新'}</Button>}
        <Button variant="ghost" className="text-muted-foreground" aria-expanded={open} onClick={() => setOpen(!open)}>更多<ChevronDown className={cn('transition-transform', open && 'rotate-180')} /></Button>
      </div>
    </div>
    {open && <div className="border-t bg-muted/30 px-4 py-4 text-sm sm:px-5">
      <dl className="grid gap-1.5 text-xs leading-5">
        {item.isSub ? <>
          <DetailLine label="网址">{hostOf(item.url) || '-'}</DetailLine>
          <DetailLine label="自动更新">{refreshText(item.refreshMinutes, globalRefresh)}{item.enabled !== false && health?.nextRefreshAt ? `，下次 ${formatTime(health.nextRefreshAt).slice(0, -3)}` : ''}</DetailLine>
          <DetailLine label="上次成功">{health?.lastSuccessAt ? formatTime(health.lastSuccessAt).slice(0, -3) : '还没有'}</DetailLine>
          {traffic && <DetailLine label="流量">上传 {formatBytes(traffic.upload)}，下载 {formatBytes(traffic.download)}</DetailLine>}
        </> : <DetailLine label="添加时间">{item.addedAt ? formatTime(item.addedAt).slice(0, -3) : '-'}</DetailLine>}
        {state.failed && state.raw !== state.reason && <DetailLine label="错误原文"><span className="break-all">{state.raw}</span></DetailLine>}
      </dl>
      <div className="mt-3 flex gap-2"><Button variant="outline" onClick={onEdit}><Pencil />编辑</Button><Button variant="ghost" className="text-red-700 hover:text-red-800" onClick={onRemove}><Trash2 />删除</Button></div>
    </div>}
  </Card>;
}

export function SubscriptionsPage() {
  const { subscriptions, imports, system, monitoring, reload, notify } = useApp();
  const globalRefresh = monitoring?.subscriptionRefreshMinutes ?? 30;
  const healthById = new Map((system.sourceStatus || []).filter(Boolean).map(item => [item.id, item]));
  const items = [...subscriptions.map(item => ({ ...item, isSub: true })), ...imports.map(item => ({ ...item, isSub: false }))];
  const [busy, setBusy] = useState('');
  const [switching, setSwitching] = useState({}); // id -> value being saved
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const pathOf = item => `/api/${item.isSub ? 'subscriptions' : 'imports'}/${item.id}`;

  const toggle = async (item, enabled) => {
    setSwitching(current => ({ ...current, [item.id]: enabled }));
    try { await api(pathOf(item), { method: 'PATCH', body: JSON.stringify({ enabled }) }); await reload(); }
    catch (error) { notify(`没有保存成功：${humanError(error.message)}`, true); }
    finally { setSwitching(({ [item.id]: _, ...rest }) => rest); }
  };
  const remove = async item => {
    if (!confirm(`删除「${item.name}」？里面的节点也会一起移除。`)) return;
    try { await api(pathOf(item), { method: 'DELETE' }); await reload(); notify(`「${item.name}」已删除`); }
    catch (error) { notify(`没有删除成功：${humanError(error.message)}`, true); }
  };
  const refresh = async item => {
    setBusy(item.id);
    try { const data = await api(`${pathOf(item)}/refresh`, { method: 'POST', body: '{}' }); notify(`「${item.name}」已更新，${data.status?.nodeCount ?? 0} 个节点`); }
    catch (error) { notify(`「${item.name}」更新失败：${humanError(error.message)}`, true); }
    finally { setBusy(''); await reload().catch(() => {}); }
  };
  const refreshAll = async () => {
    setBusy('all');
    try {
      await api('/api/nodes/reload', { method: 'POST', body: '{}' });
      // The request succeeds even when single subscriptions did not.
      const { status } = await api('/api/system/status');
      const ids = new Set(subscriptions.map(item => item.id));
      const failed = (status.sourceStatus || []).filter(entry => entry && ids.has(entry.id) && !entry.ok).length;
      notify(failed ? `更新完了，${failed} 个订阅没有成功` : '全部订阅已更新', failed > 0);
    } catch (error) { notify(`没有更新成功：${humanError(error.message)}`, true); }
    finally { setBusy(''); await reload().catch(() => {}); }
  };

  const active = items.filter(item => item.enabled !== false);
  const broken = active.filter(item => healthById.has(item.id) && !healthById.get(item.id).ok);
  const summary = broken.length ? `${broken.length} 个有问题${active.length > broken.length ? `，另外 ${active.length - broken.length} 个正常` : ''}`
    : active.length && active.every(item => healthById.has(item.id)) ? '全部正常' : '';
  const addButton = <Button onClick={() => setAdding(true)}><Plus />添加订阅</Button>;
  return <div className="mx-auto max-w-3xl">
    <PageHeader title="订阅" description={summary} actions={items.length > 0 && <>
      {subscriptions.some(item => item.enabled !== false) && <Button variant="outline" onClick={refreshAll} disabled={Boolean(busy)}>{busy === 'all' ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}{busy === 'all' ? '正在更新' : '全部更新'}</Button>}
      {addButton}
    </>} />
    {items.length === 0 ? <Card><Empty icon={Rss} title="还没有订阅" action={addButton}>贴上订阅链接，就会自动开始检测里面的节点。</Empty></Card>
      : <div className="grid grid-cols-[minmax(0,1fr)] gap-4">{items.map(item => <SourceCard key={item.id} item={item} health={healthById.get(item.id)} globalRefresh={globalRefresh}
        enabled={switching[item.id] ?? item.enabled !== false} busy={Boolean(busy)} refreshing={busy === item.id}
        onToggle={value => toggle(item, value)} onRefresh={() => refresh(item)} onEdit={() => setEditing(item)} onRemove={() => remove(item)} />)}</div>}
    {adding && <AddDialog onClose={() => setAdding(false)} onSaved={reload} globalRefresh={globalRefresh} notify={notify} />}
    {editing?.isSub && <EditSubscription item={editing} onClose={() => setEditing(null)} onSaved={reload} globalRefresh={globalRefresh} notify={notify} />}
    {editing && !editing.isSub && <EditImport item={editing} onClose={() => setEditing(null)} onSaved={reload} notify={notify} />}
  </div>;
}
