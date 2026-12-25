// First step of adding a testing place: what to call it and where it is.
import { useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/shared';
import { Field } from '@/lib/ui';
import { PlaceForward } from './place-forward';
import { RegionPicker } from './place-region';

export function PlaceAdd({ defaultRegion = 'cn', onCreated, onSaved, onClose, notify }) {
  const [name, setName] = useState('');
  const [region, setRegion] = useState(defaultRegion);
  const [busy, setBusy] = useState(false);
  const [existing, setExisting] = useState(false);
  if (existing) return <PlaceForward initial={{ name, region }} onBack={() => setExisting(false)} onClose={onClose} onSaved={onSaved} notify={notify} />;
  const submit = async event => {
    event.preventDefault();
    setBusy(true);
    try { onCreated(await api('/api/backends', { method: 'POST', body: JSON.stringify({ type: 'reverse', name, region }) })); }
    catch (error) { notify(error.message, true); setBusy(false); }
  };
  return <form onSubmit={submit} className="grid min-w-0 gap-5">
    <DialogHeader className="pr-6"><DialogTitle>添加检测点（第 1 步，共 2 步）</DialogTitle><DialogDescription>找一台一直开着的机器，让它帮你测节点。</DialogDescription></DialogHeader>
    <Field label="名字"><Input value={name} onChange={e => setName(e.target.value)} placeholder="例如：上海联通" maxLength={40} required /></Field>
    <div className="grid gap-1.5 text-sm font-medium">这台机器在<RegionPicker large value={region} onChange={setRegion} /></div>
    <DialogFooter><Button type="button" variant="outline" onClick={onClose}>取消</Button><Button disabled={busy}>{busy && <LoaderCircle className="animate-spin" />}下一步</Button></DialogFooter>
    <button type="button" className="border-t pt-4 text-left text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={() => setExisting(true)}>我已经有一个 miaospeed 服务</button>
  </form>;
}
