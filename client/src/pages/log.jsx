import { useEffect, useState } from 'react';
import { LoaderCircle, ScrollText, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useApp } from '@/lib/app';
import { api, PageHeader, readStored, writeStored } from '@/lib/shared';
import { Card, Dot, Empty } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { humanError } from '@/pages/subscriptions';

const CATEGORIES = [['', '全部'], ['node', '节点'], ['site', '网站'], ['probe', '检测点'], ['subscription', '订阅'], ['unlock', '解锁']];
const PAGE_SIZE = 100;

const NODE_WORDS = { 离线: '连不上', 恢复在线: '恢复正常', 频繁掉线: '时好时坏' };
const UNLOCK_WORDS = { 解锁失效: '不能解锁了', 恢复解锁: '又能解锁了', 解锁地区变化: '解锁地区变了' };
const RESULT_WORDS = { 解锁: '能解锁', 失败: '不能解锁', 受限: '部分能用', 'N/A': '不适用' };

// Titles were worded by whichever version logged them. Only the fixed part around a name is reworded,
// matched from the ends of the title, so a node called「离线 1」keeps its name. No match: shown as is.
export function eventTitle({ category, title = '', nodeName }) {
  let match;
  if (category === 'node') {
    if (nodeName && title.startsWith(`${nodeName} `)) {
      match = /^ (离线|恢复在线|频繁掉线)(（.*）)?$/s.exec(title.slice(nodeName.length));
      return match ? `${nodeName} ${NODE_WORDS[match[1]]}${match[2] || ''}` : title;
    }
    match = /^(.*) (离线|恢复在线|频繁掉线)(（[^（）]*）)?$/s.exec(title);
    return match ? `${match[1]} ${NODE_WORDS[match[2]]}${match[3] || ''}` : title;
  }
  if (category === 'probe') {
    match = /^(?:后端|探针) (.*) (已连接|断开连接|已断开)$/s.exec(title);
    return match ? `检测点 ${match[1]} ${match[2] === '已连接' ? '已连上' : '断开了'}` : title;
  }
  if (category === 'subscription') {
    match = /^订阅(「.*」| .* )拉取(失败|恢复正常)$/s.exec(title);
    if (match) return `订阅${match[1]}更新${match[2]}`;
    match = /^订阅(「.*」)节点变化：新增 (\d+)，移除 (\d+)$/s.exec(title);
    return match ? `订阅${match[1]}${[+match[2] && `多了 ${match[2]} 个节点`, +match[3] && `少了 ${match[3]} 个节点`].filter(Boolean).join('，')}` : title;
  }
  if (category === 'site') return title.replace(/ 已恢复$/, ' 恢复正常');
  if (category === 'unlock') {
    if (title === '定时解锁检测未能开始') return '自动解锁测试没能开始';
    match = /^(定时|手动)解锁检测(完成|失败)：(\d+)\/(\d+) 个节点$/.exec(title);
    if (match) return `${match[1] === '定时' ? '自动' : ''}解锁测试${match[2]}，测了 ${match[3]} 个节点${match[3] === match[4] ? '' : `（共 ${match[4]} 个）`}`;
    const start = nodeName && title.startsWith(`${nodeName}：`) ? nodeName.length : 0;
    match = /^(.*) (解锁失效|恢复解锁|解锁地区变化)(（.*）)?$/s.exec(title.slice(start));
    return match ? `${title.slice(0, start)}${match[1]} ${UNLOCK_WORDS[match[2]]}${match[3] || ''}` : title;
  }
  return title;
}

const plainReason = text => {
  const match = /^(?:后端|探针) (.*) 不在线$/s.exec(text);
  return match ? `检测点 ${match[1]} 没连上` : humanError(text);
};

export function eventDetail({ category, detail }) {
  if (!detail) return '';
  let match;
  if (category === 'node') {
    match = /^连续 (\d+) 次检测失败(?:：(.*))?$/s.exec(detail);
    if (match) return `连续 ${match[1]} 次没连上${match[2] && !/^(连接超时或失败|连接失败|no response)$/i.test(match[2]) ? `：${plainReason(match[2])}` : ''}`;
    match = /^(?:1-RTT|HTTP) 延迟 (\d+) ms$/.exec(detail);
    if (match) return `延迟 ${match[1]} ms`;
    match = /^(\d+) 分钟内掉线 (\d+) 次，暂停该节点的提醒，直到 \d+ 分钟内不再变化$/.exec(detail);
    if (match) return `${match[1]} 分钟内断开 ${match[2]} 次。先不发它的提醒，稳定 ${match[1]} 分钟后恢复`;
    return detail.replace(/^离线 (?=\d)/, '断了 ').replace('疑似被墙：国内探针都连不上，海外探针正常', '可能被墙：国内连不上，海外正常');
  }
  if (category === 'subscription') {
    if (/^(新增|移除)：/.test(detail) || /^\d+ 个节点$/.test(detail)) return detail;
    const kept = detail.endsWith('；沿用上次成功拉取的节点');
    return plainReason(kept ? detail.slice(0, detail.lastIndexOf('；')) : detail) + (kept ? '。先用上次的节点' : '');
  }
  if (category === 'site') {
    const [url, ...rest] = detail.split('\n');
    return [url, rest.length && humanError(rest.join('\n'))].filter(Boolean).join('\n');
  }
  if (category === 'unlock') {
    const side = '(解锁|失败|受限|N/A)( [^→]*)?';
    match = new RegExp(`^${side} → ${side}$`).exec(detail);
    if (match) return `从${RESULT_WORDS[match[1]]}${match[2]?.trimEnd() || ''}，变成${RESULT_WORDS[match[3]]}${match[4] || ''}`;
    return detail.split('；').map(part => {
      if (part === '0 项解锁状态变化') return '和上次一样';
      return plainReason(part.replace(/^(\d+) 个离线节点跳过$/, '跳过 $1 个连不上的节点').replace(/^(\d+) 项解锁状态变化$/, '$1 项和上次不一样'));
    }).join('；');
  }
  return plainReason(detail);
}

function dayLabel(at, now = new Date()) {
  const date = new Date(at);
  const midnight = value => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(date)) / 86400000);
  if (days === 0) return '今天';
  if (days === 1) return '昨天';
  const day = `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
  return date.getFullYear() === now.getFullYear() ? day : `${date.getFullYear()} 年 ${day}`;
}

const clock = at => new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at));

function toneOf(item) {
  if (item.level === 'error') return 'bad';
  if (item.level === 'warning') return 'warn';
  return item.category !== 'unlock' && /(恢复正常|已连上)(（.*）)?$/s.test(eventTitle(item)) ? 'ok' : 'idle';
}

function EventRow({ item }) {
  const [open, setOpen] = useState(false);
  const detail = eventDetail(item);
  const long = detail.length > 90 || detail.split('\n').length > 2;
  return <li className="flex gap-3 px-4 py-3 sm:px-5">
    <time dateTime={item.at} title={new Date(item.at).toLocaleString('zh-CN')} className="w-10 shrink-0 text-sm leading-6 tabular-nums text-muted-foreground">{clock(item.at)}</time>
    <Dot tone={toneOf(item)} className="mt-[7px]" />
    <div className="min-w-0 flex-1">
      <div className="break-words text-sm leading-6">{eventTitle(item)}</div>
      {detail && <div title={detail === item.detail ? undefined : item.detail} className={cn('whitespace-pre-line break-words text-xs leading-5 text-muted-foreground', long && !open && 'line-clamp-2')}>{detail}</div>}
      {long && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-0.5 text-xs font-medium hover:underline">{open ? '收起' : '展开'}</button>}
    </div>
  </li>;
}

export function LogPage() {
  const { notify } = useApp();
  const [category, setCategory] = useState(() => {
    const stored = readStored('nw-log-category', '');
    return CATEGORIES.some(([key]) => key === stored) ? stored : '';
  });
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [events, setEvents] = useState(null);
  const [failed, setFailed] = useState('');
  const [shown, setShown] = useState(PAGE_SIZE);
  const [version, setVersion] = useState(0);

  // Problems are picked out here, so ask for everything that is kept: old ones must not be missed.
  const limit = problemsOnly ? 2000 : 500;
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const data = await api(`/api/events?limit=${limit}${category ? `&category=${category}` : ''}`);
        if (active) { setEvents(data.events); setFailed(''); }
      } catch (error) { if (active) setFailed(humanError(error.message)); }
    };
    load();
    const timer = setInterval(load, 15000);
    return () => { active = false; clearInterval(timer); };
  }, [category, limit, version]);

  const choose = value => { setCategory(value); setEvents(null); setShown(PAGE_SIZE); writeStored('nw-log-category', value); };
  const clear = async () => {
    if (!confirm('清空全部记录？所有分类的记录都会删除，找不回来。')) return;
    try { await api('/api/events', { method: 'DELETE' }); setEvents([]); setVersion(value => value + 1); notify('记录已清空'); }
    catch (error) { notify(humanError(error.message), true); }
  };

  const list = (events || []).filter(item => !problemsOnly || item.level === 'error' || item.level === 'warning');
  const days = [];
  for (const item of list.slice(0, shown)) {
    const label = dayLabel(item.at);
    if (days.at(-1)?.label !== label) days.push({ label, items: [] });
    days.at(-1).items.push(item);
  }
  const what = category ? CATEGORIES.find(([key]) => key === category)[1] : '';

  return <div className="mx-auto max-w-3xl">
    <PageHeader title="记录" />
    <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div role="radiogroup" aria-label="看哪一类" className="flex flex-wrap gap-1.5">{CATEGORIES.map(([value, label]) => <button key={value} type="button" role="radio" aria-checked={category === value} onClick={() => choose(value)}
        className={cn('h-8 rounded-full border px-3 text-sm transition-colors', category === value ? 'border-foreground bg-foreground text-background' : 'bg-card hover:bg-accent')}>{label}</button>)}</div>
      <label className="flex cursor-pointer items-center gap-2 text-sm">只看出问题的<Switch checked={problemsOnly} onCheckedChange={value => { setProblemsOnly(value); setShown(PAGE_SIZE); }} aria-label="只看出问题的" /></label>
    </div>
    {failed && <p role="alert" className="mb-3 text-sm text-red-700">没有读到最新的记录：{failed}</p>}
    {events === null && !failed && <div className="flex justify-center py-16"><LoaderCircle className="size-5 animate-spin text-muted-foreground" aria-label="加载中" /></div>}
    {events !== null && list.length === 0 && <Card>{problemsOnly
      ? <Empty icon={ScrollText} title={`${what}没有出问题的记录`} action={<Button variant="outline" onClick={() => setProblemsOnly(false)}>看全部记录</Button>} />
      : <Empty icon={ScrollText} title={`${what}还没有记录`} action={category ? <Button variant="outline" onClick={() => choose('')}>看全部记录</Button> : undefined}>有变化时会自动记在这里。</Empty>}</Card>}
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">{days.map(day => <section key={day.label}>
      <h2 className="mb-2 px-1 text-sm font-medium text-muted-foreground">{day.label}</h2>
      <Card><ol className="divide-y">{day.items.map(item => <EventRow key={item.id} item={item} />)}</ol></Card>
    </section>)}</div>
    {list.length > shown && <div className="mt-4 text-center"><Button variant="outline" onClick={() => setShown(shown + PAGE_SIZE)}>再看一些</Button></div>}
    {events !== null && (events.length > 0 || category) && <div className="mt-6 flex flex-wrap items-center justify-center gap-x-3 text-xs text-muted-foreground">只保留最近 2000 条<Button size="sm" variant="ghost" className="text-muted-foreground" onClick={clear}><Trash2 />清空记录</Button></div>}
  </div>;
}
