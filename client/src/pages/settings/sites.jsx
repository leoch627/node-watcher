import { useEffect, useRef, useState } from 'react';
import { Check, LoaderCircle, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useApp } from '@/lib/app';
import { ago } from '@/lib/explain';
import { api, formatTime } from '@/lib/shared';
import { DataTable, Dot, NoData, Note, Panel, TD, TR } from '@/lib/ui';
import { useAutoSave } from './advanced';

const MAX_SITES = 20;

function siteState(site) {
  if (!site.enabled) return ['idle', '停用'];
  if (site.online == null) return ['idle', '待检测'];
  if (site.online) return site.confirmedDown ? ['warn', '恢复待确认'] : ['ok', '在线'];
  return site.confirmedDown ? ['bad', '离线'] : ['warn', '失败待确认'];
}

function parseSiteUrl(text) {
  const value = text.trim();
  if (!value) throw new Error('URL 不能为空');
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`);
    if (['http:', 'https:'].includes(url.protocol)) return url.toString();
  } catch { /* reported below */ }
  throw new Error('URL 格式错误，仅支持 http:// 和 https://');
}

const EMPTY = { url: '', name: '', keyword: '' };
const input = 'h-7 px-2 text-xs';

function AddSite({ full, onSaved }) {
  const { notify } = useApp();
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = key => ({ value: form[key], onChange: event => { setForm({ ...form, [key]: event.target.value }); setError(''); } });
  const add = async event => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/site-checks', { method: 'POST', body: JSON.stringify({ url: parseSiteUrl(form.url), name: form.name.trim(), keyword: form.keyword.trim() }) });
      setForm(EMPTY);
      notify('已添加');
      onSaved();
    } catch (problem) { setError(problem.message); }
    setBusy(false);
  };
  return <form onSubmit={add} className="border-b bg-muted/20 px-3 py-2">
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
      <Input className={`${input} col-span-2 font-mono sm:col-span-1`} aria-label="URL" placeholder="URL" inputMode="url" autoCapitalize="none" autoComplete="off" {...field('url')} />
      <Input className={input} aria-label="名称" placeholder="名称（默认取 host）" maxLength={40} {...field('name')} />
      <Input className={input} aria-label="关键字" placeholder="响应体关键字（可选）" maxLength={200} {...field('keyword')} />
      <Button size="sm" className="col-span-2 sm:col-span-1" disabled={busy || full}>{busy ? <LoaderCircle className="animate-spin" /> : <Plus />}添加</Button>
    </div>
    {error && <p role="alert" className="mt-1 text-[11px] text-red-700">{error}</p>}
  </form>;
}

// Name, URL and keyword cells of a row that is being edited, and its buttons.
function EditRow({ site, onClose, onSaved }) {
  const { notify } = useApp();
  const [form, setForm] = useState({ url: site.url, name: site.name, keyword: site.keyword || '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const url = parseSiteUrl(form.url);
      // A name that was only the old address follows the new one.
      const automatic = form.name === site.name && site.name === new URL(site.url).host;
      await api(`/api/site-checks/${site.id}`, { method: 'PATCH', body: JSON.stringify({ url, name: automatic ? '' : form.name.trim(), keyword: form.keyword.trim() }) });
      notify('已保存');
      onSaved();
      onClose();
    } catch (problem) { setError(problem.message); setBusy(false); }
  };
  const field = (key, label) => ({
    'aria-label': `${label} ${site.name}`, value: form[key], onChange: event => setForm({ ...form, [key]: event.target.value }),
    onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); save(); } if (event.key === 'Escape' && !busy) onClose(); }
  });
  return <TR>
    <TD first className="whitespace-nowrap">编辑</TD>
    <TD><Input autoFocus className={input} maxLength={40} {...field('name', '编辑名称')} /></TD>
    <TD><Input className={`${input} font-mono`} inputMode="url" autoCapitalize="none" {...field('url', '编辑 URL')} /></TD>
    <TD><Input className={input} maxLength={200} {...field('keyword', '编辑关键字')} /></TD>
    <TD colSpan={5} className="text-red-700">{error && <span role="alert">{error}</span>}</TD>
    <TD><div className="flex justify-end gap-1">
      <Button size="sm" onClick={save} disabled={busy}>{busy ? <LoaderCircle className="animate-spin" /> : <Check />}保存</Button>
      <Button size="sm" variant="ghost" onClick={onClose} disabled={busy} aria-label="取消编辑"><X /></Button>
    </div></TD>
  </TR>;
}

const HEAD = ['状态', '名称', 'URL', '关键字', { label: '响应 ms', className: 'text-right' }, '错误', '离线起始', '上次检查', '启用', ''];

export function SitesSettings() {
  const { notifications, notify, go } = useApp();
  const [sites, setSites] = useState(null);
  const [editing, setEditing] = useState(null);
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
    if (!confirm(`删除「${site.name}」（${site.url}）？`)) return;
    try { await api(`/api/site-checks/${site.id}`, { method: 'DELETE' }); notify('已删除'); await load(); } catch (error) { notify(`删除失败：${error.message}`, true); }
  };
  const silent = !['telegram', 'bark', 'email'].some(type => notifications[type]?.enabled);

  return <>
    {silent && <Note tone="warning" action={<Button size="sm" variant="outline" onClick={() => go('settings', 'notify')}>通知渠道</Button>}>没有启用的通知渠道，告警只写入日志</Note>}
    {failed && <Note tone="danger" action={<Button size="sm" variant="outline" onClick={load}>重试</Button>}>加载失败：{failed}</Note>}
    <Panel title="网站监控" meta={sites && `${sites.length}/${MAX_SITES}`} action={<Button size="sm" variant="ghost" onClick={load} aria-label="刷新"><RefreshCw /></Button>}>
      <p className="border-b px-3 py-1.5 text-[11px] text-muted-foreground">间隔 60s · 超时 15s · 连续 3 次失败告警 · 连续 2 次成功恢复 · 2xx 且包含关键字为在线 · 由面板本机发起，无法监控面板所在机器自身宕机</p>
      <AddSite full={(sites?.length || 0) >= MAX_SITES} onSaved={load} />
      {sites === null ? !failed && <NoData>加载中</NoData> : !sites.length ? <NoData>无监控项</NoData>
        : <DataTable head={HEAD} minWidth={1080}>{sites.map(item => {
          const site = { ...item, enabled: local[item.id] ?? item.enabled };
          if (editing === site.id) return <EditRow key={site.id} site={site} onClose={() => setEditing(null)} onSaved={load} />;
          const [tone, label] = siteState(site);
          return <TR key={site.id}>
            <TD first className="whitespace-nowrap"><Dot tone={tone} className="mr-1.5" />{label}</TD>
            <TD className="max-w-40 truncate font-medium" title={site.name}>{site.name}</TD>
            <TD className="max-w-72 truncate font-mono" title={site.url}><a className="hover:underline" href={site.url} target="_blank" rel="noreferrer">{site.url}</a></TD>
            <TD className="max-w-32 truncate" title={site.keyword}>{site.keyword || '-'}</TD>
            <TD num>{site.ms ?? '-'}</TD>
            <TD className={`max-w-64 break-words ${site.error ? 'text-red-700' : ''}`}>{site.error || '-'}</TD>
            <TD className="whitespace-nowrap font-mono tabular-nums">{site.since ? `${formatTime(site.since)} (${ago(site.since)})` : '-'}</TD>
            <TD className="whitespace-nowrap font-mono tabular-nums">{formatTime(site.lastCheck)}</TD>
            <TD><Switch checked={site.enabled} onCheckedChange={enabled => save({ [site.id]: enabled })} aria-label={`启用 ${site.name}`} /></TD>
            <TD><div className="flex justify-end gap-1">
              <Button size="sm" variant="ghost" onClick={() => setEditing(site.id)} aria-label={`编辑 ${site.name}`} title="编辑"><Pencil /></Button>
              <Button size="sm" variant="ghost" className="text-red-700 hover:text-red-800" onClick={() => remove(site)} aria-label={`删除 ${site.name}`} title="删除"><Trash2 /></Button>
            </div></TD>
          </TR>;
        })}</DataTable>}
    </Panel>
  </>;
}
