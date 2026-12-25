import { useEffect, useState } from 'react';
import { LoaderCircle, Plus, RotateCcw, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useApp } from '@/lib/app';
import { ago } from '@/lib/explain';
import { api } from '@/lib/shared';
import { Callout, Card, ChoiceRow, Rows, SwitchRow } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { useAutoSave } from './advanced';

const MAX_CHOSEN = 30;
const CATEGORIES = { media: '影视音乐', ai: 'AI', social: '社交', games: '游戏', search: '搜索', network: 'IP 检查' };
const COMMON = ['netflix', 'disneyplus', 'youtube', 'primevideo', 'hbomax', 'spotify', 'chatgpt', 'claude', 'gemini', 'grok', 'copilot', 'tiktok', 'steam'];
const REGIONS = {
  global: '全球', cn: '大陆', hk: '香港', tw: '台湾', jp: '日本', kr: '韩国', sg: '新加坡', us: '美国', ca: '加拿大', uk: '英国', de: '德国', fr: '法国',
  es: '西班牙', it: '意大利', nl: '荷兰', ch: '瑞士', eu: '欧洲', ru: '俄罗斯', au: '澳大利亚', nz: '新西兰', in: '印度', th: '泰国', vn: '越南',
  africa: '非洲', latam: '拉丁美洲'
};
const regionText = item => item.regions.map(code => REGIONS[code] || code.toUpperCase()).join('、');
const everyText = hours => (hours % 24 ? `每 ${hours} 小时` : hours === 24 ? '每天' : hours === 168 ? '每周' : `每 ${hours / 24} 天`);

function Pill({ on = false, onClick, children }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={cn('inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors', on ? 'border-foreground bg-foreground text-background' : 'bg-background hover:bg-accent')}>{children}</button>;
}

function AllItems({ scripts, chosen, toggle, onClose }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const needle = query.trim().toLowerCase();
  const matches = scripts.filter(item => (!category || item.category === category)
    && (!needle || `${item.id} ${item.name} ${item.description} ${item.regions.join(' ')} ${regionText(item)} ${CATEGORIES[item.category] || ''}`.toLowerCase().includes(needle)));
  const categories = [...new Set(scripts.map(item => item.category))];
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}><DialogContent className="max-h-[90dvh] grid-rows-[auto_auto_auto_minmax(0,1fr)_auto] gap-4 overflow-hidden">
    <DialogHeader><DialogTitle>选择要测的项目</DialogTitle><DialogDescription>已选 {chosen.length} 个，最多 {MAX_CHOSEN} 个</DialogDescription></DialogHeader>
    <div className="relative"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" aria-label="搜索" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜名字或地区，比如 日本" /></div>
    <div className="flex flex-wrap gap-1.5">{[['', '全部'], ...categories.map(id => [id, CATEGORIES[id] || id])].map(([id, label]) => <Pill key={id} on={category === id} onClick={() => setCategory(id)}>{label}</Pill>)}</div>
    <div className="h-96 max-h-full min-h-0 overflow-y-auto rounded-md border">
      {matches.map(item => <label key={item.id} className="flex min-h-11 cursor-pointer items-center gap-3 border-b px-3 py-2 text-sm last:border-b-0 hover:bg-muted/50">
        <input type="checkbox" className="size-4 shrink-0 accent-zinc-900" checked={chosen.includes(item.id)} onChange={() => toggle(item.id)} />
        <span className="min-w-0 flex-1 font-medium">{item.name}</span><span className="shrink-0 text-xs text-muted-foreground">{regionText(item)}</span></label>)}
      {!matches.length && <p className="px-4 py-12 text-center text-sm text-muted-foreground">没找到，换个词试试</p>}
    </div>
    <div className="flex justify-end"><Button onClick={onClose}>完成</Button></div>
  </DialogContent></Dialog>;
}

export function UnlockSettings() {
  const { notify } = useApp();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState('');
  const [browsing, setBrowsing] = useState(false);
  const { local, save } = useAutoSave(patch => api('/api/unlock', { method: 'PUT', body: JSON.stringify(patch) }));
  const load = () => { setFailed(''); api('/api/unlock').then(setData).catch(error => setFailed(error.message)); };
  useEffect(load, []);
  if (failed) return <Callout tone="danger" title="项目列表没取到" action={<Button size="sm" variant="outline" onClick={load}>重试</Button>}>{failed}</Callout>;
  if (!data) return <LoaderCircle className="mx-auto my-12 size-5 animate-spin text-muted-foreground" aria-label="加载中" />;

  const { scripts: chosen, regional, scheduleHours, lastScheduledAt } = { ...data.settings, ...local };
  const byId = new Map(data.scripts.map(item => [item.id, item]));
  // The order of the list is the order of the columns, so new ones go to the end.
  const toggle = id => {
    if (!chosen.includes(id)) {
      if (chosen.length >= MAX_CHOSEN) notify(`最多选 ${MAX_CHOSEN} 个，先去掉几个`, true);
      else save({ scripts: [...chosen, id] });
    } else if (chosen.length === 1) notify('至少留一个', true);
    else save({ scripts: chosen.filter(item => item !== id) });
  };
  const suggested = COMMON.filter(id => byId.has(id) && !chosen.includes(id));
  const isDefault = chosen.join() === data.defaults.join();
  const reset = () => { if (confirm('把要测的项目恢复成默认的？现在选的会被替换。')) save({ scripts: data.defaults }); };

  return <>
    <Card title={`要测的项目（${chosen.length} 个）`} description="图片里从左到右就是这个顺序" action={!isDefault && <Button size="sm" variant="ghost" onClick={reset}><RotateCcw />恢复默认</Button>}>
      <div className="flex flex-wrap gap-2 px-5 pt-3 pb-5">
        {chosen.map(id => <span key={id} className="inline-flex h-8 items-center rounded-full bg-muted pl-3 text-sm">{byId.get(id)?.name || id}
          <button type="button" onClick={() => toggle(id)} aria-label={`去掉 ${byId.get(id)?.name || id}`} className="flex size-8 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button></span>)}
      </div>
      <div className="grid gap-2.5 border-t px-5 py-4">
        {suggested.length > 0 && <><div className="text-sm font-medium">常用的，点一下加上</div>
          <div className="flex flex-wrap gap-2">{suggested.map(id => <Pill key={id} onClick={() => toggle(id)}><Plus className="size-3.5" />{byId.get(id).name}</Pill>)}</div></>}
        <div className={suggested.length ? 'mt-1.5' : ''}><Button variant="outline" onClick={() => setBrowsing(true)}><Search />从全部 {data.scripts.length} 个里选</Button></div>
      </div>
    </Card>
    <Card><Rows>
      <SwitchRow title="自动加上当地的服务" hint="比如香港节点会多测 TVB、ViuTV" checked={regional} onChange={value => save({ regional: value })} />
      <ChoiceRow title="自动测" hint={`结果变差会写进「记录」${lastScheduledAt ? `，上次是${ago(lastScheduledAt)}` : ''}`} value={scheduleHours}
        options={[[0, '不自动'], ...[6, 12, 24, 168].map(hours => [hours, everyText(hours)])]} format={everyText} onChange={value => save({ scheduleHours: value })} />
    </Rows></Card>
    {browsing && <AllItems scripts={data.scripts} chosen={chosen} toggle={toggle} onClose={() => setBrowsing(false)} />}
  </>;
}
