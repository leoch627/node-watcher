import { useEffect, useRef, useState } from 'react';
import { BellOff, Check, Globe2, LoaderCircle, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useApp } from '@/lib/app';
import { ago, lasting } from '@/lib/explain';
import { api } from '@/lib/shared';
import { Advanced, Callout, Card, Dot, Empty, Field, Rows } from '@/lib/ui';
import { useAutoSave } from './advanced';

const plainError = text => (text || '没有查到原因').replace(/^返回 HTTP (\d+)$/, '网站报错 $1');

// { tone, text }: one sentence about a site.
function siteState(site) {
  if (!site.enabled) return { tone: 'idle', text: '已停用，不检查' };
  if (site.online == null) return { tone: 'idle', text: '正在检查，一分钟内出结果' };
  if (site.online) {
    if (site.confirmedDown) return { tone: 'warn', text: '刚能打开，再确认一下' };
    return { tone: 'ok', text: `正常 · ${site.ms == null ? '' : `${site.ms} ms · `}${ago(site.lastCheck)}检查` };
  }
  if (!site.confirmedDown) return { tone: 'warn', text: `刚才没打开，再确认一下：${plainError(site.error)}` };
  return { tone: 'bad', text: `打不开，已经 ${lasting(site.since)}，${plainError(site.error)}` };
}

function parseSiteUrl(text) {
  const value = text.trim();
  if (!value) throw new Error('还没填网址');
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`);
    if (['http:', 'https:'].includes(url.protocol)) return url;
  } catch { /* reported below */ }
  throw new Error('网址不对，应该像 example.com 这样');
}

function SiteDialog({ site, onClose, onSaved }) {
  const { notify } = useApp();
  const [form, setForm] = useState({ url: site.url || '', name: site.name || '', keyword: site.keyword || '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = key => ({ value: form[key], onChange: event => setForm({ ...form, [key]: event.target.value }) });
  const save = async event => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const url = parseSiteUrl(form.url).toString();
      // A name that was only the old address follows the new one.
      const automatic = site.id && form.name === site.name && site.name === new URL(site.url).host;
      const body = { url, name: automatic ? '' : form.name.trim(), keyword: form.keyword.trim() };
      await api(`/api/site-checks${site.id ? `/${site.id}` : ''}`, { method: site.id ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      notify(site.id ? '已保存' : '已添加');
      onSaved();
      onClose();
    } catch (problem) { setError(problem.message); setBusy(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent><form onSubmit={save} className="grid gap-5">
    <DialogHeader><DialogTitle>{site.id ? '编辑网站' : '添加网站'}</DialogTitle><DialogDescription>填不用登录就能打开的网址</DialogDescription></DialogHeader>
    <Field label="网址"><Input autoFocus inputMode="url" autoCapitalize="none" autoComplete="off" placeholder="example.com" {...field('url')} /></Field>
    <Advanced className="-mx-6 border-b" title="名字和更多" defaultOpen={Boolean(site.id)}><div className="grid gap-4 px-6 py-4">
      <Field label="名字" hint="不填就用网址"><Input maxLength={40} {...field('name')} /></Field>
      <Field label="页面必须包含的文字" hint="不填就只看能不能打开"><Input maxLength={200} {...field('keyword')} /></Field>
    </div></Advanced>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <DialogFooter><Button type="button" variant="outline" onClick={onClose} disabled={busy}>取消</Button><Button disabled={busy}>{busy ? <LoaderCircle className="animate-spin" /> : <Check />}{site.id ? '保存' : '添加'}</Button></DialogFooter>
  </form></DialogContent></Dialog>;
}

export function SitesSettings() {
  const { notifications, notify, go } = useApp();
  const [sites, setSites] = useState(null);
  const [editing, setEditing] = useState(null); // {} = a new one
  const [failed, setFailed] = useState('');
  const request = useRef(0);
  // Answers that arrive after a newer request are dropped.
  const load = async () => {
    const current = ++request.current;
    try {
      const data = await api('/api/site-checks');
      if (current === request.current) { setSites(data.sites); setFailed(''); }
    } catch (error) { if (current === request.current) setFailed(error.message); }
  };
  useEffect(() => { load(); const timer = setInterval(load, 15000); return () => clearInterval(timer); }, []);
  const { local, save } = useAutoSave(async patch => {
    for (const [id, enabled] of Object.entries(patch)) await api(`/api/site-checks/${id}`, { method: 'PATCH', body: JSON.stringify({ enabled }) });
  }, { after: load });
  const remove = async site => {
    if (!confirm(`删除「${site.name}」？以后不再检查它。`)) return;
    try { await api(`/api/site-checks/${site.id}`, { method: 'DELETE' }); notify('已删除'); await load(); } catch (error) { notify(`没删掉：${error.message}`, true); }
  };
  const silent = !['telegram', 'bark', 'email'].some(type => notifications[type]?.enabled);
  const addButton = <Button onClick={() => setEditing({})}><Plus />添加网站</Button>;

  return <>
    {silent && <Callout tone="warning" icon={BellOff} title="还没开通知，网站打不开也不会告诉你" action={<Button size="sm" onClick={() => go('settings', 'notify')}>去开通知</Button>} />}
    {failed && <Callout tone="danger" title="网站列表没取到" action={<Button size="sm" variant="outline" onClick={load}>重试</Button>}>{failed}</Callout>}
    {sites === null ? !failed && <LoaderCircle className="mx-auto my-12 size-5 animate-spin text-muted-foreground" aria-label="加载中" />
      : sites.length === 0 ? <Card><Empty icon={Globe2} title="还没有要盯的网站" action={addButton}>填一个网址，每分钟打开一次，打不开就通知你。</Empty></Card>
        : <Card title="网站" description="每分钟打开一次，连续 3 次打不开就通知你" action={addButton}><Rows className="mt-3">{sites.map(item => {
          const site = { ...item, enabled: local[item.id] ?? item.enabled };
          const state = siteState(site);
          return <div key={site.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3.5">
            <Dot tone={state.tone} />
            <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium" title={site.url}>{site.name}</div>
              <div className={`mt-0.5 text-xs leading-5 break-words ${state.tone === 'bad' ? 'text-red-700' : 'text-muted-foreground'}`}>{state.text}</div></div>
            <div className="order-last flex basis-full gap-1 pl-4 sm:order-none sm:basis-auto sm:pl-0">
              <Button size="sm" variant="ghost" onClick={() => setEditing(site)} aria-label={`编辑 ${site.name}`}><Pencil />编辑</Button>
              <Button size="sm" variant="ghost" className="text-red-700 hover:text-red-800" onClick={() => remove(site)} aria-label={`删除 ${site.name}`}><Trash2 />删除</Button>
            </div>
            <Switch checked={site.enabled} onCheckedChange={enabled => save({ [site.id]: enabled })} aria-label={`检查 ${site.name}`} />
          </div>;
        })}</Rows><p className="border-t px-5 py-3 text-xs text-muted-foreground">别盯和本面板装在同一台机器上的网站：机器坏了，就没人通知你了。</p></Card>}
    {editing && <SiteDialog site={editing} onClose={() => setEditing(null)} onSaved={load} />}
  </>;
}
