// "Which nodes": everything, one subscription, or a list to tick.
import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { mainDelay, Select } from '@/lib/shared';
import { Dot } from '@/lib/ui';

// scope: 'all', 'pick' or the id of a subscription.
export function NodeChoice({ nodes, sources, scope, setScope, picked, setPicked, oneRtt }) {
  return <div className="grid gap-3">
    <Select aria-label="测哪些节点" value={scope} onChange={setScope}>
      <option value="all">全部节点（{nodes.length}）</option>
      {sources.map(source => <option key={source.id} value={source.id}>只测「{source.name}」（{source.count}）</option>)}
      <option value="pick">自己挑</option>
    </Select>
    {scope === 'pick' && <PickList nodes={nodes} picked={picked} setPicked={setPicked} oneRtt={oneRtt} />}
  </div>;
}

function PickList({ nodes, picked, setPicked, oneRtt }) {
  const [search, setSearch] = useState('');
  // Nodes ticked before the list opened come first; the order then stays put while ticking.
  const [first] = useState(picked);
  const ordered = useMemo(() => [...nodes].sort((a, b) => first.has(b.node.id) - first.has(a.node.id)), [nodes, first]);
  const needle = search.trim().toLowerCase();
  const shown = needle ? ordered.filter(({ node }) => node.name.toLowerCase().includes(needle)) : ordered;
  const change = (ids, on) => setPicked(current => {
    const next = new Set(current);
    for (const id of ids) { if (on) next.add(id); else next.delete(id); }
    return next;
  });
  const count = nodes.filter(({ node }) => picked.has(node.id)).length;
  return <div className="overflow-hidden rounded-lg border">
    <div className="relative border-b"><Search className="absolute left-3 top-3 size-4 text-muted-foreground" /><Input aria-label="搜索节点" className="h-10 rounded-none border-0 pl-9" value={search} onChange={event => setSearch(event.target.value)} placeholder="搜索节点" /></div>
    <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
      <span>已选 {count} 个</span>
      <span className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => change(shown.map(item => item.node.id), true)}>全选</Button><Button size="sm" variant="ghost" onClick={() => change(shown.map(item => item.node.id), false)}>全不选</Button></span>
    </div>
    <div className="max-h-72 overflow-y-auto">
      {shown.length === 0 && <div className="py-8 text-center text-sm text-muted-foreground">没有找到「{search}」</div>}
      {shown.map(status => {
        const { node, online } = status;
        const delay = online ? mainDelay(status, oneRtt) : null;
        return <label key={node.id} className="flex min-h-10 cursor-pointer items-center gap-3 border-b px-3 py-2 text-sm last:border-b-0 hover:bg-muted/40">
          <input type="checkbox" className="size-4 shrink-0 accent-zinc-900" checked={picked.has(node.id)} onChange={event => change([node.id], event.target.checked)} />
          <span className="min-w-0 flex-1 truncate" title={node.name}>{node.name}</span>
          <span className="flex shrink-0 items-center gap-1.5 text-xs tabular-nums text-muted-foreground"><Dot tone={online === true ? 'ok' : online === false ? 'bad' : 'idle'} className="size-2" />{online === false ? '连不上' : online == null ? '还没测' : delay != null ? `${delay} ms` : '正常'}</span>
        </label>;
      })}
    </div>
  </div>;
}
