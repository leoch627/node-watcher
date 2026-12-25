import { useEffect, useState } from 'react';
import {
  Activity, Bell, Cable, Check, Copy, FileImage, Globe2, Import, KeyRound, LoaderCircle, LockKeyhole, LogIn, LogOut, Mail,
  Pencil, Play, Plus, RefreshCw, RotateCcw, ScrollText, Search, Send, Settings2, ShieldCheck, Smartphone, Timer, Trash2,
  WandSparkles, X, Zap
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tooltip } from '@/components/ui/tooltip';
import { useApp } from '@/lib/app';
import { api, backendTypeLabels, EmptyRow, formatTime, PageHeader, readStored, Select, writeStored } from '@/lib/shared';

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '-';
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  if (value < 1024 * 1024 * 1024 * 1024) return `${(value / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  return `${(value / (1024 * 1024 * 1024 * 1024)).toFixed(2)} TB`;
}

function QuotaCell({ userinfo }) {
  if (!userinfo) return <span className="text-muted-foreground">-</span>;
  const used = (Number(userinfo.upload) || 0) + (Number(userinfo.download) || 0);
  const total = Number(userinfo.total) || 0;
  const ratio = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : null;
  const expireMs = userinfo.expire ? Number(userinfo.expire) * 1000 : null;
  const daysLeft = expireMs ? Math.ceil((expireMs - Date.now()) / 86400000) : null;
  const expireDate = expireMs ? new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(expireMs)) : null;
  if (total <= 0 && used <= 0 && !expireDate) return <span className="text-muted-foreground">-</span>;
  const tip = [
    total > 0 ? `已用 ${formatBytes(used)} / ${formatBytes(total)}（上传 ${formatBytes(userinfo.upload || 0)}，下载 ${formatBytes(userinfo.download || 0)}）` : used > 0 ? `已用 ${formatBytes(used)}` : '',
    expireDate ? `到期时间：${expireDate}${daysLeft !== null ? (daysLeft < 0 ? '（已过期）' : `（剩余 ${daysLeft} 天）`) : ''}` : ''
  ].filter(Boolean).join('\n');
  const highUsage = ratio !== null && ratio >= 90;
  const soonExpire = daysLeft !== null && daysLeft <= 7;
  return <Tooltip content={tip}>
    <div className="min-w-32 text-xs tabular-nums">
      {total > 0 ? (
        <div>
          <div className="flex items-center justify-between gap-1.5">
            <span className={highUsage ? 'font-medium text-red-700' : ''}>{formatBytes(used)} / {formatBytes(total)}</span>
            <span className="text-muted-foreground">{ratio}%</span>
          </div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-zinc-200">
            <div className={`h-full ${highUsage ? 'bg-red-500' : ratio >= 75 ? 'bg-amber-500' : 'bg-zinc-800'}`} style={{ width: `${ratio}%` }} />
          </div>
        </div>
      ) : used > 0 ? <div>已用 {formatBytes(used)}</div> : null}
      {expireDate && (
        <div className={`mt-0.5 ${daysLeft < 0 ? 'font-medium text-red-700' : soonExpire ? 'font-medium text-amber-700' : 'text-muted-foreground'}`}>
          {daysLeft !== null && daysLeft < 0 ? `已过期 (${expireDate})` : daysLeft !== null && daysLeft <= 30 ? `剩 ${daysLeft} 天 (${expireDate})` : `${expireDate} 到期`}
        </div>
      )}
    </div>
  </Tooltip>;
}

// Add (subscription = null) or edit a subscription. Empty refresh interval follows the global setting.
function SubscriptionDialog({ open, subscription, globalRefresh, onClose, onSaved, notify }) {
  const [form, setForm] = useState({ name: '', url: '', refreshMinutes: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setForm({ name: subscription?.name || '', url: subscription?.url || '', refreshMinutes: subscription?.refreshMinutes ?? '' });
  }, [open, subscription?.id]);
  const submit = async event => {
    event.preventDefault(); setBusy(true);
    const body = JSON.stringify({ name: form.name, url: form.url, refreshMinutes: form.refreshMinutes === '' ? null : Number(form.refreshMinutes) });
    try {
      await api(subscription ? `/api/subscriptions/${subscription.id}` : '/api/subscriptions', { method: subscription ? 'PATCH' : 'POST', body });
      onClose(); await onSaved(); notify(subscription ? '订阅已保存' : '订阅已添加');
    } catch (error) { notify(error.message, true); }
    finally { setBusy(false); }
  };
  return <Dialog open={open} onOpenChange={value => { if (!value) onClose(); }}>
    <DialogContent><form onSubmit={submit} className="grid gap-5">
      <DialogHeader><DialogTitle>{subscription ? '编辑订阅' : '添加订阅'}</DialogTitle><DialogDescription>支持 Clash YAML 与 Base64 通用订阅。</DialogDescription></DialogHeader>
      <label className="grid gap-2 text-sm font-medium">名称<Input value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} required /></label>
      <label className="grid gap-2 text-sm font-medium">订阅 URL<Input type="url" value={form.url} onChange={event => setForm({ ...form, url: event.target.value })} required /></label>
      <label className="grid gap-2 text-sm font-medium">自动刷新间隔（分钟）<Input type="number" min="0" max="10080" step="1" value={form.refreshMinutes} onChange={event => setForm({ ...form, refreshMinutes: event.target.value })} placeholder={`留空跟随全局设置（${globalRefresh} 分钟）`} /><span className="text-xs font-normal text-muted-foreground">留空跟随设置页的全局间隔；填 0 表示不自动刷新，只手动刷新。</span></label>
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>取消</Button><Button disabled={busy}>{busy ? <LoaderCircle className="animate-spin" /> : <Check />}{subscription ? '保存' : '添加'}</Button></DialogFooter>
    </form></DialogContent>
  </Dialog>;
}

function ImportDialog({ open, editing, onClose, onSaved, notify }) {
  const [name, setName] = useState('手动导入');
  const [content, setContent] = useState('');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setPreview(null);
    if (editing) {
      setName(editing.name || '手动导入');
      setContent('');
      setBusy(true);
      api(`/api/imports/${editing.id}`)
        .then(data => setContent(data.import?.content || ''))
        .catch(error => notify(error.message, true))
        .finally(() => setBusy(false));
    } else {
      setName('手动导入');
      setContent('');
    }
  }, [open, editing?.id]);
  const inspect = async () => {
    setBusy(true);
    try { setPreview(await api('/api/imports/preview', { method: 'POST', body: JSON.stringify({ content }) })); }
    catch (error) { notify(error.message, true); }
    finally { setBusy(false); }
  };
  const submit = async () => {
    setBusy(true);
    try {
      await api(editing ? `/api/imports/${editing.id}` : '/api/imports', {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify({ name, content })
      });
      onClose();
      await onSaved();
      notify(editing ? '导入已保存' : '节点已导入');
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  };
  return <Dialog open={open} onOpenChange={value => { if (!value) onClose(); }}>
    <DialogContent className="max-w-2xl">
      <DialogHeader><DialogTitle>{editing ? '编辑导入节点' : '导入节点'}</DialogTitle><DialogDescription>支持 VMess、VLESS、Trojan、Shadowsocks、Hysteria2/Hy2、TUIC 链接或 Clash YAML。</DialogDescription></DialogHeader>
      <label className="grid gap-2 text-sm font-medium">名称<Input value={name} onChange={event => setName(event.target.value)} /></label>
      <label className="grid gap-2 text-sm font-medium">节点内容<Textarea rows={8} className="font-mono text-xs" value={content} onChange={event => { setContent(event.target.value); setPreview(null); }} placeholder="vless://...&#10;hy2://..." /></label>
      {preview && <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm"><span className="font-medium">识别 {preview.nodeCount} 个节点</span>{preview.errors.length > 0 && <span className="ml-2 text-amber-700">{preview.errors.length} 行未识别</span>}</div>}
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>取消</Button><Button type="button" variant="outline" onClick={inspect} disabled={busy || !content}>{busy ? <LoaderCircle className="animate-spin" /> : <Search />}预检</Button><Button type="button" onClick={submit} disabled={busy || !content || (preview && preview.nodeCount === 0)}>{editing ? '保存' : '导入'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function refreshLabel(item, globalRefresh) {
  if (item.refreshMinutes === 0) return '仅手动';
  if (item.refreshMinutes == null) return `每 ${globalRefresh} 分钟（全局）`;
  return `每 ${item.refreshMinutes} 分钟`;
}

function SourcesView({ subscriptions, imports, sourceStatus, globalRefresh, reload, notify }) {
  const statusById = new Map(sourceStatus.map(item => [item.id, item]));
  const [busy, setBusy] = useState('');
  const [dialog, setDialog] = useState(null);
  const [importDialog, setImportDialog] = useState(null);
  const toggle = async item => {
    const isSub = item.kind === '订阅';
    try {
      await api(isSub ? `/api/subscriptions/${item.id}` : `/api/imports/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: item.enabled === false })
      });
      await reload();
    } catch (error) { notify(error.message, true); }
  };
  const removeSubscription = async item => { if (!confirm(`删除订阅“${item.name}”？`)) return; try { await api(`/api/subscriptions/${item.id}`, { method: 'DELETE' }); await reload(); } catch (error) { notify(error.message, true); } };
  const removeImport = async item => { if (!confirm(`删除导入“${item.name}”？`)) return; try { await api(`/api/imports/${item.id}`, { method: 'DELETE' }); await reload(); } catch (error) { notify(error.message, true); } };
  const refresh = async item => {
    setBusy(item.id);
    try { const data = await api(`/api/subscriptions/${item.id}/refresh`, { method: 'POST', body: '{}' }); notify(`“${item.name}”已刷新，${data.status?.nodeCount ?? 0} 个节点`); }
    catch (error) { notify(`“${item.name}”刷新失败：${error.message}`, true); }
    finally { setBusy(''); await reload().catch(() => {}); }
  };
  const refreshAll = async () => {
    setBusy('all');
    try { await api('/api/nodes/reload', { method: 'POST', body: '{}' }); notify('全部来源已刷新'); }
    catch (error) { notify(error.message, true); }
    finally { setBusy(''); await reload().catch(() => {}); }
  };
  const rows = [...subscriptions.map(item => ({ ...item, kind: '订阅' })), ...imports.map(item => ({ ...item, kind: '导入' }))];
  return <div>
    <PageHeader title="来源" description={`${rows.length} 个来源 · 订阅默认每 ${globalRefresh} 分钟自动刷新，可在每个订阅里单独设置`} actions={<>
      <Button variant="outline" onClick={refreshAll} disabled={Boolean(busy) || subscriptions.length === 0}>{busy === 'all' ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}全部刷新</Button>
      <Button variant="outline" onClick={() => setImportDialog({ editing: null })}><Import />导入节点</Button>
      <Button onClick={() => setDialog({ subscription: null })}><Plus />添加订阅</Button>
    </>} />
    <div className="overflow-x-auto rounded-lg border bg-card shadow-sm"><table className="w-full min-w-[980px] text-sm">
      <thead className="whitespace-nowrap bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2.5 font-medium">名称</th><th className="px-3 py-2.5 font-medium">类型</th><th className="px-3 py-2.5 font-medium">节点</th><th className="px-3 py-2.5 font-medium">流量 / 到期</th><th className="px-3 py-2.5 font-medium">拉取状态</th><th className="px-3 py-2.5 font-medium">上次更新</th><th className="px-3 py-2.5 font-medium">自动刷新</th><th className="px-3 py-2.5 font-medium">启用</th><th className="px-3 py-2.5 text-right font-medium">操作</th></tr></thead>
      <tbody>{rows.length === 0 && <EmptyRow columns={9}>尚未添加节点来源</EmptyRow>}{rows.map(item => { const health = statusById.get(item.id); const isSub = item.kind === '订阅'; return <tr key={item.id} className="border-t hover:bg-muted/35">
        <td className="px-3 py-3"><div className="font-medium">{item.name}</div>{item.url && <div className="mt-0.5 max-w-52 truncate text-xs text-muted-foreground" title={item.url}>{item.url}</div>}</td>
        <td className="px-3 py-3"><Badge variant="outline">{item.kind}</Badge></td><td className="px-3 py-3 tabular-nums">{health?.nodeCount ?? item.nodeCount ?? '-'}{health?.retiredCount ? <div className="whitespace-nowrap text-xs text-muted-foreground">另 {health.retiredCount} 个已移除</div> : null}</td>
        <td className="px-3 py-3">{isSub ? <QuotaCell userinfo={health?.userinfo} /> : <span className="text-muted-foreground">-</span>}</td>
        <td className="px-3 py-3">{health ? <Tooltip content={health.ok ? '最近一次拉取成功' : `${health.error || '失败'}${health.stale ? '\n沿用上次成功拉取的节点' : ''}`}><span className="inline-flex"><Badge variant={health.ok ? 'success' : 'danger'} className="max-w-32 truncate">{health.ok ? '正常' : health.stale ? '失败，沿用旧节点' : health.error || '失败'}</Badge></span></Tooltip> : <span className="text-muted-foreground">{item.enabled === false ? '已停用' : '待加载'}</span>}</td>
        <td className="whitespace-nowrap px-3 py-3 tabular-nums text-muted-foreground">{isSub ? formatTime(health?.lastSuccessAt) : formatTime(item.addedAt)}</td>
        <td className="whitespace-nowrap px-3 py-3">{isSub ? <><div>{refreshLabel(item, globalRefresh)}</div>{health?.nextRefreshAt && item.enabled !== false && <div className="mt-0.5 text-xs tabular-nums text-muted-foreground">下次 {formatTime(health.nextRefreshAt)}</div>}</> : <span className="text-muted-foreground">-</span>}</td>
        <td className="px-3 py-3"><Switch checked={item.enabled !== false} onCheckedChange={() => toggle(item)} aria-label={`切换${item.kind} ${item.name}`} /></td>
        <td className="px-3 py-3"><div className="flex justify-end gap-1">
          {isSub && <Button size="sm" variant="outline" onClick={() => refresh(item)} disabled={Boolean(busy) || item.enabled === false}>{busy === item.id ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}刷新</Button>}
          <Button size="sm" variant="ghost" onClick={() => isSub ? setDialog({ subscription: item }) : setImportDialog({ editing: item })}><Pencil />编辑</Button>
          <Button size="sm" variant="ghost" className="text-red-700 hover:text-red-800" onClick={() => isSub ? removeSubscription(item) : removeImport(item)}><Trash2 />删除</Button>
        </div></td>
      </tr>; })}</tbody>
    </table></div>
    <SubscriptionDialog open={Boolean(dialog)} subscription={dialog?.subscription || null} globalRefresh={globalRefresh} onClose={() => setDialog(null)} onSaved={reload} notify={notify} />
    <ImportDialog open={Boolean(importDialog)} editing={importDialog?.editing || null} onClose={() => setImportDialog(null)} onSaved={reload} notify={notify} />
  </div>;
}

export function SubscriptionsPage() {
  const { subscriptions, imports, system, monitoring, reload, notify } = useApp();
  return <SourcesView subscriptions={subscriptions} imports={imports} sourceStatus={(system.sourceStatus || []).filter(Boolean)} globalRefresh={monitoring?.subscriptionRefreshMinutes ?? 30} reload={reload} notify={notify} />;
}
