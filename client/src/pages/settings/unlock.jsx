import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useApp } from '@/lib/app';
import { ago } from '@/lib/explain';
import { api, formatTime, Select } from '@/lib/shared';
import { DataTable, NoData, Note, Panel, TD, TR } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { NumberParam, Param, SwitchParam, useAutoSave } from './advanced';

const MAX_CHOSEN = 30;
const CATEGORIES = { media: '流媒体', ai: 'AI', social: '社交', games: '游戏', search: '搜索', network: '网络 / IP' };
const REGIONS = {
  global: '全球', cn: '大陆', hk: '香港', tw: '台湾', jp: '日本', kr: '韩国', sg: '新加坡', us: '美国', ca: '加拿大', uk: '英国', de: '德国', fr: '法国',
  es: '西班牙', it: '意大利', nl: '荷兰', ch: '瑞士', eu: '欧洲', ru: '俄罗斯', au: '澳大利亚', nz: '新西兰', in: '印度', th: '泰国', vn: '越南',
  africa: '非洲', latam: '拉丁美洲'
};
const regionName = code => REGIONS[code] || code.toUpperCase();
const regionText = item => item.regions.map(regionName).join('、');

// The order of this list is the order of the columns.
function Chosen({ chosen, byId, onChange, remove }) {
  const [dragged, setDragged] = useState(null);
  const [over, setOver] = useState(null);
  const move = (from, to) => {
    if (from === to || to < 0 || to >= chosen.length) return;
    const next = [...chosen];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };
  const end = () => { setDragged(null); setOver(null); };
  return <ol className="max-h-[70vh] overflow-y-auto text-xs">{chosen.map((id, index) => {
    const name = byId.get(id)?.name || id;
    return <li key={id} draggable onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', id); setDragged(id); }}
      onDragOver={event => { if (dragged) { event.preventDefault(); setOver(id); } }} onDragEnd={end}
      onDrop={event => { event.preventDefault(); if (dragged) move(chosen.indexOf(dragged), index); end(); }}
      className={cn('flex items-center gap-1.5 border-t py-0.5 pr-1 pl-2 first:border-t-0 hover:bg-muted/40', dragged === id && 'opacity-40', over === id && dragged !== id && 'bg-accent')}>
      <GripVertical className="size-3.5 shrink-0 cursor-grab text-muted-foreground" />
      <span className="w-5 shrink-0 text-right font-mono text-muted-foreground tabular-nums">{index + 1}</span>
      <span className="min-w-0 flex-1 truncate" title={id}>{name}<span className="ml-1.5 font-mono text-[11px] text-muted-foreground">{id}</span></span>
      <Button size="sm" variant="ghost" className="px-1" disabled={index === 0} onClick={() => move(index, index - 1)} aria-label={`上移 ${name}`}><ArrowUp /></Button>
      <Button size="sm" variant="ghost" className="px-1" disabled={index === chosen.length - 1} onClick={() => move(index, index + 1)} aria-label={`下移 ${name}`}><ArrowDown /></Button>
      <Button size="sm" variant="ghost" className="px-1" onClick={() => remove(id)} aria-label={`移除 ${name}`}><X /></Button>
    </li>;
  })}</ol>;
}

function Catalogue({ scripts, chosen, toggle }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [region, setRegion] = useState('');
  const needle = query.trim().toLowerCase();
  const matches = scripts.filter(item => (!category || item.category === category) && (!region || item.regions.includes(region))
    && (!needle || `${item.id} ${item.name} ${item.description} ${item.regions.join(' ')} ${regionText(item)}`.toLowerCase().includes(needle)));
  const picked = new Set(chosen);
  return <Panel title="全部脚本" meta={matches.length === scripts.length ? `${scripts.length}` : `${matches.length}/${scripts.length}`}>
    <div className="grid grid-cols-2 gap-2 border-b px-3 py-2 sm:grid-cols-[minmax(0,1fr)_9rem_9rem]">
      <Input className="col-span-2 sm:col-span-1" type="search" aria-label="搜索脚本" placeholder="名称 / ID / 地区 / 说明" value={query} onChange={event => setQuery(event.target.value)} />
      <Select aria-label="分类" value={category} onChange={setCategory}><option value="">全部分类</option>{[...new Set(scripts.map(item => item.category))].map(id => <option key={id} value={id}>{CATEGORIES[id] || id}</option>)}</Select>
      <Select aria-label="地区" value={region} onChange={setRegion}><option value="">全部地区</option>{[...new Set(scripts.flatMap(item => item.regions))].map(code => <option key={code} value={code}>{regionName(code)}</option>)}</Select>
    </div>
    {matches.length ? <DataTable minWidth={680} className="max-h-[70vh] overflow-y-auto [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-20 [&_thead]:bg-zinc-100" head={['名称', 'ID', '分类', '地区', '说明']}>
      {matches.map(item => <TR key={item.id}>
        <TD first className="whitespace-nowrap"><label className="flex cursor-pointer items-center gap-2 font-medium"><input type="checkbox" className="size-3.5 accent-zinc-900" checked={picked.has(item.id)} onChange={() => toggle(item.id)} />{item.name}</label></TD>
        <TD className="whitespace-nowrap font-mono">{item.id}</TD>
        <TD className="whitespace-nowrap">{CATEGORIES[item.category] || item.category}</TD>
        <TD className="max-w-40">{regionText(item)}</TD>
        <TD className="text-muted-foreground">{item.description}</TD>
      </TR>)}
    </DataTable> : <NoData>无匹配脚本</NoData>}
  </Panel>;
}

export function UnlockSettings() {
  const { notify } = useApp();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState('');
  const { local, save, status } = useAutoSave(patch => api('/api/unlock', { method: 'PUT', body: JSON.stringify(patch) }), { quiet: true });
  const load = () => { setFailed(''); api('/api/unlock').then(setData).catch(error => setFailed(error.message)); };
  useEffect(load, []);
  if (failed) return <Note tone="danger" action={<Button size="sm" variant="outline" onClick={load}>重试</Button>}>加载失败：{failed}</Note>;
  if (!data) return <NoData>加载中</NoData>;

  const { scripts: chosen, regional, scheduleHours, lastScheduledAt } = { ...data.settings, ...local };
  const byId = new Map(data.scripts.map(item => [item.id, item]));
  const setScripts = scripts => save({ scripts });
  const toggle = id => {
    if (!chosen.includes(id)) {
      if (chosen.length >= MAX_CHOSEN) notify(`最多选择 ${MAX_CHOSEN} 个脚本`, true);
      else setScripts([...chosen, id]);
    } else if (chosen.length === 1) notify('至少保留 1 个脚本', true);
    else setScripts(chosen.filter(item => item !== id));
  };
  const isDefault = chosen.join() === data.defaults.join();
  const reset = () => { if (confirm(`用默认的 ${data.defaults.length} 个脚本替换当前选择？`)) setScripts(data.defaults); };
  const saved = status.scripts;

  return <>
    <Panel><div className="grid grid-cols-2 gap-x-4 gap-y-3 p-3 sm:grid-cols-3">
      <NumberParam label="定时间隔" unit="小时" min={0} max={720} hint="0 = 关" value={scheduleHours} status={status.scheduleHours} onSave={value => save({ scheduleHours: value })} />
      <SwitchParam label="按节点地区追加脚本" hint="例：HK 节点追加 TVB、ViuTV" checked={regional} status={status.regional} onChange={value => save({ regional: value })} />
      <Param label="上次定时检测"><div className="flex h-8 items-center font-mono tabular-nums">{lastScheduledAt ? `${formatTime(lastScheduledAt)} (${ago(lastScheduledAt)})` : '-'}</div></Param>
    </div></Panel>
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 lg:grid-cols-[21rem_minmax(0,1fr)]">
      <Panel title="已选脚本" meta={`${chosen.length}/${MAX_CHOSEN}`} action={<>
        {saved && <span role={saved.state === 'error' ? 'alert' : 'status'} className={cn('text-[11px]', saved.state === 'error' ? 'text-red-700' : saved.state === 'saved' ? 'text-emerald-700' : 'text-muted-foreground')}>{{ saving: '保存中', saved: '已保存', error: `保存失败：${saved.text}` }[saved.state]}</span>}
        <Button size="sm" variant="ghost" onClick={reset} disabled={isDefault}><RotateCcw />恢复默认</Button>
      </>}><Chosen chosen={chosen} byId={byId} onChange={setScripts} remove={toggle} /></Panel>
      <Catalogue scripts={data.scripts} chosen={chosen} toggle={toggle} />
    </div>
  </>;
}
