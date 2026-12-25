import { useEffect, useRef, useState } from 'react';
import { ChevronDown, CircleCheck, MapPin, Pencil, Plus, RotateCcw, Trash2, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { useApp } from '@/lib/app';
import { ago, blockedCheckState, REGION_NAMES } from '@/lib/explain';
import { api } from '@/lib/shared';
import { Callout, Card, Dot, Empty, Row, Rows, SwitchRow } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { PlaceAdd } from './place-add';
import { PlaceForward } from './place-forward';
import { PlaceInstall } from './place-install';
import { RegionPicker } from './place-region';

// One sentence and a dot colour: is this place working.
function placeState(place, summary) {
  if (!place.enabled) return ['idle', '已停用'];
  if (place.online === false) {
    if (place.type === 'local') return ['bad', '检测程序没在运行'];
    if (place.type === 'forward') return ['bad', '连不上'];
    return ['bad', place.lastSeen ? `断开了，${ago(place.lastSeen)}还在` : '还没连上'];
  }
  if (place.online == null) return ['idle', '正在连接…'];
  if (place.monitor === false) return ['ok', '已连上，不参加定时检测'];
  if (!summary?.total) return ['ok', '正常，还没有节点可测'];
  if (summary.pending === summary.total) return ['ok', '正常，还没测过节点'];
  return ['ok', `正常，${summary.total} 个节点里 ${summary.online} 个能连上`];
}

// What the list as a whole can tell, and the one thing to do about it.
function PlacesVerdict({ places, onAdd, onPatch }) {
  const tellsApart = '暂时分不清节点是被墙还是坏了';
  const { ready, missing } = blockedCheckState(places);
  if (ready) {
    const offline = Object.keys(REGION_NAMES).find(region => places
      .filter(place => place.enabled && place.monitor !== false && place.region === region).every(place => place.online === false));
    if (offline) return <Callout tone="warning" icon={TriangleAlert} title={`${REGION_NAMES[offline]}检测点都断开了，${tellsApart}`}>点开它，看看怎么重新连上。</Callout>;
    return <Callout tone="good" icon={CircleCheck} title="可以分清是被墙还是坏了">国内、海外都有检测点。</Callout>;
  }
  const unset = places.find(place => place.enabled && !place.region);
  if (unset) return <Callout tone="warning" icon={TriangleAlert} title={tellsApart}>先在下面选一下「{unset.name}」在国内还是海外。</Callout>;
  const title = `还缺一个${REGION_NAMES[missing]}检测点，${tellsApart}`;
  const idle = places.find(place => place.region === missing);
  if (idle) return <Callout tone="warning" icon={TriangleAlert} title={title} action={<Button onClick={() => onPatch(idle, { enabled: true, monitor: true })}>打开「{idle.name}」</Button>}>「{idle.name}」{idle.enabled ? '没有参加定时检测' : '已停用'}。</Callout>;
  return <Callout tone="warning" icon={TriangleAlert} title={title} action={<Button onClick={() => onAdd(missing)}><Plus />添加{REGION_NAMES[missing]}检测点</Button>} />;
}

const certificateNotes = place => [
  place.pinned && '只认一张固定证书', place.customCa && '用自己的 CA 证书', place.mtls && '会出示客户端证书', place.customBuildToken && '有编译 token'
].filter(Boolean).join('、');

function PlaceDetails({ place, busy, onPatch, onReinstall, onEdit, onRemove }) {
  const broken = place.enabled && place.online === false;
  const address = place.url || place.remote;
  const notes = certificateNotes(place);
  return <div className="border-t bg-muted/30">
    {broken && <div className="px-5 pt-4"><Callout tone="danger" icon={TriangleAlert} title={place.type === 'reverse' ? '在那台机器上重新运行安装命令' : place.type === 'forward' ? '检查那台机器上的服务，再核对地址和密码' : '重启一次面板'}>
      {place.type === 'reverse' ? '命令找不到了，就点下面的「重新生成安装命令」。' : place.error || '没有查到具体原因。'}
    </Callout></div>}
    <Rows className={broken && !place.region ? 'mt-4 border-t' : ''}>
      {place.region && <Row title="这台机器在"><RegionPicker value={place.region} disabled={busy} onChange={region => onPatch(place, { region })} /></Row>}
      <SwitchRow title="参加定时检测" hint="关掉后只在你手动测试时用它" checked={place.monitor !== false} disabled={busy || !place.enabled} onChange={monitor => onPatch(place, { monitor })} />
      <div className="grid gap-1.5 break-all px-5 py-3.5 text-xs text-muted-foreground">
        {place.type === 'local' && <div>就是运行面板的这台机器</div>}
        <div>版本：{place.version || '未知'}</div>
        {address && <div>地址：{address}</div>}
        {place.type === 'reverse' && place.sessions > 0 && <div>连接数：{place.sessions}</div>}
        {notes && <div>加密：{notes}</div>}
        <div>编号：{place.id}</div>
      </div>
    </Rows>
    {place.type !== 'local' && <div className="flex flex-wrap gap-2 border-t px-5 py-3.5">
      {place.type === 'forward' && <Button variant="outline" disabled={busy} onClick={() => onEdit(place)}><Pencil />编辑</Button>}
      {place.type === 'reverse' && <Button variant="outline" disabled={busy} onClick={() => onReinstall(place)}><RotateCcw />重新生成安装命令</Button>}
      <Button variant="ghost" className="text-red-700 hover:text-red-800" disabled={busy} onClick={() => onRemove(place)}><Trash2 />删除</Button>
    </div>}
  </div>;
}

function PlaceItem({ place, summary, busy, onPatch, ...actions }) {
  const [open, setOpen] = useState(false);
  const [tone, text] = placeState(place, summary);
  return <div>
    <div className="flex items-center gap-3 pr-5">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-3 py-4 pl-5 text-left">
        <Dot tone={tone} />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2"><span className="truncate text-sm font-medium">{place.name}</span>{place.region && <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{REGION_NAMES[place.region]}</span>}</span>
          <span className={cn('mt-0.5 block text-xs leading-5', tone === 'bad' ? 'text-red-700' : 'text-muted-foreground')}>{text}</span>
        </span>
        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      <Switch checked={place.enabled} disabled={busy} onCheckedChange={enabled => onPatch(place, { enabled })} aria-label={`使用 ${place.name}`} />
    </div>
    {!place.region && <div className="mx-5 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">这台机器在国内还是海外？<RegionPicker value={null} disabled={busy} onChange={region => onPatch(place, { region })} label={`${place.name} 在国内还是海外`} /></div>}
    {open && <PlaceDetails place={place} busy={busy} onPatch={onPatch} {...actions} />}
  </div>;
}

export function PlacesSettings() {
  const { probes, reload, notify } = useApp();
  const [places, setPlaces] = useState(probes);
  const [busy, setBusy] = useState(() => new Set());
  const [dialog, setDialog] = useState(null); // { kind: 'add', region } | { kind: 'install', info, again } | { kind: 'edit', place }
  const copied = useRef(false);
  const writes = useRef(0); // a list requested before a change must not overwrite the change
  const load = async () => {
    const seen = writes.current;
    const { backends } = await api('/api/backends');
    if (seen === writes.current) setPlaces(backends);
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
    try { await run(); } catch (error) { notify(error.message, true); } finally {
      setBusy(current => { const next = new Set(current); next.delete(place.id); return next; });
      refresh();
    }
  };
  const change = (id, body) => setPlaces(current => current.map(item => (item.id === id ? { ...item, ...body } : item)));
  const patch = (place, body) => {
    if (place.type === 'local' && body.enabled === false && !confirm(`停用「${place.name}」？就不再从面板这台机器测节点了，随时可以再打开。`)) return;
    act(place, async () => {
      change(place.id, body);
      try { await api(`/api/backends/${place.id}`, { method: 'PATCH', body: JSON.stringify(body) }); }
      catch (error) { change(place.id, Object.fromEntries(Object.keys(body).map(key => [key, place[key]]))); throw error; }
    });
  };
  const install = (info, again = false) => { copied.current = false; setDialog({ kind: 'install', info, again }); };
  const reinstall = place => {
    if (!confirm(`给「${place.name}」重新生成安装命令？旧命令马上失效，它会断开，要在那台机器上运行新命令才能再连上。`)) return;
    act(place, async () => {
      const info = await api(`/api/backends/${place.id}/rotate`, { method: 'POST', body: '{}' });
      change(place.id, { online: false });
      install(info, true);
    });
  };
  const remove = place => {
    if (!confirm(`删除检测点「${place.name}」？它测过的记录也会一起删掉，不能恢复。`)) return;
    act(place, () => api(`/api/backends/${place.id}`, { method: 'DELETE' }));
  };
  const online = installing && places.find(place => place.id === dialog.info.backend.id)?.online === true;
  const close = () => {
    if (installing && !online) {
      const later = `在列表里点开「${dialog.info.backend.name}」，点「重新生成安装命令」`;
      if (copied.current) notify(`还没连上也没关系。命令弄丢了，就${later}`);
      else if (!confirm(`它还没连上，关掉后就看不到这条命令了。\n以后要用：${later}。\n\n现在关掉吗？`)) return;
    }
    setDialog(null);
  };
  const saved = () => { setDialog(null); refresh(); };
  const add = (region = 'cn') => setDialog({ kind: 'add', region });

  return <>
    {places.length > 0 && <PlacesVerdict places={places} onAdd={add} onPatch={patch} />}
    <Card title="检测点" description="从这些机器去测你的节点" action={places.length > 0 && <Button variant="outline" onClick={() => add()}><Plus />添加检测点</Button>}>
      {places.length === 0
        ? <Empty icon={MapPin} title="还没有检测点" action={<Button onClick={() => add()}><Plus />添加检测点</Button>}>至少要有一台机器，才能测节点。</Empty>
        : <Rows className="mt-3 border-t">{places.map(place => <PlaceItem key={place.id} place={place} summary={probes.find(probe => probe.id === place.id)?.summary} busy={busy.has(place.id)}
          onPatch={patch} onReinstall={reinstall} onEdit={item => setDialog({ kind: 'edit', place: item })} onRemove={remove} />)}</Rows>}
    </Card>
    <Dialog open={Boolean(dialog)} onOpenChange={open => { if (!open) close(); }}>
      {/* A stray click next to the dialog must not throw away a command shown once or a filled form. */}
      <DialogContent className="grid-cols-[minmax(0,1fr)]" onInteractOutside={event => event.preventDefault()}>
        {dialog?.kind === 'add' && <PlaceAdd defaultRegion={dialog.region} notify={notify} onClose={close} onSaved={saved} onCreated={info => { install(info); refresh(); }} />}
        {dialog?.kind === 'install' && <PlaceInstall info={dialog.info} again={dialog.again} online={online} notify={notify} onCopied={() => { copied.current = true; }} onClose={close} />}
        {dialog?.kind === 'edit' && <PlaceForward editing={dialog.place} notify={notify} onClose={close} onSaved={saved} />}
      </DialogContent>
    </Dialog>
  </>;
}
