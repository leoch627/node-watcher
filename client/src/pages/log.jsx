import { useEffect, useState } from 'react';
import { ChevronRight, RefreshCw, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useApp } from '@/lib/app';
import { api, formatTime, PageHeader, readStored, Segmented, Select, writeStored } from '@/lib/shared';
import { DataTable, NoData, Note, Panel, TD, TR } from '@/lib/ui';
import { cn } from '@/lib/utils';

const CATEGORIES = { node: '节点', site: '网站', probe: '探针', subscription: '订阅', unlock: '解锁' };
const LEVELS = { error: ['错误', 'danger'], warning: ['警告', 'warning'], info: ['信息', 'outline'] };
const MAX_EVENTS = 2000; // the backend keeps no more
const SIZES = [100, 200, 500, 1000, MAX_EVENTS];

function Detail({ text }) {
  const [open, setOpen] = useState(false);
  if (!text) return '-';
  if (!text.includes('\n') && text.length <= 120) return <span className="break-words">{text}</span>;
  return <button type="button" aria-expanded={open} title={open ? '收起' : '展开'} onClick={() => setOpen(!open)} className="flex w-full items-start gap-1 text-left">
    <ChevronRight className={cn('mt-px size-3.5 shrink-0 transition-transform', open && 'rotate-90')} />
    <span className={cn('min-w-0 select-text', open ? 'whitespace-pre-wrap break-words' : 'line-clamp-1 break-all')}>{text}</span>
  </button>;
}

export function LogPage() {
  const { notify } = useApp();
  const [category, setCategory] = useState(() => {
    const stored = readStored('nw-log-category', '');
    return Object.hasOwn(CATEGORIES, stored) ? stored : '';
  });
  const [level, setLevel] = useState('');
  const [search, setSearch] = useState('');
  const [size, setSize] = useState(200);
  const [events, setEvents] = useState(null);
  const [failed, setFailed] = useState('');
  const [version, setVersion] = useState(0);

  // Level and text are matched here, so they need everything that is kept.
  const words = search.trim().toLowerCase();
  const limit = level || words ? MAX_EVENTS : size;
  useEffect(() => {
    let active = true;
    let timer;
    const load = async () => {
      try {
        const data = await api(`/api/events?limit=${limit}${category ? `&category=${category}` : ''}`);
        if (active) { setEvents(data.events); setFailed(''); }
      } catch (error) { if (active) setFailed(error.message); }
      if (active) timer = setTimeout(load, 15000);
    };
    load();
    return () => { active = false; clearTimeout(timer); };
  }, [category, limit, version]);

  const choose = value => { setCategory(value); setEvents(null); writeStored('nw-log-category', value); };
  const clear = async () => {
    if (!confirm('清空全部日志（所有类别）？')) return;
    try { await api('/api/events', { method: 'DELETE' }); setEvents([]); setVersion(value => value + 1); notify('日志已清空'); }
    catch (error) { notify(error.message, true); }
  };

  const matching = (events || []).filter(item => (!level || (item.level || 'info') === level)
    && (!words || [item.title, item.detail, item.probeName, item.nodeName].some(text => text?.toLowerCase().includes(words))));
  const rows = matching.slice(0, size);

  return <div>
    <PageHeader title="日志" description={`${events ? `显示 ${rows.length}${matching.length > rows.length ? ` / 匹配 ${matching.length}` : ''} 条 · ` : ''}保留最近 ${MAX_EVENTS} 条 · 每 15 s 刷新`} actions={<>
      <Button size="sm" variant="outline" onClick={() => setVersion(value => value + 1)}><RefreshCw />刷新</Button>
      <Button size="sm" variant="outline" className="text-red-700 hover:text-red-800" disabled={!events?.length && !category} onClick={clear}><Trash2 />清空</Button>
    </>} />
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <Segmented size="sm" value={category} onChange={choose} options={[['', '全部'], ...Object.entries(CATEGORIES)]} />
      <Select className="w-28" aria-label="级别" value={level} onChange={setLevel}><option value="">全部级别</option>{Object.entries(LEVELS).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}</Select>
      <Input type="search" className="w-full max-sm:text-base sm:w-64" aria-label="搜索" placeholder="搜索事件 / 详情 / 探针 / 节点" value={search} onChange={event => setSearch(event.target.value)} />
      <Select className="w-28" aria-label="显示条数" value={size} onChange={value => setSize(Number(value))}>{SIZES.map(value => <option key={value} value={value}>{value} 条</option>)}</Select>
    </div>
    {failed && <Note tone="danger" className="mb-2">{failed}</Note>}
    <Panel>{events === null ? <NoData>{failed ? '无数据' : '加载中'}</NoData> : rows.length === 0 ? <NoData>{events.length ? '无匹配日志' : '无日志'}</NoData>
      : <DataTable minWidth={960} head={['时间', '级别', '类别', '事件', { label: '详情', className: 'w-2/5' }, '探针', '节点']}>
        {rows.map(item => {
          const [label, tone] = LEVELS[item.level] || LEVELS.info;
          return <TR key={item.id}>
            <TD first className="whitespace-nowrap align-top font-mono tabular-nums" title={new Date(item.at).toLocaleString('zh-CN', { hour12: false })}>{formatTime(item.at)}</TD>
            <TD className="whitespace-nowrap align-top"><Badge variant={tone} className="h-5 px-1.5 text-[11px]">{label}</Badge></TD>
            <TD className="whitespace-nowrap align-top">{CATEGORIES[item.category] || item.category}</TD>
            <TD className="min-w-52 break-words align-top">{item.title}</TD>
            <TD className="align-top text-muted-foreground"><Detail text={item.detail} /></TD>
            <TD className="whitespace-nowrap align-top">{item.probeName || '-'}</TD>
            <TD className="min-w-28 break-words align-top">{item.nodeName || '-'}</TD>
          </TR>;
        })}
      </DataTable>}</Panel>
  </div>;
}
