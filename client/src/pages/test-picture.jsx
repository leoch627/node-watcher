// 检测报告: latency and unlock results of every node as one PNG.
import { useState } from 'react';
import { LoaderCircle, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useApp } from '@/lib/app';
import { api, formatTime, Select } from '@/lib/shared';
import { NoData, Note, Panel } from '@/lib/ui';
import { ReportViewer } from '@/report-viewer';
import { probeLine, ProgressBar, took } from './test-shared';

export function SummaryPicture() {
  const { nodes, system, probes, activeProbe, chooseProbe, reload, notify, go } = useApp();
  const [starting, setStarting] = useState(false);
  const [redraw, setRedraw] = useState(0);
  const [openedAt] = useState(Date.now);
  const usable = probes.filter(item => item.enabled);
  const probe = usable.find(item => item.id === activeProbe?.id);
  const job = system.jobs?.media;
  const running = job?.status === 'running';
  const count = nodes.filter(item => !item.node.retired).length;
  const { scheduleHours, lastScheduledAt, scripts = [] } = system.unlock || {};

  const start = async () => {
    setStarting(true);
    try {
      const result = await api('/api/nodes/media-check', { method: 'POST', body: JSON.stringify({ nodeIds: [], probeId: activeProbe?.id || null }) });
      // 202 only means the request was accepted; the job itself may have failed to start.
      if (result.job?.status === 'failed') throw new Error(result.job.error || '解锁检测未启动');
      notify('解锁检测已启动');
      await reload();
    } catch (error) { notify(error.message, true); } finally { setStarting(false); }
  };

  if (!count) return <Panel title="检测报告"><NoData>无节点。<button type="button" className="underline underline-offset-2" onClick={() => go('subscriptions')}>添加订阅</button></NoData></Panel>;

  const jobProbe = id => probes.find(item => item.id === id)?.name || id;
  const query = activeProbe ? `&probe=${encodeURIComponent(activeProbe.id)}` : '';
  const offline = probe?.online === false;
  const schedule = scheduleHours ? `定时：每 ${scheduleHours} h${lastScheduledAt ? `，上次 ${formatTime(lastScheduledAt)}` : ''}` : '定时：关闭';
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
    {offline && <Note tone="warning" action={<Button size="sm" variant="outline" onClick={() => go('settings', 'probes')}>探针设置</Button>}>探针 {probe.name} 离线{probe.error ? `：${probe.error}` : ''}，报告为离线前的数据{probe.lastSeen ? `（最后在线 ${formatTime(probe.lastSeen)}）` : ''}</Note>}
    {!running && job?.status === 'failed' && <Note tone="danger">解锁检测失败{job.finishedAt ? `（${formatTime(job.finishedAt)}${job.probeId ? ` · ${jobProbe(job.probeId)}` : ''}）` : ''}：{job.error || '无错误信息'}</Note>}
    <ReportViewer src={`/api/reports/latest.png?t=${openedAt}-${redraw}-${job?.finishedAt || ''}${query}`} downloadHref={`/api/reports/latest.png?download=1${query}`}
      alt="检测报告" onReload={() => setRedraw(value => value + 1)}
      toolbar={<>
        <Select aria-label="探针" className="w-full sm:w-72" value={activeProbe?.id || ''} onChange={chooseProbe}>
          {!probe && <option value={activeProbe?.id || ''}>{activeProbe?.name || '-'}</option>}
          {usable.map(item => <option key={item.id} value={item.id}>{probeLine(item)}</option>)}
        </Select>
        <Button size="sm" onClick={start} disabled={starting || running || offline}>{starting || running ? <LoaderCircle className="animate-spin" /> : <Play />}{running ? '检测中' : '检测解锁'}</Button>
        <span className="text-[11px] text-muted-foreground">{count} 节点 · {scripts.length} 脚本 · {schedule} <button type="button" className="underline underline-offset-2 hover:text-foreground" onClick={() => go('settings', 'unlock')}>设置</button></span>
        {job?.status === 'completed' && job.finishedAt && <span className="text-[11px] text-muted-foreground">上次检测 {formatTime(job.finishedAt)}{job.probeId ? ` · ${jobProbe(job.probeId)}` : ''} · {job.completed}/{job.total}{job.skipped ? `（跳过离线 ${job.skipped}）` : ''}</span>}
      </>}>
      {running && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-3 py-1.5 text-xs">
        <span className="font-mono tabular-nums">{job.completed} / {job.total}</span>
        <ProgressBar done={job.completed} total={job.total} className="min-w-24 flex-1" />
        <span className="max-w-full truncate text-muted-foreground">{job.probeId ? `${jobProbe(job.probeId)} · ` : ''}当前节点 {job.currentNode || '-'}{job.skipped ? ` · 跳过离线 ${job.skipped}` : ''}{job.startedAt ? ` · 用时 ${took(Date.now() - Date.parse(job.startedAt))}` : ''}</span>
      </div>}
    </ReportViewer>
  </div>;
}
