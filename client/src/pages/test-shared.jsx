// Wording and small pieces shared by the two tabs of the test page.
import { Gauge, LockOpen, Route, Timer, Zap } from 'lucide-react';
import { REGION_NAMES } from '@/lib/explain';

export const TESTS = [
  { key: 'latency', label: '延迟', icon: Timer, hint: '连上要多久' },
  { key: 'speed', label: '测速', icon: Gauge, hint: '下载上传有多快，费流量' },
  { key: 'unlock', label: '解锁', icon: LockOpen, hint: 'Netflix、ChatGPT 等能不能用' },
  { key: 'topology', label: '线路', icon: Route, hint: '从哪里进、从哪里出' }
];
export const testOf = key => TESTS.find(item => item.key === key) || { key, label: '测试', icon: Zap };

export const placeName = place => `${place.name}${REGION_NAMES[place.region] ? `（${REGION_NAMES[place.region]}）` : ''}`;

export function took(ms) {
  const total = Math.max(0, Math.round((ms || 0) / 1000));
  return total >= 60 ? `${Math.floor(total / 60)} 分 ${total % 60} 秒` : `${total} 秒`;
}

export function traffic(bytes) {
  if (bytes < 1e9) return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
  return `${(bytes / 1e9).toFixed(bytes < 1e10 ? 1 : 0)} GB`;
}

// Backend messages name internal parts; say what happened and what to do instead.
const REASONS = [
  [/-upload/, '上传全是 0，这个检测点可能不支持测上传。到「设置 → 检测点」拿新的安装命令重装一次。'],
  [/已有深度测试正在运行/, '已经有一个测试在进行，等它结束再开始。'],
  [/忙，等待超时/, '检测点一直在忙，没排上。过几分钟再试。'],
  [/closed before the result|已断开/, '测到一半，检测点断开了。看看它是否还在运行，再试一次。'],
  [/未连接|不可用|不在线|没有可用的|cannot reach|connection error|could not send|未就绪/, '检测点连不上。看看它是否还在运行，或换一个检测点。'],
  [/已停用|Unknown (miaospeed backend|probe)/, '这个检测点已停用或删除，换一个再试。'],
  [/certificate/, '检测点的证书对不上。到「设置 → 检测点」检查。'],
  [/没有符合条件的节点/, '没有符合条件的节点。检查一下选择和筛选。'],
  [/timed? ?out|timeout|超时/i, '等太久没有结果。少选几个节点，或过一会儿再试。']
];
export function plainReason(text) {
  const raw = String(text || '');
  return REASONS.find(([pattern]) => pattern.test(raw))?.[1] || raw || '没有查到具体原因。';
}

// "单线程上传：<message>" keeps its first part, which says which round it was.
export function plainWarning(text) {
  const [, round, message] = String(text).match(/^([^：]*线程(?:下载|上传))：([\s\S]*)$/) || [null, '', text];
  return round ? `${round}：${plainReason(message)}` : plainReason(message);
}

export function ProgressBar({ done, total }) {
  const percent = total ? Math.min(100, Math.round(done / total * 100)) : 0;
  return <div className="flex items-center gap-3">
    <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-200" role="progressbar" aria-label="进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><div className="h-full rounded-full bg-zinc-900 transition-all" style={{ width: `${percent}%` }} /></div>
    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{done} / {total}</span>
  </div>;
}
