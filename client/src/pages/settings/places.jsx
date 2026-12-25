// Probes (miaospeed backends): every field in one table, plus the dialogs that add and edit them.
import { useEffect, useRef, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useApp } from '@/lib/app';
import { CopyValue } from '@/lib/copy-field';
import { ago, REGION_NAMES } from '@/lib/explain';
import { api, backendTypeLabels, formatTime } from '@/lib/shared';
import { DataTable, Dot, NoData, Note, Panel, TD, TR } from '@/lib/ui';
import { PlaceAdd } from './place-add';
import { PlaceForward } from './place-forward';
import { PlaceInstall } from './place-install';
import { RegionSelect } from './place-region';

const HEAD = ['名称', '状态', 'ID', '类型', '位置', '版本', '地址 / IP',
  { label: '连接 / 忙', title: '反向连接数 / 正在执行任务的连接数', className: 'text-right' },
  { label: '节点', title: '在线 / 离线 / 待检测', className: 'text-right' },
  { label: '最后在线 / 检查', title: '反向：最后在线；正向：上次连接检查' }, '启用',
  { label: '巡检', title: '参与定时巡检；关闭后仍可用于手动测试' }, { label: '操作', className: 'pr-3 text-right' }];

function placeState(place) {
  if (!place.enabled) return ['idle', '停用'];
  if (place.online) return ['ok', '在线'];
  return place.online === false ? ['bad', '离线'] : ['idle', '待检查'];
}

// The blocked verdict compares monitoring probes in mainland China with those overseas.
function BlockedCheck({ places }) {
  const sides = Object.entries(REGION_NAMES).map(([region, name]) => {
    const list = places.filter(place => place.enabled && place.monitor !== false && place.region === region);
    return { name, total: list.length, online: list.filter(place => place.online).length };
  });
  const counts = sides.map(side => `${side.name} ${side.online}/${side.total} 在线`).join('，');
  const missing = sides.filter(side => !side.total).map(side => side.name).join('、');
  if (missing) return <Note tone="warning">被墙判定：不可用，缺{missing}探针（需启用、参与巡检并设置位置）。{counts}</Note>;
  const offline = sides.filter(side => !side.online).map(side => side.name).join('、');
  if (offline) return <Note tone="warning">被墙判定：暂不可用，{offline}探针全部离线。{counts}</Note>;
  return <Note>被墙判定：可用。{counts}</Note>;
}

// Reverse probes have no edit dialog, so they are renamed here: Enter or leaving the field saves, Esc cancels.
function PlaceName({ place, tone, busy, onPatch }) {
  const [draft, setDraft] = useState(null);
  const save = () => {
    const name = draft?.trim();
    setDraft(null);
    if (name && name !== place.name) onPatch(place, { name });
  };
  if (draft != null) return <Input autoFocus className="h-7 w-36 px-2 text-xs" maxLength={40} value={draft} aria-label={`${place.name} 的新名称`} onChange={event => setDraft(event.target.value)} onBlur={save}
    onKeyDown={event => { if (event.nativeEvent.isComposing) return; if (event.key === 'Enter') save(); if (event.key === 'Escape') setDraft(null); }} />;
  return <span className="flex max-w-28 items-center gap-1.5 sm:max-w-44" title={place.name}>
    <Dot tone={tone} /><span className="truncate font-medium">{place.name}</span>
    {place.type === 'reverse' && <button type="button" disabled={busy} title="重命名" aria-label={`重命名 ${place.name}`} className="shrink-0 text-muted-foreground hover:text-foreground" onClick={() => setDraft(place.name)}><Pencil className="size-3" /></button>}
  </span>;
}

function PlaceRow({ place, summary, busy, notify, onPatch, onRotate, onEdit, onRemove }) {
  const [tone, state] = placeState(place);
  const address = place.url || place.remote;
  const seen = place.type === 'reverse' ? place.lastSeen : place.checkedAt;
  const marks = [place.mtls && 'mTLS', place.pinned && '指纹', place.customCa && 'CA', place.customBuildToken && '编译 token'].filter(Boolean);
  return <>
    <TR>
      <TD first><PlaceName place={place} tone={tone} busy={busy} onPatch={onPatch} /></TD>
      <TD className={`whitespace-nowrap ${tone === 'bad' ? 'text-red-700' : tone === 'idle' ? 'text-muted-foreground' : ''}`}>{state}</TD>
      <TD className="whitespace-nowrap"><CopyValue value={place.id} label="ID" notify={notify} /></TD>
      <TD><span className="flex min-w-20 max-w-32 flex-wrap gap-1 whitespace-nowrap"><Badge variant="outline">{backendTypeLabels[place.type]}</Badge>{marks.map(mark => <Badge key={mark} variant="outline">{mark}</Badge>)}</span></TD>
      <TD><RegionSelect className="w-[5.75rem]" value={place.region} disabled={busy} onChange={region => onPatch(place, { region })} aria-label={`${place.name} 的位置`} /></TD>
      <TD className="whitespace-nowrap font-mono text-[11px]">{place.version || '-'}</TD>
      <TD className="min-w-32 max-w-52 break-all font-mono text-[11px]">{address || '-'}</TD>
      <TD num>{place.sessions ?? '-'} / {place.busy ?? '-'}</TD>
      <TD num>{summary?.total ? <><span className="text-emerald-700">{summary.online}</span> / <span className={summary.offline ? 'text-red-700' : ''}>{summary.offline}</span> / <span className="text-muted-foreground">{summary.pending}</span></> : '-'}</TD>
      <TD className="whitespace-nowrap font-mono text-[11px]" title={seen ? `${ago(seen)} 前` : undefined}>{formatTime(seen)}</TD>
      <TD><Switch checked={place.enabled} disabled={busy} onCheckedChange={enabled => onPatch(place, { enabled })} aria-label={`启用 ${place.name}`} /></TD>
      <TD><Switch checked={place.monitor !== false} disabled={busy || !place.enabled} onCheckedChange={monitor => onPatch(place, { monitor })} aria-label={`${place.name} 参与巡检`} /></TD>
      <TD className="pr-3">{place.type !== 'local' && <div className="flex justify-end">
        {place.type === 'forward' && <Button size="sm" variant="ghost" disabled={busy} onClick={() => onEdit(place)} aria-label={`编辑 ${place.name}`}>编辑</Button>}
        {place.type === 'reverse' && <Button size="sm" variant="ghost" disabled={busy} onClick={() => onRotate(place)} aria-label={`重置 token ${place.name}`}>重置 token</Button>}
        <Button size="sm" variant="ghost" className="text-red-700 hover:text-red-800" disabled={busy} onClick={() => onRemove(place)} aria-label={`删除 ${place.name}`}>删除</Button>
      </div>}</TD>
    </TR>
    {place.enabled && place.error && <tr><td colSpan={HEAD.length} className="px-3 pb-1.5"><div className="sticky left-3 w-fit max-w-[calc(100vw-4rem)] break-all font-mono text-[11px] text-red-700">{place.error}</div></td></tr>}
  </>;
}

export function PlacesSettings() {
  const { probes, reload, notify } = useApp();
  const [places, setPlaces] = useState(probes);
  const [busy, setBusy] = useState(() => new Set());
  const [dialog, setDialog] = useState(null); // { kind: 'add' } | { kind: 'install', info } | { kind: 'forward', place }
  const copied = useRef(false);
  // A list requested before or during a change must not overwrite it.
  const writes = useRef(0);
  const pending = useRef(0);
  const load = async () => {
    const seen = writes.current;
    const { backends } = await api('/api/backends');
    if (seen === writes.current && !pending.current) setPlaces(backends);
  };
  const installing = dialog?.kind === 'install';
  useEffect(() => {
    load().catch(error => notify(error.message, true));
    const timer = setInterval(() => load().catch(() => {}), installing ? 2000 : 10000);
    return () => clearInterval(timer);
  }, [installing]);
  const refresh = () => { writes.current += 1; return Promise.all([load(), reload()]).catch(() => {}); };

  const act = async (place, run) => {
    setBusy(current => new Set(current).add(place.id));
    writes.current += 1;
    pending.current += 1;
    try { await run(); } catch (error) { notify(error.message, true); } finally {
      pending.current -= 1;
      setBusy(current => { const next = new Set(current); next.delete(place.id); return next; });
      refresh();
    }
  };
  const change = (id, body) => setPlaces(current => current.map(item => (item.id === id ? { ...item, ...body } : item)));
  const patch = (place, body) => {
    if (place.type === 'local' && body.enabled === false && !confirm('停用本机探针？miaospeed 进程会停止，重新启用后自动启动。')) return;
    act(place, async () => {
      change(place.id, body);
      try { await api(`/api/backends/${place.id}`, { method: 'PATCH', body: JSON.stringify(body) }); }
      catch (error) { change(place.id, Object.fromEntries(Object.keys(body).map(key => [key, place[key]]))); throw error; }
    });
  };
  const install = info => { copied.current = false; setDialog({ kind: 'install', info }); };
  const rotate = place => {
    if (!confirm(`重置「${place.name}」的 token？旧 token 立即失效，现有连接会断开，需用新命令重新部署。`)) return;
    act(place, async () => {
      const info = await api(`/api/backends/${place.id}/rotate`, { method: 'POST', body: '{}' });
      change(place.id, { online: false, sessions: 0, busy: 0 });
      install(info);
    });
  };
  const remove = place => {
    if (!confirm(`删除探针「${place.name}」？其检测记录一并删除，不可恢复。`)) return;
    act(place, () => api(`/api/backends/${place.id}`, { method: 'DELETE' }));
  };
  const installed = installing ? places.find(place => place.id === dialog.info.backend.id) : null;
  const close = () => {
    if (installing && !installed?.online && !copied.current && !confirm('探针尚未连接，token 和命令关闭后不再显示（可重置 token 重新获取）。关闭？')) return;
    setDialog(null);
  };
  const saved = () => { setDialog(null); refresh(); };

  return <>
    <BlockedCheck places={places} />
    <Panel title="探针" meta={`${places.filter(place => place.enabled && place.online).length} / ${places.filter(place => place.enabled).length} 在线`} action={<>
      <Button size="sm" variant="outline" onClick={() => setDialog({ kind: 'add' })}><Plus />添加反向探针</Button>
      <Button size="sm" variant="outline" onClick={() => setDialog({ kind: 'forward', place: null })}><Plus />添加正向探针</Button>
    </>}>
      {places.length === 0 ? <NoData>没有探针（本机 miaospeed 未启用）</NoData> : <DataTable head={HEAD} minWidth={1120}>
        {places.map(place => <PlaceRow key={place.id} place={place} summary={probes.find(probe => probe.id === place.id)?.summary} busy={busy.has(place.id)} notify={notify}
          onPatch={patch} onRotate={rotate} onEdit={item => setDialog({ kind: 'forward', place: item })} onRemove={remove} />)}
      </DataTable>}
    </Panel>
    <Dialog open={Boolean(dialog)} onOpenChange={open => { if (!open) close(); }}>
      {/* A stray click next to the dialog must not throw away a token shown once or a filled form. */}
      <DialogContent aria-describedby={undefined} className="max-w-2xl grid-cols-[minmax(0,1fr)] p-4" onInteractOutside={event => event.preventDefault()}>
        {dialog?.kind === 'add' && <PlaceAdd notify={notify} onClose={close} onCreated={info => { install(info); refresh(); }} />}
        {dialog?.kind === 'install' && <PlaceInstall info={dialog.info} place={installed} notify={notify} onCopied={() => { copied.current = true; }} onClose={close} />}
        {dialog?.kind === 'forward' && <PlaceForward editing={dialog.place} notify={notify} onClose={close} onSaved={saved} />}
      </DialogContent>
    </Dialog>
  </>;
}
