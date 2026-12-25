import { useApp } from '@/lib/app';
import { cn } from '@/lib/utils';
import { AdvancedSettings } from './advanced';
import { NotifySettings } from './notify';
import { PlacesSettings } from './places';
import { SitesSettings } from './sites';
import { UnlockSettings } from './unlock';

export const SETTINGS_SECTIONS = [
  { id: 'monitoring', label: '检测与告警', Page: AdvancedSettings },
  { id: 'notify', label: '通知渠道', Page: NotifySettings },
  { id: 'probes', label: '探针', Page: PlacesSettings },
  { id: 'sites', label: '网站监控', Page: SitesSettings },
  { id: 'unlock', label: '解锁检测', Page: UnlockSettings }
];

export function SettingsPage({ section }) {
  const { go } = useApp();
  const current = SETTINGS_SECTIONS.find(item => item.id === section) || SETTINGS_SECTIONS[0];
  return <div>
    <nav className="mb-3 flex gap-1 overflow-x-auto border-b" aria-label="设置分类">{SETTINGS_SECTIONS.map(item => <button key={item.id} type="button" onClick={() => go('settings', item.id)} aria-current={item === current ? 'page' : undefined}
      className={cn('-mb-px shrink-0 border-b-2 px-3 py-1.5 text-sm transition-colors', item === current ? 'border-foreground font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')}>{item.label}</button>)}</nav>
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3"><current.Page key={current.id} /></div>
  </div>;
}
