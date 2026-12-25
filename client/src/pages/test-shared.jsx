// Labels and small pieces shared by the two tabs of the test page.
import { backendTypeLabels, formatTime } from '@/lib/shared';
import { duration, REGION_NAMES } from '@/lib/explain';
import { cn } from '@/lib/utils';

// measures: what the backend requests for this test (PRESETS in services/deepTest.js).
export const TESTS = [
  { key: 'latency', label: '延迟', measures: 'RTT / HTTP / UDP NAT' },
  { key: 'speed', label: '测速', measures: '下载 / 上传 avg、max、逐秒 + RTT / HTTP / UDP NAT' },
  { key: 'topology', label: '拓扑', measures: '入口 / 落地 GeoIP、ASN' },
  { key: 'unlock', label: '解锁', measures: '解锁脚本 + RTT / HTTP / 落地 GeoIP' }
];
export const testLabel = item => TESTS.find(test => test.key === item.preset)?.label || item.label || item.preset;

export const STATUS_LABELS = { running: '运行中', completed: '完成', failed: '失败', cancelled: '已取消' };
export const STATUS_VARIANTS = { running: 'outline', completed: 'success', failed: 'danger', cancelled: 'warning' };

// One line for a <select>: name, region, type, version, state.
export const probeLine = probe => [
  probe.name, REGION_NAMES[probe.region], backendTypeLabels[probe.type], probe.version,
  probe.online ? '在线' : probe.online === false ? '离线' : '未知'
].filter(Boolean).join(' · ');

// Runs last seconds to minutes, so seconds are kept: 42s, 3m07s.
export function took(ms) {
  if (ms == null || !Number.isFinite(ms)) return '-';
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total}s`;
  return total < 3600 ? `${Math.floor(total / 60)}m${String(total % 60).padStart(2, '0')}s` : duration(total * 1000);
}

export function traffic(bytes) {
  if (bytes < 1e9) return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
  return `${(bytes / 1e9).toFixed(bytes < 1e10 ? 1 : 0)} GB`;
}

export const jobTitle = item => `${testLabel(item)} · ${item.backend.name} · ${formatTime(item.startedAt)}`;

export function ProgressBar({ done, total, className }) {
  const percent = total ? Math.min(100, Math.round(done / total * 100)) : 0;
  return <div className={cn('h-1.5 overflow-hidden rounded-full bg-zinc-200', className)} role="progressbar" aria-label="进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><div className="h-full bg-zinc-900 transition-all" style={{ width: `${percent}%` }} /></div>;
}
