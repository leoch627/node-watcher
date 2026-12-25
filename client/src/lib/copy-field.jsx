import { useRef } from 'react';
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';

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

export function CopyField({ label, value, notify }) {
  const box = useRef(null);
  const copy = async () => {
    if (await copyText(value, box.current)) notify('已复制'); else notify('复制失败，请手动选中文字复制', true);
  };
  return <div className="grid min-w-0 gap-1.5">
    <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground"><span>{label}</span><Button size="sm" variant="ghost" type="button" onClick={copy} aria-label={`复制：${label}`}><Copy />复制</Button></div>
    <pre ref={box} className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-md border bg-muted/40 p-3 font-mono text-xs">{value}</pre>
  </div>;
}
