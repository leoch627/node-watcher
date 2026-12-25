import { cn } from '@/lib/utils';

const REGIONS = [['cn', '国内', '中国大陆的机器'], ['overseas', '海外', '港澳台和国外的机器']];

// Two buttons: is this machine in mainland China or not. `large` adds a line that says what counts.
export function RegionPicker({ value, onChange, large = false, disabled = false, label = '在国内还是海外' }) {
  return <div role="radiogroup" aria-label={label} className={cn('grid grid-cols-2 gap-2', !large && 'w-44')}>
    {REGIONS.map(([key, name, hint]) => <button key={key} type="button" role="radio" aria-checked={value === key} aria-label={name} disabled={disabled} onClick={() => { if (value !== key) onChange(key); }}
      className={cn('rounded-lg border bg-background text-sm transition-colors disabled:opacity-50', large ? 'px-4 py-3 text-left' : 'h-9 px-3', value === key ? 'border-foreground font-medium ring-1 ring-foreground' : 'hover:bg-accent')}>
      {name}{large && <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{hint}</span>}
    </button>)}
  </div>;
}
