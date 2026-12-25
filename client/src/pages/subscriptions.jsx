import { useEffect, useRef, useState } from 'react';
import { Copy, LoaderCircle, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useApp } from '@/lib/app';
import { copyText } from '@/lib/copy-field';
import { ago } from '@/lib/explain';
import { api, formatTime, PageHeader } from '@/lib/shared';
import { DataTable, Dot, Field, NoData, Panel, TD, TR } from '@/lib/ui';
import { cn } from '@/lib/utils';

const MAX_REFRESH = 10080;
const DAY = 86400000;

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  if (value < 1024 ** 4) return `${(value / 1024 ** 3).toFixed(2)} GB`;
  return `${(value / 1024 ** 4).toFixed(2)} TB`;
}

function formatDate(value) {
  const date = new Date(value);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('/');
}

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

const maskText = text => (text.length > 12 ? `${text.slice(0, 3)}••••${text.slice(-3)}` : '••••');
const PLAIN_PARAMS = /^(flag|target|client|format|type|types|ver|version|list|emoji|udp|sort|insert)$/i;
// Hides whatever may identify the account: credentials, query values, and path segments that look like a token.
export function maskUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return '••••'; }
  const segments = url.pathname.split('/');
  const path = segments.map((part, index) => {
    const last = index === segments.length - 1 && !url.search && !/\.(ya?ml|txt|conf|json)$/i.test(part);
    return part && (last || part.length >= 16 || (part.length >= 8 && /\d/.test(part))) ? maskText(part) : part;
  }).join('/');
  const query = url.search.slice(1).split('&').filter(Boolean).map(pair => {
    const at = pair.indexOf('=');
    if (at < 0) return maskText(pair);
    const key = pair.slice(0, at);
    return PLAIN_PARAMS.test(key) ? pair : `${key}=${maskText(pair.slice(at + 1))}`;
  }).join('&');
  return `${url.protocol}//${url.username || url.password ? '••••@' : ''}${url.host}${path}${query ? `?${query}` : ''}`;
}

const splitLines = text => text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
// Nothing but http(s) addresses is one subscription each; anything else is node content.
function detectKind(text) {
  const lines = splitLines(text);
  if (!lines.length) return '';
  return lines.every(line => /^https?:\/\/\S+$/i.test(line)) ? 'subscription' : 'nodes';
}
// http://user:pass@host:port or http://1.2.3.4:8080 is an HTTP proxy rather than a subscription.
function looksLikeProxy(link) {
  try {
    const url = new URL(link);
    return Boolean(url.username) || (Boolean(url.port) && url.pathname === '/' && !url.search);
  } catch { return false; }
}

// What the backend parses out of the text, looked up while typing.
function usePreview(content, enabled) {
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    setPreview(null);
    if (!enabled || !content.trim()) return undefined;
    let active = true;
    const timer = setTimeout(() => {
      api('/api/imports/preview', { method: 'POST', body: JSON.stringify({ content }) })
        .then(data => { if (active) setPreview(data); })
        .catch(error => { if (active) setPreview({ failed: error.message }); });
    }, 400);
    return () => { active = false; clearTimeout(timer); };
  }, [content, enabled]);
  return preview;
}

const FORMATS = { clash: 'Clash YAML', links: '节点链接' };

function Preview({ preview }) {
  if (!preview) return <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><LoaderCircle className="size-3.5 animate-spin" />解析中</p>;
  if (preview.failed) return <p role="alert" className="break-words text-xs text-red-700">{preview.failed}</p>;
  const { format, nodeCount, nodes = [], errors = [] } = preview;
  return <div className="grid min-w-0 gap-2 text-xs">
    <p>格式 <b className="font-medium">{FORMATS[format] || format}</b> · 识别 <b className={cn('font-medium tabular-nums', !nodeCount && 'text-red-700')}>{nodeCount}</b> 个节点
      {errors.length > 0 && <span className="text-amber-700"> · {errors.length >= 20 ? '≥' : ''}{errors.length} 行错误</span>}
      {nodeCount > nodes.length && <span className="text-muted-foreground"> · 预览前 {nodes.length} 个</span>}</p>
    {nodes.length > 0 && <DataTable minWidth={420} className="max-h-48 overflow-y-auto rounded-md border" head={['名称', '类型', '服务器']}>
      {nodes.map((node, index) => <TR key={index}><TD first className="max-w-52 truncate py-1" title={node.name}>{node.name}</TD><TD className="py-1 font-mono">{node.type}</TD><TD className="break-all py-1 font-mono">{node.server || '-'}</TD></TR>)}
    </DataTable>}
    {errors.length > 0 && <ul className="max-h-28 overflow-y-auto rounded-md border border-amber-200 bg-amber-50 px-2 py-1 font-mono text-[11px] leading-5 text-amber-900">
      {errors.map((item, index) => <li key={index} className="break-all">{item.line ? `L${item.line}: ` : ''}{item.error}</li>)}
    </ul>}
  </div>;
}

const INPUT = 'max-sm:text-base';
const PASTE_BOX = 'min-h-24 max-h-[40vh] break-all max-sm:text-base sm:text-xs';

// value: text of the input. Empty follows the global setting, 0 is manual only.
const toMinutes = value => (value === '' ? null : Number(value));
function RefreshField({ value, onChange, globalRefresh }) {
  return <Field label="刷新间隔" unit={`分钟，0–${MAX_REFRESH}`} hint={`空 = 全局（${globalRefresh}），0 = 手动`}>
    <Input className={INPUT} type="number" inputMode="numeric" min="0" max={MAX_REFRESH} step="1" value={value} placeholder={String(globalRefresh)} onChange={event => onChange(event.target.value)} />
  </Field>;
}

function FormDialog({ title, busy, disabled, submitLabel, error, onClose, onSubmit, children }) {
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="max-w-2xl" aria-describedby={undefined}><form onSubmit={onSubmit} className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
      {children}
      {error && <p role="alert" className="break-words text-xs text-red-700">{error}</p>}
      <DialogFooter><Button type="button" variant="outline" onClick={onClose} disabled={busy}>取消</Button>
        <Button disabled={busy || disabled}>{busy && <LoaderCircle className="animate-spin" />}{submitLabel}</Button></DialogFooter>
    </form></DialogContent>
  </Dialog>;
}

function AddDialog({ onClose, onSaved, globalRefresh, notify }) {
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [refresh, setRefresh] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const added = useRef(0); // subscriptions saved by an earlier, partly failed try
  const kind = detectKind(text);
  const links = kind === 'subscription' ? [...new Set(splitLines(text))] : [];
  const preview = usePreview(text, kind === 'nodes');

  const submit = async event => {
    event.preventDefault(); setBusy(true); setError('');
    let left = links;
    try {
      if (kind === 'nodes') {
        await api('/api/imports', { method: 'POST', body: JSON.stringify({ name: name.trim() || '手动导入', content: text }) });
      } else {
        const numbered = added.current + links.length > 1;
        for (const [index, url] of links.entries()) {
          const label = name.trim() ? `${name.trim()}${numbered ? ` ${added.current + 1}` : ''}` : hostOf(url) || '订阅';
          await api('/api/subscriptions', { method: 'POST', body: JSON.stringify({ name: label, url, refreshMinutes: toMinutes(refresh) }) });
          added.current += 1;
          left = links.slice(index + 1);
        }
      }
    } catch (failure) {
      // Links added before the failure must not be added again by the next try.
      if (left.length < links.length) { setText(left.join('\n')); onSaved().catch(() => {}); }
      setError(failure.message); setBusy(false);
      return;
    }
    onClose(); notify(kind === 'nodes' ? '节点已导入' : '订阅已添加');
    onSaved().catch(failure => notify(failure.message, true));
  };

  return <FormDialog title="添加订阅 / 节点" busy={busy} disabled={!kind || (kind === 'nodes' && preview?.nodeCount === 0)} submitLabel="添加" error={error} onClose={onClose} onSubmit={submit}>
    <Field label="订阅 URL / 节点链接 / Clash YAML" hint="每行一条；vmess、vless、trojan、ss、hysteria2 (hy2)、tuic"><Textarea autoFocus rows={5} className={PASTE_BOX} spellCheck={false} autoCapitalize="none" value={text} onChange={event => { setText(event.target.value); setError(''); }} placeholder={'https://example.com/api/v1/client/subscribe?token=…\nvless://…'} /></Field>
    {kind === 'nodes' && <Preview preview={preview} />}
    {kind === 'subscription' && <p className="text-xs">格式 <b className="font-medium">订阅 URL</b> · 识别 <b className="font-medium tabular-nums">{links.length}</b> 个订阅
      {links.some(looksLikeProxy) && <span className="text-amber-700"> · 含疑似 HTTP 代理地址，HTTP 代理协议不受支持</span>}</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="名称"><Input className={INPUT} value={name} onChange={event => setName(event.target.value)} placeholder={kind === 'nodes' ? '手动导入' : hostOf(links[0]) || '空 = 域名'} /></Field>
      {kind !== 'nodes' && <RefreshField value={refresh} onChange={setRefresh} globalRefresh={globalRefresh} />}
    </div>
  </FormDialog>;
}

// Sends only what was changed.
function useSave({ path, onClose, onSaved, notify }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async changes => {
    if (!Object.keys(changes).length) { onClose(); return; }
    setBusy(true); setError('');
    try { await api(path, { method: 'PATCH', body: JSON.stringify(changes) }); }
    catch (failure) { setError(failure.message); setBusy(false); return; }
    onClose(); notify('已保存');
    onSaved().catch(failure => notify(failure.message, true));
  };
  return { busy, error, save };
}

const NameField = ({ value, onChange }) => <Field label="名称"><Input className={INPUT} value={value} onChange={event => onChange(event.target.value)} pattern=".*\S.*" required /></Field>;

function EditSubscription({ item, globalRefresh, ...props }) {
  const [name, setName] = useState(item.name || '');
  const [url, setUrl] = useState(item.url || '');
  const [refresh, setRefresh] = useState(String(item.refreshMinutes ?? ''));
  const { busy, error, save } = useSave({ path: `/api/subscriptions/${item.id}`, ...props });
  const submit = event => {
    event.preventDefault();
    save({
      ...(name !== item.name ? { name: name.trim() } : {}), ...(url !== item.url ? { url: url.trim() } : {}),
      ...(toMinutes(refresh) !== (item.refreshMinutes ?? null) ? { refreshMinutes: toMinutes(refresh) } : {})
    });
  };
  return <FormDialog title="编辑订阅" busy={busy} submitLabel="保存" error={error} onClose={props.onClose} onSubmit={submit}>
    <Field label="URL"><Input type="url" className={cn(INPUT, 'font-mono sm:text-xs')} value={url} onChange={event => setUrl(event.target.value)} spellCheck={false} required /></Field>
    <div className="grid gap-3 sm:grid-cols-2"><NameField value={name} onChange={setName} /><RefreshField value={refresh} onChange={setRefresh} globalRefresh={globalRefresh} /></div>
  </FormDialog>;
}

function EditImport({ item, ...props }) {
  const [name, setName] = useState(item.name || '');
  const [saved, setSaved] = useState(null);
  const [content, setContent] = useState('');
  const [failed, setFailed] = useState('');
  const { busy, error, save } = useSave({ path: `/api/imports/${item.id}`, ...props });
  const changed = saved !== null && content !== saved;
  const preview = usePreview(content, saved !== null);
  useEffect(() => {
    let active = true;
    api(`/api/imports/${item.id}`).then(data => {
      if (active) { setSaved(data.import?.content || ''); setContent(data.import?.content || ''); }
    }).catch(failure => { if (active) setFailed(failure.message); });
    return () => { active = false; };
  }, [item.id]);
  const submit = event => {
    event.preventDefault();
    save({ ...(name !== item.name ? { name: name.trim() } : {}), ...(changed ? { content } : {}) });
  };
  return <FormDialog title="编辑导入" busy={busy} disabled={changed && (!content.trim() || preview?.nodeCount === 0)} submitLabel="保存" error={error || failed} onClose={props.onClose} onSubmit={submit}>
    <NameField value={name} onChange={setName} />
    <Field label="节点链接 / Clash YAML"><Textarea rows={8} className={PASTE_BOX} spellCheck={false} autoCapitalize="none" value={content} disabled={saved === null} onChange={event => setContent(event.target.value)} /></Field>
    {saved === null ? !failed && <Preview preview={null} /> : content.trim() && <Preview preview={preview} />}
  </FormDialog>;
}

function Traffic({ info }) {
  const upload = Number(info?.upload) || 0;
  const download = Number(info?.download) || 0;
  const total = Number(info?.total) || 0;
  if (!upload && !download && !total) return '-';
  const percent = total > 0 ? (upload + download) / total * 100 : null;
  return <div className="whitespace-nowrap font-mono tabular-nums">
    <div>{formatBytes(upload + download)} / {total ? formatBytes(total) : '-'}{percent !== null && <span className={cn('ml-1.5', percent >= 90 ? 'font-semibold text-red-700' : percent >= 75 && 'font-semibold text-amber-700')}>{percent.toFixed(1)}%</span>}</div>
    <div className="text-[11px] text-muted-foreground">↑ {formatBytes(upload)} ↓ {formatBytes(download)}</div>
  </div>;
}

function Expiry({ info }) {
  if (!Number(info?.expire)) return '-';
  const at = Number(info.expire) * 1000;
  const days = Math.floor((at - Date.now()) / DAY);
  return <div className="whitespace-nowrap font-mono tabular-nums" title={new Date(at).toLocaleString('zh-CN', { hour12: false })}>
    <div>{formatDate(at)}</div>
    <div className={cn('text-[11px]', at <= Date.now() ? 'text-red-700' : days < 7 ? 'text-amber-700' : 'text-muted-foreground')}>{at <= Date.now() ? '已过期' : `剩余 ${days} 天`}</div>
  </div>;
}

function FetchStatus({ item, health }) {
  if (item.enabled === false) return <span className="text-muted-foreground"><Dot className="mr-1.5" />已停用</span>;
  if (!health) return <span className="text-muted-foreground"><Dot className="mr-1.5" />{item.isSub ? '未拉取' : '未解析'}</span>;
  const failed = item.isSub ? '拉取失败' : '解析失败';
  const facts = [health.durationMs != null && `${health.durationMs} ms`, health.errors > 0 && `${health.errors} 行解析错误`].filter(Boolean).join(' · ');
  return <div title={health.fetchedAt ? `上次拉取 ${formatTime(health.fetchedAt)}` : undefined}>
    <div className="whitespace-nowrap"><Dot tone={health.ok ? (health.errors ? 'warn' : 'ok') : health.stale ? 'warn' : 'bad'} className="mr-1.5" />{health.ok ? '正常' : `${failed}${health.stale ? '，沿用旧节点' : ''}`}{facts && <span className="ml-1.5 text-[11px] text-muted-foreground">{facts}</span>}</div>
    {!health.ok && health.error && <div className="break-words font-mono text-[11px] text-red-700">{health.error}</div>}
  </div>;
}

function Interval({ item, globalRefresh }) {
  if (!item.isSub) return '-';
  const own = item.refreshMinutes ?? null;
  const minutes = own ?? globalRefresh;
  if (minutes === 0) return '手动';
  return <div className="whitespace-nowrap"><div><span className="font-mono tabular-nums">{minutes}</span> 分钟</div><div className="text-[11px] text-muted-foreground">{own === null ? '全局' : '自定'}</div></div>;
}

function Moment({ value, relative }) {
  if (!value) return '-';
  return <div className="whitespace-nowrap font-mono tabular-nums"><div>{formatTime(value)}</div><div className="text-[11px] text-muted-foreground">{relative}</div></div>;
}

const HEAD = ['名称', '类型', 'URL', { label: '节点', className: 'text-right', title: '当前节点数；已移除 = 不再出现在订阅中但仍保留的节点' }, '流量', '到期', '拉取状态', '上次成功', '下次刷新', '刷新间隔', '启用', { label: '操作', className: 'sm:sticky sm:right-0 sm:bg-zinc-100' }];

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

  // The switch is locked until the saved value is back, so two changes cannot overtake each other.
  const toggle = async (item, enabled) => {
    setSwitching(current => ({ ...current, [item.id]: enabled }));
    try { await api(pathOf(item), { method: 'PATCH', body: JSON.stringify({ enabled }) }); await reload(); }
    catch (error) { notify(error.message, true); }
    finally { setSwitching(({ [item.id]: _, ...rest }) => rest); }
  };
  const remove = async item => {
    if (!confirm(`删除「${item.name}」及其节点？`)) return;
    try { await api(pathOf(item), { method: 'DELETE' }); notify(`「${item.name}」已删除`); await reload(); }
    catch (error) { notify(error.message, true); }
  };
  const refresh = async item => {
    setBusy(item.id);
    try { const data = await api(`${pathOf(item)}/refresh`, { method: 'POST', body: '{}' }); notify(`「${item.name}」已刷新，${data.status?.nodeCount ?? 0} 个节点`); }
    catch (error) { notify(`「${item.name}」：${error.message}`, true); }
    finally { setBusy(''); await reload().catch(() => {}); }
  };
  const refreshAll = async () => {
    setBusy('all');
    try {
      await api('/api/nodes/reload', { method: 'POST', body: '{}' });
      // The request succeeds even when single subscriptions did not.
      const { status } = await api('/api/system/status');
      const ids = new Set(subscriptions.filter(item => item.enabled !== false).map(item => item.id));
      const failed = (status.sourceStatus || []).filter(entry => entry && ids.has(entry.id) && !entry.ok).length;
      notify(failed ? `已刷新，${failed}/${ids.size} 个订阅拉取失败` : `已刷新 ${ids.size} 个订阅`, failed > 0);
    } catch (error) { notify(error.message, true); }
    finally { setBusy(''); await reload().catch(() => {}); }
  };
  const copy = async item => {
    // Plain http has no clipboard API: copyText then needs an element holding the full text.
    const holder = document.createElement('span');
    holder.textContent = item.url;
    holder.style.cssText = 'position:fixed;top:0;left:0;opacity:0;white-space:pre';
    document.body.append(holder);
    const copied = await copyText(item.url, holder);
    holder.remove();
    if (copied) notify('URL 已复制'); else notify('复制失败，可在编辑中查看完整 URL', true);
  };

  const failing = items.filter(item => item.enabled !== false && healthById.get(item.id)?.ok === false).length;
  const nodeTotal = items.reduce((sum, item) => sum + (item.enabled === false ? 0 : healthById.get(item.id)?.nodeCount ?? 0), 0);
  const summary = [`订阅 ${subscriptions.length}`, `导入 ${imports.length}`, `节点 ${nodeTotal}`, failing > 0 && `失败 ${failing}`, `全局刷新 ${globalRefresh === 0 ? '手动' : `${globalRefresh} 分钟`}`].filter(Boolean).join(' · ');
  return <div>
    <PageHeader title="订阅" description={summary} actions={<>
      <Button size="sm" variant="outline" onClick={refreshAll} disabled={Boolean(busy) || !subscriptions.some(item => item.enabled !== false)}><RefreshCw className={cn(busy === 'all' && 'animate-spin')} />全部刷新</Button>
      <Button size="sm" onClick={() => setAdding(true)}><Plus />添加</Button>
    </>} />
    <Panel>{items.length === 0 ? <NoData>无订阅或导入</NoData> : <DataTable head={HEAD} minWidth={1160} className="[&_td]:px-1.5 [&_th]:px-1.5 [&_td:first-child]:pl-3 [&_th:first-child]:pl-3">
      {items.map(item => {
        const health = healthById.get(item.id);
        const off = item.enabled === false;
        return <TR key={item.id} className={cn(off && 'text-muted-foreground')}>
          <TD first className="min-w-24 max-w-36 break-words font-medium sm:max-w-48">{item.name}</TD>
          <TD className="whitespace-nowrap">{item.isSub ? '订阅' : '导入'}</TD>
          <TD>{item.isSub ? <div className="flex items-center gap-1"><span className="min-w-32 max-w-64 break-all font-mono text-[11px]">{maskUrl(item.url)}</span><Button size="icon" variant="ghost" className="size-6 [&_svg]:size-3.5" title="复制完整 URL" aria-label={`复制 ${item.name} 的 URL`} onClick={() => copy(item)}><Copy /></Button></div>
            : <span className="whitespace-nowrap text-muted-foreground">{item.addedAt ? `添加于 ${formatTime(item.addedAt)}` : '-'}</span>}</TD>
          <TD num><div>{health?.nodeCount ?? item.nodeCount ?? '-'}</div>{health?.retiredCount > 0 && <div className="text-[11px] text-muted-foreground">已移除 {health.retiredCount}</div>}</TD>
          <TD><Traffic info={health?.userinfo} /></TD>
          <TD><Expiry info={health?.userinfo} /></TD>
          <TD className="min-w-36 max-w-72"><FetchStatus item={item} health={health} /></TD>
          <TD><Moment value={health?.lastSuccessAt} relative={`${ago(health?.lastSuccessAt)} 前`} /></TD>
          <TD><Moment value={off ? null : health?.nextRefreshAt} relative={Date.parse(health?.nextRefreshAt) > Date.now() ? `${ago(Date.now(), Date.parse(health.nextRefreshAt))} 后` : '待执行'} /></TD>
          <TD><Interval item={item} globalRefresh={globalRefresh} /></TD>
          <TD><Switch checked={switching[item.id] ?? !off} disabled={item.id in switching} onCheckedChange={value => toggle(item, value)} aria-label={`启用 ${item.name}`} /></TD>
          <TD className="bg-card sm:sticky sm:right-0"><div className="flex justify-end gap-0.5 [&_button]:size-7 [&_svg]:size-3.5">
            {item.isSub && <Button size="icon" variant="ghost" title="刷新" aria-label={`刷新 ${item.name}`} disabled={Boolean(busy) || off} onClick={() => refresh(item)}><RefreshCw className={cn((busy === item.id || (busy === 'all' && !off)) && 'animate-spin')} /></Button>}
            <Button size="icon" variant="ghost" title="编辑" aria-label={`编辑 ${item.name}`} onClick={() => setEditing(item)}><Pencil /></Button>
            <Button size="icon" variant="ghost" title="删除" aria-label={`删除 ${item.name}`} className="text-red-700 hover:text-red-800" onClick={() => remove(item)}><Trash2 /></Button>
          </div></TD>
        </TR>;
      })}
    </DataTable>}</Panel>
    {adding && <AddDialog onClose={() => setAdding(false)} onSaved={reload} globalRefresh={globalRefresh} notify={notify} />}
    {editing?.isSub && <EditSubscription item={editing} onClose={() => setEditing(null)} onSaved={reload} globalRefresh={globalRefresh} notify={notify} />}
    {editing && !editing.isSub && <EditImport item={editing} onClose={() => setEditing(null)} onSaved={reload} notify={notify} />}
  </div>;
}
