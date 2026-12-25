// Building blocks of the plain-language pages: cards, rows with one control on the right, and the
// closed「高级」block that technical options go into.
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { Select } from '@/lib/shared';

export function Card({ title, description, action, children, className }) {
  return <section className={cn('overflow-hidden rounded-xl border bg-card shadow-sm', className)}>
    {(title || action) && <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 pb-1">
      <div className="min-w-0"><h2 className="text-base font-semibold">{title}</h2>{description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}</div>
      {action}
    </div>}
    {children}
  </section>;
}

// A list of rows inside a card.
export function Rows({ children, className }) {
  return <div className={cn('divide-y', className)}>{children}</div>;
}

// One line: what it is on the left, one control on the right.
export function Row({ icon: Icon, title, hint, children, className }) {
  return <div className={cn('flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-3.5', className)}>
    <div className="flex min-w-0 flex-1 basis-52 items-center gap-3">
      {Icon && <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted"><Icon className="size-4" /></span>}
      <div className="min-w-0"><div className="text-sm font-medium">{title}</div>{hint && <div className="mt-0.5 text-xs leading-5 text-muted-foreground">{hint}</div>}</div>
    </div>
    {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
  </div>;
}

export function SwitchRow({ title, hint, icon, checked, onChange, disabled }) {
  return <Row title={title} hint={hint} icon={icon}><Switch checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={title} /></Row>;
}

// options: [[value, label], ...]. A stored value that is not on the list stays selectable, so opening
// the page never changes a setting; `format` words it.
export function ChoiceRow({ title, hint, icon, value, options, onChange, disabled, format = item => String(item) }) {
  const known = options.some(([key]) => String(key) === String(value));
  const list = known || value == null ? options : [...options, [value, format(value)]];
  return <Row title={title} hint={hint} icon={icon}><Select className="min-w-44" aria-label={title} value={String(value ?? '')} disabled={disabled}
    onChange={picked => onChange(list.find(([key]) => String(key) === picked)[0])}>{list.map(([key, label]) => <option key={String(key)} value={String(key)}>{label}</option>)}</Select></Row>;
}

// Closed by default. Everything a normal person never needs goes in here.
export function Advanced({ title = '高级', hint, children, defaultOpen = false, className }) {
  const [open, setOpen] = useState(defaultOpen);
  return <div className={cn('border-t', className)}>
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-5 py-3 text-left text-sm text-muted-foreground hover:text-foreground">
      <ChevronDown className={cn('size-4 transition-transform', !open && '-rotate-90')} />{title}{hint && <span className="text-xs">{hint}</span>}
    </button>
    {open && <div className="border-t bg-muted/30">{children}</div>}
  </div>;
}

// A label above one input, with an optional short hint below.
export function Field({ label, hint, children, className }) {
  return <label className={cn('grid gap-1.5 text-sm font-medium', className)}>{label}{children}{hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}</label>;
}

const CALLOUTS = {
  info: 'border-border bg-muted/50 text-foreground', good: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  warning: 'border-amber-200 bg-amber-50 text-amber-900', danger: 'border-red-200 bg-red-50 text-red-900'
};
export function Callout({ tone = 'info', icon: Icon, title, children, action }) {
  return <div className={cn('flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm', CALLOUTS[tone])}>
    {Icon && <Icon className="size-5 shrink-0" />}
    <div className="min-w-0 flex-1 basis-52">{title && <div className="font-medium">{title}</div>}{children && <div className={title ? 'mt-0.5 text-xs leading-5 opacity-80' : ''}>{children}</div>}</div>
    {action}
  </div>;
}

const DOTS = { ok: 'bg-emerald-500', bad: 'bg-red-500', warn: 'bg-amber-500', idle: 'bg-zinc-300' };
export function Dot({ tone = 'idle', className }) {
  return <span aria-hidden="true" className={cn('inline-block size-2.5 shrink-0 rounded-full', DOTS[tone], className)} />;
}

export function Empty({ icon: Icon, title, children, action }) {
  return <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
    {Icon && <Icon className="size-7 text-muted-foreground" />}<div className="text-sm font-medium">{title}</div>
    {children && <div className="max-w-sm text-sm text-muted-foreground">{children}</div>}{action && <div className="mt-2">{action}</div>}
  </div>;
}
