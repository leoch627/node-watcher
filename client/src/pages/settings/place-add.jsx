// Creates a reverse probe; its token and commands are shown by PlaceInstall afterwards.
import { useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/shared';
import { Field } from '@/lib/ui';
import { RegionSelect } from './place-region';

export function PlaceAdd({ onCreated, onClose, notify }) {
  const [name, setName] = useState('');
  const [region, setRegion] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async event => {
    event.preventDefault();
    setBusy(true);
    try { onCreated(await api('/api/backends', { method: 'POST', body: JSON.stringify({ type: 'reverse', name, region }) })); }
    catch (error) { notify(error.message, true); setBusy(false); }
  };
  return <form onSubmit={submit} className="grid min-w-0 gap-3">
    <DialogHeader className="pr-6"><DialogTitle>添加反向探针</DialogTitle></DialogHeader>
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
      <Field label="名称"><Input value={name} onChange={e => setName(e.target.value)} maxLength={40} required autoFocus /></Field>
      <Field label="位置"><RegionSelect value={region} onChange={setRegion} /></Field>
    </div>
    <DialogFooter><Button type="button" variant="outline" onClick={onClose}>取消</Button><Button disabled={busy}>{busy && <LoaderCircle className="animate-spin" />}创建</Button></DialogFooter>
  </form>;
}
