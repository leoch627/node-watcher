// 测试: run a one-off test and look at its picture, or see every node in one picture.
import { useState } from 'react';
import { useApp } from '@/lib/app';
import { PageHeader } from '@/lib/shared';
import { cn } from '@/lib/utils';
import { SummaryPicture } from './test-picture';
import { RunTest } from './test-run';

const TABS = [['', '做测试'], ['picture', '总表图片']];

export function TestPage({ section }) {
  const { go } = useApp();
  const picture = section === 'picture';
  // Once opened, the form stays mounted so a look at the other tab does not lose the choices made.
  const [opened, setOpened] = useState(!picture);
  if (!picture && !opened) setOpened(true);
  return <div>
    <PageHeader title="测试" />
    <nav className="mb-5 flex gap-1 border-b" aria-label="测试分类">{TABS.map(([key, label]) => {
      const active = picture === (key === 'picture');
      return <button key={key} type="button" onClick={() => go('test', key)} aria-current={active ? 'page' : undefined}
        className={cn('-mb-px border-b-2 px-3 py-2.5 text-sm transition-colors', active ? 'border-foreground font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')}>{label}</button>;
    })}</nav>
    {picture && <SummaryPicture />}
    {opened && <div className={picture ? 'hidden' : undefined}><RunTest useSelected={section === 'selected'} /></div>}
  </div>;
}
