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

// Websites the master checks every minute, e.g. a panel that cannot report its own outage.
function SitesSection({ notify }) {
  const [sites, setSites] = useState([]);
  const [form, setForm] = useState(null); // { id?, name, url, keyword } while the dialog is open
  const [busy, setBusy] = useState(false);
  const load = async () => { try { setSites((await api('/api/site-checks')).sites); } catch (error) { notify(error.message, true); } };
  useEffect(() => { load(); const timer = setInterval(load, 15000); return () => clearInterval(timer); }, []);
  const act = async run => { setBusy(true); try { await run(); await load(); } catch (error) { notify(error.message, true); } finally { setBusy(false); } };
  const save = event => {
    event.preventDefault();
    const { id, name, url, keyword } = form;
    act(async () => {
      await api(`/api/site-checks${id ? `/${id}` : ''}`, { method: id ? 'PATCH' : 'POST', body: JSON.stringify({ name, url, keyword }) });
      setForm(null); notify('网站已保存');
    });
  };
  const toggle = site => act(() => api(`/api/site-checks/${site.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !site.enabled }) }));
  const remove = site => { if (confirm(`删除网站“${site.name}”？`)) act(() => api(`/api/site-checks/${site.id}`, { method: 'DELETE' })); };
  return <section className="rounded-lg border bg-card p-6 shadow-sm">
    <div className="mb-2 flex items-center gap-2"><Globe2 className="size-4" /><h2 className="text-base font-semibold">网站监控</h2></div>
    <p className="mb-5 text-sm text-muted-foreground">主控每分钟打开一次这些网址，连续 3 次失败就通过下方「状态告警」的渠道通知，恢复后再通知一次。适合盯着自己挂了就发不出告警的面板；主控不要和被监控的网站放在同一台机器上。</p>
    <div className="overflow-x-auto rounded-lg border bg-card shadow-sm"><table className="w-full min-w-[640px] text-sm">
      <thead className="whitespace-nowrap bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2.5 font-medium">网站</th><th className="px-4 py-2.5 font-medium">状态</th><th className="px-4 py-2.5 font-medium">上次检查</th><th className="px-4 py-2.5 font-medium">启用</th><th className="px-4 py-2.5 text-right font-medium">操作</th></tr></thead>
      <tbody>{sites.length === 0 && <EmptyRow columns={5}>尚未添加网站</EmptyRow>}{sites.map(site => <tr key={site.id} className="border-t">
        <td className="px-4 py-3"><div className="font-medium">{site.name}</div><div className="mt-0.5 max-w-72 truncate text-xs text-muted-foreground" title={site.url}>{site.url}</div></td>
        <td className="px-4 py-3">{!site.enabled ? <Badge variant="outline">已停用</Badge> : site.online == null ? <Badge variant="outline">检测中</Badge> : site.online ? <Badge variant="success">正常 {site.ms} ms</Badge> : <><Badge variant="danger">打不开</Badge><div className="mt-1 text-xs text-red-700">{site.error}</div></>}</td>
        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-muted-foreground">{formatTime(site.lastCheck)}</td>
        <td className="px-4 py-3"><Switch checked={site.enabled} onCheckedChange={() => toggle(site)} disabled={busy} aria-label={`启用 ${site.name}`} /></td>
        <td className="px-3 py-3"><div className="flex justify-end gap-1"><Button size="sm" variant="ghost" onClick={() => setForm({ id: site.id, name: site.name, url: site.url, keyword: site.keyword || '' })} disabled={busy}><Pencil />编辑</Button><Button size="sm" variant="ghost" className="text-red-700 hover:text-red-800" onClick={() => remove(site)} disabled={busy}><Trash2 />删除</Button></div></td>
      </tr>)}</tbody>
    </table></div>
    <Button className="mt-4" variant="outline" onClick={() => setForm({ name: '', url: '', keyword: '' })}><Plus />添加网站</Button>
    <Dialog open={Boolean(form)} onOpenChange={open => { if (!open) setForm(null); }}>
      <DialogContent>{form && <form onSubmit={save} className="grid gap-4"><DialogHeader><DialogTitle>{form.id ? '编辑网站' : '添加网站'}</DialogTitle><DialogDescription>返回 HTTP 2xx 才算正常。请填不用登录就能打开的地址。</DialogDescription></DialogHeader>
        <label className="grid gap-2 text-sm font-medium">地址<Input type="url" value={form.url} onChange={e => setForm({ ...form, url: e.target.value })} placeholder="https://example.com/healthz" required /></label>
        <label className="grid gap-2 text-sm font-medium">名称（可不填）<Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} maxLength={40} /></label>
        <label className="grid gap-2 text-sm font-medium">页面必须包含的文字（可不填）<Input value={form.keyword} onChange={e => setForm({ ...form, keyword: e.target.value })} maxLength={200} /></label>
        <DialogFooter><Button type="button" variant="outline" onClick={() => setForm(null)}>取消</Button><Button disabled={busy}>{busy ? <LoaderCircle className="animate-spin" /> : <Check />}保存</Button></DialogFooter>
      </form>}</DialogContent>
    </Dialog>
  </section>;
}

export function SitesSettings() {
  const { notify } = useApp();
  return <SitesSection notify={notify} />;
}
