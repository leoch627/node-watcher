import { useRef } from 'react';
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// navigator.clipboard only exists on https and localhost, so panels opened over plain http select the
// text shown in `element` and copy that. On failure the selection stays, ready for Ctrl+C.
export async function copyText(text, element) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
  if (!element) return false;
  const selection = window.getSelection();
  selection.selectAllChildren(element);
  try {
    if (!document.execCommand('copy')) return false;
    selection.removeAllRanges();
    return true;
  } catch { return false; }
}

const report = (done, notify) => (done ? notify('已复制') : notify('复制失败，请手动选中后复制', true));

// A command or value with a copy button. onCopied runs after a successful copy.
export function CopyField({ label, value, notify, onCopied, className }) {
  const box = useRef(null);
  const copy = async () => {
    const done = await copyText(value, box.current);
    report(done, notify);
    if (done) onCopied?.();
  };
  return <div className="grid min-w-0 gap-1">
    <div className="flex items-center justify-between gap-2 text-xs font-medium"><span>{label}</span><Button size="sm" variant="outline" type="button" onClick={copy} aria-label={`复制 ${label}`}><Copy />复制</Button></div>
    <pre ref={box} className={cn('max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-md border bg-muted/40 px-2 py-1.5 font-mono text-[11px] leading-4', className)}>{value}</pre>
  </div>;
}

// Short value that copies itself on click, for table cells.
export function CopyValue({ value, label, notify, className }) {
  const box = useRef(null);
  return <button type="button" title={`复制 ${label}`} aria-label={`复制 ${label} ${value}`} onClick={async () => report(await copyText(value, box.current), notify)}
    className={cn('inline-flex max-w-full items-center gap-1 font-mono text-[11px] text-muted-foreground hover:text-foreground', className)}><span ref={box} className="truncate">{value}</span><Copy className="size-3 shrink-0" /></button>;
}
