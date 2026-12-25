// 总表图片: latency and unlock results of every node in one picture.
import { useState } from 'react';
import { Image, LoaderCircle, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useApp } from '@/lib/app';
import { ago } from '@/lib/explain';
import { api, Select } from '@/lib/shared';
import { Callout, Card, Empty } from '@/lib/ui';
import { ReportViewer } from '@/report-viewer';
import { placeName, plainReason, ProgressBar } from './test-shared';

export function SummaryPicture() {
  const { nodes, system, probes, activeProbe, chooseProbe, reload, notify, go } = useApp();
  const [starting, setStarting] = useState(false);
  const [redraw, setRedraw] = useState(0);
  const [openedAt] = useState(Date.now);
  const places = probes.filter(item => item.enabled);
  const place = places.find(item => item.id === activeProbe?.id);
  const job = system.jobs?.media;
  const running = job?.status === 'running';
  const count = nodes.filter(item => !item.node.retired).length;
  const hours = system.unlock?.scheduleHours;

  const start = async () => {
    setStarting(true);
    try {
      const result = await api('/api/nodes/media-check', { method: 'POST', body: JSON.stringify({ nodeIds: [], probeId: activeProbe?.id || null }) });
      // The request is accepted even when the job could not start.
      if (result.job?.status === 'failed') throw new Error(plainReason(result.job.error));
      notify('开始测了，测完图片会自动更新');
      await reload();
    } catch (error) { notify(plainReason(error.message), true); } finally { setStarting(false); }
  };

  if (!count) return <Card><Empty icon={Image} title="还没有节点" action={<Button onClick={() => go('subscriptions')}>去添加订阅</Button>}>添加订阅后，这里会有一张全部节点的总表。</Empty></Card>;

  const query = activeProbe ? `&probe=${encodeURIComponent(activeProbe.id)}` : '';
  const offline = place?.online === false;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{count} 个节点的延迟和解锁</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {job?.status === 'completed' && job.finishedAt ? `${ago(job.finishedAt)}测过解锁。` : ''}{hours ? `每 ${hours} 小时自动重测解锁。` : ''}
            <button type="button" className="underline underline-offset-4 hover:text-foreground" onClick={() => go('settings', 'unlock')}>改测哪些项目</button>
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {places.length > 1 && <Select aria-label="从哪里测" className="min-w-40 flex-1 sm:flex-none" value={activeProbe?.id || ''} onChange={chooseProbe}>
            {!place && <option value={activeProbe?.id || ''}>{activeProbe?.name || '自动选'}</option>}
            {places.map(item => <option key={item.id} value={item.id}>{placeName(item)}{item.online ? '' : ' · 连不上'}</option>)}
          </Select>}
          <Button className="flex-1 sm:flex-none" onClick={start} disabled={starting || running || offline}>{starting || running ? <LoaderCircle className="animate-spin" /> : <Play />}{running ? '正在测解锁' : '重新测解锁'}</Button>
        </div>
      </div>
      {running && <div className="grid gap-2 border-t px-5 py-4">
        <div className="truncate text-sm">{job.currentNode ? `刚测完：${job.currentNode}` : '正在等第一个结果…'}</div>
        <ProgressBar done={job.completed} total={job.total} />
      </div>}
    </Card>
    {offline && <Callout tone="warning" title={`检测点「${place.name}」连不上，暂时不能重测`} action={<Button size="sm" variant="outline" onClick={() => go('settings', 'places')}>去看看</Button>}>图片里是它之前的结果。</Callout>}
    {!running && job?.status === 'failed' && <Callout tone="danger" title="上次测解锁没有测成">{plainReason(job.error)}</Callout>}
    <ReportViewer src={`/api/reports/latest.png?t=${openedAt}-${redraw}-${job?.finishedAt || ''}${query}`} downloadHref={`/api/reports/latest.png?download=1${query}`}
      alt="全部节点总表" onReload={() => setRedraw(value => value + 1)} toolbar={<div className="text-sm font-semibold">总表</div>} />
  </div>;
}
