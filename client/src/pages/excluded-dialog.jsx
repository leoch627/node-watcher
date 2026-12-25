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

export function ExcludedNodesDialog({ open, onClose, onRestored, notify }) {
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState('');
  const load = async () => {
    try {
      const data = await api('/api/nodes/excluded');
      setItems(data.excluded || []);
    } catch (error) {
      notify(error.message, true);
    }
  };
  useEffect(() => {
    if (open) load();
  }, [open]);
  const restoreOne = async id => {
    setBusy(id);
    try {
      await api(`/api/nodes/excluded/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await load();
      await onRestored();
      notify('节点已恢复');
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy('');
    }
  };
  const restoreAll = async () => {
    if (!confirm(`确定恢复全部 ${items.length} 个已排除节点？`)) return;
    setBusy('all');
    try {
      await api('/api/nodes/excluded', { method: 'DELETE' });
      setItems([]);
      await onRestored();
      onClose();
      notify('已恢复全部排除节点');
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy('');
    }
  };
  return <Dialog open={open} onOpenChange={value => { if (!value) onClose(); }}>
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>已排除节点（{items.length}）</DialogTitle>
        <DialogDescription>被排除的节点不会出现在节点列表或参与检测，点击恢复可重新加回。</DialogDescription>
      </DialogHeader>
      <div className="max-h-80 divide-y overflow-y-auto rounded-md border">
        {items.length === 0 && <div className="py-8 text-center text-sm text-muted-foreground">没有已排除的节点</div>}
        {items.map(item => <div key={item.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
          <div className="min-w-0">
            <div className="truncate font-medium" title={item.name}>{item.name}</div>
            {item.name !== item.id && <div className="truncate font-mono text-[11px] text-muted-foreground">{item.id}</div>}
          </div>
          <Button size="sm" variant="outline" onClick={() => restoreOne(item.id)} disabled={Boolean(busy)}>
            {busy === item.id ? <LoaderCircle className="animate-spin" /> : <RotateCcw />}恢复
          </Button>
        </div>)}
      </div>
      <DialogFooter>
        {items.length > 0 && <Button type="button" variant="outline" onClick={restoreAll} disabled={Boolean(busy)}>{busy === 'all' ? <LoaderCircle className="animate-spin" /> : <RotateCcw />}全部恢复</Button>}
        <Button type="button" onClick={onClose}>关闭</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
