// Node range, include / exclude patterns and the list to tick.
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { mainDelay, Select } from '@/lib/shared';
import { Dot, Field } from '@/lib/ui';
import { cn } from '@/lib/utils';

// Same rules as the backend: case-insensitive regex, or plain text when it is not a valid one.
export function compile(pattern) {
  const text = pattern.trim();
  if (!text) return { test: null, invalid: false };
  try { const regex = new RegExp(text, 'i'); return { test: name => regex.test(name), invalid: false }; } catch {
    const needle = text.toLowerCase();
    return { test: name => name.toLowerCase().includes(needle), invalid: true };
  }
}

const LITERAL = '正则无效，按普通文本匹配';

// scope: 'all', 'selected' (ticked on the 节点 page) or the id of a source.
export function NodeChoice({ total, sources, selectedCount, scope, setScope, include, setInclude, exclude, setExclude, invalid, matched, chosenCount, unchecked, setUnchecked, oneRtt }) {
  const tick = (ids, on) => setUnchecked(current => {
    const next = new Set(current);
    for (const id of ids) { if (on) next.delete(id); else next.add(id); }
    return next;
  });
  const all = on => tick(matched.map(item => item.node.id), on);
  return <>
    <Field label="节点范围"><Select value={scope} onChange={setScope}>
      <option value="all">全部（{total}）</option>
      {(selectedCount > 0 || scope === 'selected') && <option value="selected">节点页已勾选（{selectedCount}）</option>}
      {sources.map(source => <option key={source.id} value={source.id}>{source.name}（{source.count}）</option>)}
    </Select></Field>
    <div className="grid shrink-0 grid-cols-2 gap-2">
      <Field label="包含" unit="正则" hint={invalid.include ? LITERAL : null}><Input className="font-mono text-xs" value={include} onChange={event => setInclude(event.target.value)} placeholder="香港|HK" /></Field>
      <Field label="排除" unit="正则" hint={invalid.exclude ? LITERAL : null}><Input className="font-mono text-xs" value={exclude} onChange={event => setExclude(event.target.value)} placeholder="剩余|到期" /></Field>
    </div>
    <div className="flex shrink-0 flex-col overflow-hidden rounded-md border xl:min-h-48 xl:flex-1">
      <div className="flex shrink-0 items-center justify-between border-b bg-muted/60 py-0.5 pl-2 pr-1 text-[11px] text-muted-foreground">
        <span>已选 <b className={cn('tabular-nums', chosenCount ? 'text-foreground' : 'text-red-700')}>{chosenCount}</b> / 匹配 <span className="tabular-nums">{matched.length}</span></span>
        <span className="flex"><Button size="sm" variant="ghost" className="h-6" onClick={() => all(true)}>全选</Button><Button size="sm" variant="ghost" className="h-6" onClick={() => all(false)}>全不选</Button></span>
      </div>
      <div className="max-h-56 overflow-y-auto xl:max-h-none xl:min-h-0 xl:flex-1">
        {matched.length === 0 && <div className="py-6 text-center text-xs text-muted-foreground">无匹配节点</div>}
        {matched.map(status => {
          const { node, online } = status;
          const delay = online ? mainDelay(status, oneRtt) : null;
          const on = !unchecked.has(node.id);
          return <label key={node.id} className={cn('flex cursor-pointer items-center gap-2 border-b px-2 py-1 text-xs last:border-b-0 hover:bg-muted/40', !on && 'text-muted-foreground')}>
            <input type="checkbox" className="size-3.5 shrink-0 accent-zinc-900" checked={on} onChange={() => tick([node.id], !on)} />
            <Dot tone={online === true ? 'ok' : online === false ? 'bad' : 'idle'} className="size-1.5" />
            <span className="min-w-0 flex-1 truncate" title={node.name}>{node.name}</span>
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{node.protocol}</span>
            <span className={cn('w-14 shrink-0 text-right font-mono text-[11px] tabular-nums', online === false && 'text-red-700')} title={status.error || undefined}>{online === false ? '离线' : delay != null ? `${delay} ms` : '-'}</span>
          </label>;
        })}
      </div>
    </div>
  </>;
}
