// Dense building blocks shared by the pages.
import { cn } from '@/lib/utils';

// A panel with a one-line header.
export function Panel({ title, meta, action, children, className }) {
  return <section className={cn('min-w-0 overflow-hidden rounded-md border bg-card', className)}>
    {(title || action) && <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b px-3 py-1.5">
      <div className="flex min-w-0 items-baseline gap-2"><h2 className="shrink-0 text-sm font-semibold">{title}</h2>{meta && <span className="truncate text-xs text-muted-foreground">{meta}</span>}</div>
      {action && <div className="flex flex-wrap items-center gap-1.5">{action}</div>}
    </div>}
    {children}
  </section>;
}

// Dense table that scrolls inside its own box; the first column stays visible on narrow screens.
// head: array of { label, className, title } or strings.
export function DataTable({ head, children, minWidth = 720, className }) {
  return <div className={cn('overflow-x-auto', className)}><table className="w-full border-collapse text-xs" style={{ minWidth }}>
    <thead className="bg-muted/60 text-left text-[11px] text-muted-foreground"><tr>{head.map((item, index) => {
      const column = typeof item === 'object' && item !== null ? item : { label: item };
      return <th key={index} title={column.title} className={cn('whitespace-nowrap px-2 py-1.5 font-medium', index === 0 && 'sticky left-0 z-10 bg-zinc-100 pl-3', column.className)}>{column.label}</th>;
    })}</tr></thead>
    <tbody>{children}</tbody>
  </table></div>;
}
export const TR = ({ className, ...props }) => <tr className={cn('border-t hover:bg-muted/40', className)} {...props} />;
export const TD = ({ className, first = false, num = false, ...props }) => <td className={cn('px-2 py-1.5 align-middle', first && 'sticky left-0 z-10 bg-card pl-3', num && 'whitespace-nowrap text-right font-mono tabular-nums', className)} {...props} />;

// Labelled input for parameter grids. unit is shown after the label, hint as a tooltip-free small line.
export function Field({ label, unit, hint, children, className }) {
  return <label className={cn('grid content-start gap-1 text-xs font-medium', className)}><span>{label}{unit && <span className="ml-1 font-normal text-muted-foreground">({unit})</span>}</span>{children}{hint && <span className="text-[11px] font-normal text-muted-foreground">{hint}</span>}</label>;
}

const NOTES = { info: 'border-border bg-muted/50', warning: 'border-amber-200 bg-amber-50 text-amber-900', danger: 'border-red-200 bg-red-50 text-red-900' };
export function Note({ tone = 'info', children, action, className }) {
  return <div className={cn('flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-xs', NOTES[tone], className)}><div className="min-w-0 flex-1 break-words">{children}</div>{action}</div>;
}

const DOTS = { ok: 'bg-emerald-500', bad: 'bg-red-500', warn: 'bg-amber-500', idle: 'bg-zinc-300' };
export function Dot({ tone = 'idle', className, ...props }) {
  return <span className={cn('inline-block size-2 shrink-0 rounded-full', DOTS[tone], className)} {...props} />;
}

export const NoData = ({ children }) => <div className="px-3 py-8 text-center text-xs text-muted-foreground">{children}</div>;
