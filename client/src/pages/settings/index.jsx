import { useApp } from '@/lib/app';
import { PageHeader } from '@/lib/shared';
import { cn } from '@/lib/utils';
import { AdvancedSettings } from './advanced';
import { NotifySettings } from './notify';
import { PlacesSettings } from './places';
import { SitesSettings } from './sites';
import { UnlockSettings } from './unlock';

export const SETTINGS_SECTIONS = [
  { id: 'notify', label: '通知', title: '出问题时怎么告诉你', Page: NotifySettings },
  { id: 'places', label: '检测点', title: '从哪里测节点', Page: PlacesSettings },
  { id: 'sites', label: '网站', title: '顺便盯着这些网站', Page: SitesSettings },
  { id: 'unlock', label: '解锁项目', title: '测哪些网站和 App 能不能用', Page: UnlockSettings },
  { id: 'advanced', label: '高级', title: '一般不用动', Page: AdvancedSettings }
];

export function SettingsPage({ section }) {
  const { go } = useApp();
  const current = SETTINGS_SECTIONS.find(item => item.id === section) || SETTINGS_SECTIONS[0];
  return <div className="mx-auto max-w-3xl">
    <PageHeader title="设置" />
    <nav className="mb-5 flex gap-1 overflow-x-auto border-b" aria-label="设置分类">{SETTINGS_SECTIONS.map(item => <button key={item.id} type="button" onClick={() => go('settings', item.id)} aria-current={item === current ? 'page' : undefined}
      className={cn('-mb-px shrink-0 border-b-2 px-3 py-2.5 text-sm transition-colors', item === current ? 'border-foreground font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')}>{item.label}</button>)}</nav>
    <h2 className="mb-4 text-lg font-semibold">{current.title}</h2>
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5"><current.Page key={current.id} /></div>
  </div>;
}
