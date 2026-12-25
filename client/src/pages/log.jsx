import { useEffect, useState } from 'react';
import {
  Activity, Bell, Cable, Check, Copy, FileImage, Globe2, Import, KeyRound, LoaderCircle, LockKeyhole, LogIn, LogOut, Mail,
  Pencil, Play, Plus, RefreshCw, RotateCcw, ScrollText, Search, Send, Settings2, ShieldCheck, Smartphone, Timer, Trash2,
  WandSparkles, X, Zap
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tooltip } from '@/components/ui/tooltip';
import { useApp } from '@/lib/app';
import { api, backendTypeLabels, EmptyRow, formatTime, PageHeader, readStored, Select, writeStored } from '@/lib/shared';

const logCategories = { unlock: '解锁', node: '节点', subscription: '订阅', probe: '后端', site: '网站' };
const logLevels = { info: 'bg-zinc-400', warning: 'bg-amber-500', error: 'bg-red-500' };

function LogsView({ notify }) {
  const [category, setCategory] = useState(() => readStored('nw-log-category', ''));
  const [events, setEvents] = useState(null);
  const load = async () => { try { setEvents((await api(`/api/events?limit=500${category ? `&category=${category}` : ''}`)).events); } catch (error) { notify(error.message, true); } };
  useEffect(() => { load(); const timer = setInterval(load, 15000); return () => clearInterval(timer); }, [category]);
  const choose = value => { setCategory(value); writeStored('nw-log-category', value); };
  const clear = async () => { if (!confirm('清空全部日志？')) return; try { await api('/api/events', { method: 'DELETE' }); await load(); } catch (error) { notify(error.message, true); } };
  return <div>
    <PageHeader title="日志" description="解锁变化、节点离线 / 恢复、订阅拉取和后端连接记录，保留最近 2000 条。" actions={<><Button variant="outline" onClick={load}><RefreshCw />刷新</Button><Button variant="outline" className="text-red-700 hover:text-red-800" onClick={clear} disabled={!events?.length}><Trash2 />清空日志</Button></>} />
    <div className="mb-3 flex flex-wrap gap-1.5">{[['', '全部'], ...Object.entries(logCategories)].map(([value, label]) => <Button key={value || 'all'} size="sm" variant={category === value ? 'default' : 'outline'} onClick={() => choose(value)}>{label}</Button>)}</div>
    <div className="overflow-x-auto rounded-lg border bg-card shadow-sm"><table className="w-full min-w-[720px] text-sm">
      <thead className="whitespace-nowrap bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="w-40 px-4 py-2.5 font-medium">时间</th><th className="w-20 px-4 py-2.5 font-medium">类别</th><th className="px-4 py-2.5 font-medium">事件</th></tr></thead>
      <tbody>{events === null && <EmptyRow columns={3}><LoaderCircle className="mx-auto size-4 animate-spin" /></EmptyRow>}{events?.length === 0 && <EmptyRow columns={3}>暂无日志</EmptyRow>}{events?.map(item => <tr key={item.id} className="border-t align-top">
        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-muted-foreground">{formatTime(item.at)}</td>
        <td className="px-4 py-3"><Badge variant="outline">{logCategories[item.category] || item.category}</Badge></td>
        <td className="px-4 py-3"><div className="flex items-start gap-2"><span className={`mt-1.5 size-2 shrink-0 rounded-full ${logLevels[item.level] || logLevels.info}`} /><div className="min-w-0"><div className={item.level === 'error' ? 'text-red-700' : item.level === 'warning' ? 'text-amber-800' : ''}>{item.title}</div>{item.detail && <div className="mt-0.5 whitespace-pre-line text-xs text-muted-foreground">{item.detail}</div>}</div></div></td>
      </tr>)}</tbody>
    </table></div>
  </div>;
}

export function LogPage() {
  const { notify } = useApp();
  return <LogsView notify={notify} />;
}
