// The first page: is everything working, what is not, and what is left to set up.
import { useEffect, useState } from 'react';
import { BellOff, CalendarClock, Check, ChevronRight, CircleAlert, CircleCheck, CircleHelp, Gauge, LoaderCircle, MapPin, Rss } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useApp } from '@/lib/app';
import { ago, blockedCheckState, lasting, REGION_NAMES } from '@/lib/explain';
import { api, PageHeader } from '@/lib/shared';
import { Callout, Card, Dot, Rows } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { CheckProgress, dotTone, lastCheckOf, lastedText, useExplainedNodes, useNodeCheck } from './node-common';

const FIRST_SHOWN = 8;
const EXPIRES_SOON_DAYS = 7;
const TRAFFIC_LOW = 0.1;

function useSites() {
  const [sites, setSites] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = () => api('/api/site-checks').then(data => { if (active) { setSites(data.sites); setError(''); } }).catch(err => { if (active) setError(err.message); });
    load();
    const timer = setInterval(load, 15000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  return { sites: (sites || []).filter(site => site.enabled !== false), error };
}

const hasNotification = notifications => ['telegram', 'bark', 'email'].some(type => notifications?.[type]?.enabled);

function headline({ explained, probes, sites }) {
  const active = explained.filter(item => item.info.state !== 'removed');
  const broken = active.filter(item => item.problem).length;
  const pending = active.filter(item => item.info.state === 'pending').length;
  const sitesDown = sites.filter(site => site.online === false).length;
  const places = probes.filter(probe => probe.enabled);
  const placesDown = places.filter(probe => !probe.online).length;
  if (!active.length) return { tone: 'idle', title: '还没有可以检测的节点' };
  if (placesDown === places.length) return { tone: 'bad', title: '现在测不了节点', detail: places.length ? '检测点都断开了，下面是断开前的结果。' : '没有打开任何检测点。' };
  if (broken) return { tone: 'bad', title: `${broken} 个节点有问题`, detail: `另外 ${active.length - broken - pending} 个正常${pending ? `，${pending} 个还没测` : ''}` };
  const others = [sitesDown && `${sitesDown} 个网站打不开`, placesDown && `${placesDown} 个检测点断开了`].filter(Boolean).join('，');
  if (pending === active.length) return { tone: 'idle', title: '节点还没测过', detail: others };
  if (pending) return { tone: others ? 'warn' : 'ok', title: `测过的 ${active.length - pending} 个节点都能用`, detail: [`还有 ${pending} 个没测`, others].filter(Boolean).join('，') };
  if (others) return { tone: 'warn', title: `节点都能用，但${others}` };
  return { tone: 'ok', title: `一切正常，${active.length} 个节点都能用` };
}

const HEAD = { ok: [CircleCheck, 'text-emerald-600'], bad: [CircleAlert, 'text-red-600'], warn: [CircleAlert, 'text-amber-600'], idle: [CircleHelp, 'text-muted-foreground'] };

export function OverviewPage() {
  const { nodes, probes, subscriptions, imports, go } = useApp();
  const explained = useExplainedNodes();
  const { sites, error: sitesError } = useSites();
  const { check, job, running } = useNodeCheck();
  if (!subscriptions.length && !imports.length) return <Guide />;

  const head = headline({ explained, probes, sites });
  const [Icon, color] = HEAD[head.tone];
  const lastCheck = lastCheckOf(nodes);
  const places = probes.filter(probe => probe.enabled);
  const badFirst = (list, bad) => [...list].sort((a, b) => bad(b) - bad(a));
  return <div className="mx-auto grid max-w-4xl grid-cols-[minmax(0,1fr)] gap-5">
    <h1 className="sr-only">总览</h1>
    <Card>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4 p-5 sm:p-6">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-4">
          <Icon className={cn('size-10 shrink-0', color)} />
          <div className="min-w-0"><div className="text-xl font-semibold sm:text-2xl">{head.title}</div>
            <div className="mt-1 text-sm text-muted-foreground">{[head.detail?.replace(/。$/, ''), lastCheck ? `最近检测：${ago(lastCheck)}` : ''].filter(Boolean).join(' · ')}</div></div>
        </div>
        {nodes.length ? <Button className="max-sm:w-full" onClick={() => check()} disabled={running}>{running ? <LoaderCircle className="animate-spin" /> : <Gauge />}{running ? '检测中' : '立即检测'}</Button>
          : <Button className="max-sm:w-full" onClick={() => go('subscriptions')}>去看订阅</Button>}
      </div>
      {job && <div className="border-t px-5 py-3 sm:px-6"><CheckProgress job={job} /></div>}
    </Card>
    <Reminders />
    <Problems items={explained.filter(item => item.problem)} />
    <div className={cn('grid grid-cols-[minmax(0,1fr)] items-start gap-5', (sites.length > 0 || sitesError) && 'md:grid-cols-2')}>
      {(sites.length > 0 || sitesError) && <Card title="网站">
        {sitesError && <div className="px-5 py-3 text-sm text-red-700">网站状态没取到：{sitesError}</div>}
        <Rows className="mt-2">{badFirst(sites, site => site.online === false).map(site => <StateRow key={site.id} name={site.name || site.url} onClick={() => go('settings', 'sites')}
          tone={site.online == null ? 'idle' : site.online ? 'ok' : 'bad'}
          text={site.online == null ? '还没测' : site.online ? `正常${site.ms != null ? ` · ${site.ms} ms` : ''}` : `打不开${site.since ? ` · 已经 ${lasting(site.since)}` : ''}`} />)}</Rows>
      </Card>}
      <Card title="检测点">
        <Rows className="mt-2">{badFirst(places, probe => !probe.online).map(probe => <StateRow key={probe.id} name={probe.name} aside={REGION_NAMES[probe.region]} onClick={() => go('settings', 'places')}
          tone={probe.online ? 'ok' : 'bad'} text={probe.online ? '正常' : `断开了${probe.lastSeen ? ` · 已经 ${lasting(probe.lastSeen)}` : ''}`} />)}
          {!places.length && <StateRow name="没有打开的检测点" tone="bad" text="去打开" onClick={() => go('settings', 'places')} />}</Rows>
      </Card>
    </div>
  </div>;
}

function StateRow({ name, aside, tone, text, onClick }) {
  return <button type="button" onClick={onClick} className="flex min-h-12 w-full items-center gap-3 px-5 py-2.5 text-left text-sm hover:bg-muted/40">
    <Dot tone={tone} /><span className="min-w-0 flex-1 truncate font-medium">{name}{aside && <span className="ml-2 text-xs font-normal text-muted-foreground">{aside}</span>}</span>
    <span className={cn('shrink-0', tone === 'bad' ? 'text-red-700' : 'text-muted-foreground')}>{text}</span><ChevronRight className="size-4 shrink-0 text-muted-foreground" />
  </button>;
}

function Problems({ items }) {
  const { go } = useApp();
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  // One more line is no reason to hide it behind a button.
  const shown = all || items.length <= FIRST_SHOWN + 1 ? items : items.slice(0, FIRST_SHOWN);
  return <Card title="有问题的节点">
    <Rows className="mt-2">{shown.map(({ status, info }) => <button key={status.node.id} type="button" onClick={() => go('nodes', encodeURIComponent(status.node.id))} className="flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-muted/40">
      <Dot tone={dotTone(info.state)} className="mt-1.5 self-start" />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="min-w-0 truncate text-sm font-medium">{status.node.name}</span><Badge variant={info.tone} className="h-5 px-1.5">{info.label}</Badge>
          {info.since && <span className="text-xs text-muted-foreground">{lastedText(info)}</span>}</span>
        {info.reason && info.reason !== info.label && <span className="mt-1 block text-sm">{info.reason}</span>}
        {info.advice && <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{info.advice}</span>}
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </button>)}</Rows>
    {shown.length < items.length && <button type="button" onClick={() => setAll(true)} className="w-full border-t px-5 py-3 text-sm text-muted-foreground hover:text-foreground">显示全部 {items.length} 个</button>}
  </Card>;
}

// "快到期" and "流量快用完" of one subscription, from what the provider reports.
function quotaText({ total, upload = 0, download = 0, expire } = {}) {
  const notes = [];
  const days = expire ? (expire * 1000 - Date.now()) / 86400000 : Infinity;
  if (days <= 0) notes.push('已经到期');
  else if (days <= EXPIRES_SOON_DAYS) notes.push(days < 1 ? '不到 1 天就到期' : `还有 ${Math.floor(days)} 天到期`);
  const left = total > 0 ? total - upload - download : Infinity;
  if (left <= 0) notes.push('流量用完了');
  else if (left <= total * TRAFFIC_LOW) notes.push(`流量只剩 ${left >= 1024 ** 3 ? `${Math.round(left / 1024 ** 3)} GB` : `${Math.max(1, Math.round(left / 1024 ** 2))} MB`}`);
  return notes.join('，');
}

// Shown only while there is something to do.
function Reminders() {
  const { notifications, probes, subscriptions, system, go } = useApp();
  const list = [];
  const add = (key, icon, title, text, label, target, tone = 'warning') => list.push({ key, icon, title, text, label, target, tone });
  for (const subscription of subscriptions.filter(item => item.enabled !== false)) {
    const status = system.sourceStatus?.find(item => item.id === subscription.id);
    if (!status) continue;
    if (status.ok === false) add(`fail-${subscription.id}`, Rss, `订阅「${subscription.name}」更新失败`, status.nodeCount ? '先用着上次的节点。检查订阅链接还能不能打开。' : '检查订阅链接还能不能打开。', '去看看', ['subscriptions']);
    const quota = quotaText(status.userinfo || {});
    if (quota) add(`quota-${subscription.id}`, CalendarClock, `订阅「${subscription.name}」${quota}`, '', '去看看', ['subscriptions']);
  }
  if (!hasNotification(notifications)) add('notify', BellOff, '出问题没人通知你', '', '去设置通知', ['settings', 'notify']);
  const { ready, missing } = blockedCheckState(probes);
  if (!ready) add('places', MapPin, `缺一个${REGION_NAMES[missing]}检测点，分不清节点是坏了还是被墙`, '', '去添加', ['settings', 'places'], 'info');
  return list.length > 0 && <div className="grid gap-2">{list.map(({ key, icon, title, text, label, target, tone }) => <Callout key={key} tone={tone} icon={icon} title={title}
    action={<Button size="sm" variant="outline" onClick={() => go(...target)}>{label}</Button>}>{text}</Callout>)}</div>;
}

function Guide() {
  const { notifications, go } = useApp();
  const notified = hasNotification(notifications);
  const steps = [
    { title: '加订阅', text: '把机场给你的订阅链接贴进来。', action: <Button onClick={() => go('subscriptions')}>去加订阅</Button> },
    { title: '开通知', text: '节点坏了，手机上能收到消息。', done: notified, action: !notified && <Button variant="outline" onClick={() => go('settings', 'notify')}>去开通知</Button> },
    { title: '看结果', text: '加好订阅后自动开始测，结果就在这一页。' }
  ];
  return <div className="mx-auto max-w-2xl">
    <PageHeader title="三步就能用" description="之后它会一直盯着你的节点，坏了告诉你。" />
    <Card><ol className="divide-y">{steps.map((step, index) => <li key={step.title} className="flex flex-wrap items-center gap-4 px-5 py-5">
      <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold', step.done ? 'bg-emerald-600 text-white' : index === 0 ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground')}>{step.done ? <Check className="size-4" aria-label="已完成" /> : index + 1}</span>
      <div className="min-w-0 flex-1"><div className="font-medium">{step.title}</div><div className="mt-0.5 text-sm text-muted-foreground">{step.text}</div></div>
      {step.action}
    </li>)}</ol></Card>
  </div>;
}
