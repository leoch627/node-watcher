import { useEffect, useState } from 'react';
import { LoaderCircle, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/shared';

export function ExcludedNodesDialog({ open, onClose, onRestored, notify }) {
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState('');
  const load = async () => {
    try { setItems((await api('/api/nodes/excluded')).excluded || []); } catch (error) { notify(error.message, true); }
  };
  useEffect(() => { if (open) load(); }, [open]);
  const restore = async (key, path, done) => {
    setBusy(key);
    try {
      await api(path, { method: 'DELETE' });
      await load();
      await onRestored();
      notify(done);
      if (key === 'all') onClose();
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy('');
    }
  };
  const restoreAll = () => {
    if (confirm(`恢复全部 ${items.length} 个节点？`)) restore('all', '/api/nodes/excluded', '已全部恢复');
  };
  const icon = key => (busy === key ? <LoaderCircle className="animate-spin" /> : <RotateCcw />);
  return <Dialog open={open} onOpenChange={value => { if (!value) onClose(); }}>
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>已排除的节点{items ? `（${items.length}）` : ''}</DialogTitle>
        <DialogDescription>不展示、不巡检、不告警；恢复后重新开始检测。</DialogDescription>
      </DialogHeader>
      <div className="max-h-96 divide-y overflow-y-auto rounded-md border">
        {!items && <div className="flex justify-center py-8"><LoaderCircle className="size-5 animate-spin text-muted-foreground" /></div>}
        {items?.length === 0 && <div className="py-8 text-center text-sm text-muted-foreground">没有已排除的节点</div>}
        {items?.map(item => <div key={item.id} className="flex items-center justify-between gap-3 px-3 py-1 text-xs">
          <div className="min-w-0"><div className="truncate font-medium" title={item.name}>{item.name}</div>{item.id !== item.name && <div className="truncate font-mono text-[11px] text-muted-foreground" title={item.id}>{item.id}</div>}</div>
          <Button size="sm" variant="ghost" disabled={Boolean(busy)} onClick={() => restore(item.id, `/api/nodes/excluded/${encodeURIComponent(item.id)}`, `已恢复“${item.name}”`)}>{icon(item.id)}恢复</Button>
        </div>)}
      </div>
      <DialogFooter>
        {items?.length > 1 && <Button type="button" variant="outline" onClick={restoreAll} disabled={Boolean(busy)}>{icon('all')}全部恢复</Button>}
        <Button type="button" onClick={onClose}>关闭</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
