import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, Check, FlaskConical, LoaderCircle, LogOut, Rss, ScrollText, Settings2, Waypoints, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppContext } from '@/lib/app';
import { api, readStored, writeStored } from '@/lib/shared';
import { cn } from '@/lib/utils';
import { LogPage } from '@/pages/log';
import { LoginView } from '@/pages/login';
import { NodesPage } from '@/pages/nodes';
import { SettingsPage } from '@/pages/settings';
import { SubscriptionsPage } from '@/pages/subscriptions';
import { TestPage } from '@/pages/test';
import './styles.css';

const PAGES = [
  { id: 'nodes', label: '节点', icon: Waypoints, Page: NodesPage },
  { id: 'subscriptions', label: '订阅', icon: Rss, Page: SubscriptionsPage },
  { id: 'test', label: '深度测试', icon: FlaskConical, Page: TestPage },
  { id: 'log', label: '日志', icon: ScrollText, Page: LogPage },
  { id: 'settings', label: '设置', icon: Settings2, Page: SettingsPage }
];

// The address holds the open page (#/settings/places), so reload, back and bookmarks work.
function readRoute() {
  const [page, section] = window.location.hash.replace(/^#\/?/, '').split('/');
  return { page: PAGES.some(item => item.id === page) ? page : 'nodes', section: section || '' };
}

function App() {
  const [auth, setAuth] = useState({ loading: true, authenticated: false, authEnabled: true, oidc: false, username: null });
  const [data, setData] = useState(null);
  const [route, setRoute] = useState(readRoute);
  const [selected, setSelected] = useState(() => new Set());
  const [message, setMessage] = useState(null);
  const [probeId, setProbeId] = useState(() => readStored('nw-probe', ''));
  const notifyTimer = useRef(null);

  const notify = (text, error = false) => {
    clearTimeout(notifyTimer.current);
    setMessage({ text, error });
    notifyTimer.current = setTimeout(() => setMessage(null), error ? 6000 : 3500);
  };
  const chooseProbe = id => { setProbeId(id); writeStored('nw-probe', id); };
  const go = (page, section = '') => { window.location.hash = `/${page}${section ? `/${section}` : ''}`; };
  const reload = async () => {
    const nodeRequest = api(`/api/nodes/public${probeId ? `?probe=${encodeURIComponent(probeId)}` : ''}`).catch(error => {
      if (error.status === 404 && probeId) { chooseProbe(''); return api('/api/nodes/public'); }
      throw error;
    });
    const [nodeData, subData, importData, systemData, configData, notificationData] = await Promise.all([
      nodeRequest, api('/api/subscriptions'), api('/api/imports'), api('/api/system/status'), api('/api/system/config'), api('/api/notifications')
    ]);
    setData({
      nodes: nodeData.stats, summary: nodeData.summary, activeProbe: nodeData.probe || null,
      subscriptions: subData.subscriptions, imports: importData.imports,
      system: systemData.status, probes: systemData.status.probes || [],
      monitoring: configData.config.monitoring, notifications: notificationData.notifications
    });
  };

  useEffect(() => {
    const onHash = () => { setRoute(readRoute()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    let active = true;
    fetch('/api/auth/session').then(async response => {
      const session = await response.json();
      if (active) setAuth({
        loading: false, authenticated: response.ok && session.authenticated,
        authEnabled: session.authEnabled !== false, oidc: session.oidc === true, username: session.username || null
      });
    }).catch(() => { if (active) setAuth(current => ({ ...current, loading: false, authenticated: false })); });
    const onRequired = () => setAuth(current => ({ ...current, loading: false, authenticated: false, username: null }));
    window.addEventListener('auth-required', onRequired);
    return () => { active = false; window.removeEventListener('auth-required', onRequired); };
  }, []);
  useEffect(() => {
    if (auth.authenticated) reload().catch(error => notify(error.message, true));
  }, [auth.authenticated, probeId]);
  const jobRunning = data?.system.jobs?.media?.status === 'running' || data?.system.jobs?.health?.status === 'running';
  useEffect(() => {
    if (!auth.authenticated) return undefined;
    const timer = setInterval(() => reload().catch(() => {}), jobRunning ? 2500 : 12000);
    return () => clearInterval(timer);
  }, [auth.authenticated, jobRunning, probeId]);

  const logout = async () => {
    try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); } catch { /* the cookie may be gone already */ }
    setAuth(current => ({ ...current, authenticated: false, username: null }));
    setData(null);
    setSelected(new Set());
  };

  const spinner = <div className="flex min-h-[60vh] items-center justify-center"><LoaderCircle className="size-6 animate-spin text-muted-foreground" aria-label="加载中" /></div>;
  if (auth.loading) return spinner;
  if (!auth.authenticated) return <LoginView oidc={auth.oidc} onAuthenticated={username => setAuth(current => ({ ...current, authenticated: true, username }))} />;

  const { Page } = PAGES.find(item => item.id === route.page);
  const logoutButton = auth.authEnabled && <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={logout}><LogOut />退出登录</Button>;
  return <AppContext.Provider value={{ ...data, chooseProbe, selected, setSelected, reload, notify, go }}><TooltipProvider>
    <div className="min-h-screen pb-20 lg:pb-0 lg:pl-40">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-40 flex-col border-r bg-card lg:flex">
        <Brand />
        <nav className="grid gap-1 px-3 py-2">{PAGES.map(item => <NavButton key={item.id} item={item} active={route.page === item.id} onClick={() => go(item.id)} />)}</nav>
        <div className="mt-auto px-3 py-4">{logoutButton}</div>
      </aside>
      <header className="flex h-14 items-center justify-between border-b bg-card pr-3 lg:hidden"><Brand />{logoutButton}</header>
      <main className="mx-auto max-w-[1800px] px-3 py-3 lg:px-4">
        {data ? <Page key={route.page} section={route.section} /> : spinner}
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden">{PAGES.map(item => <NavButton key={item.id} item={item} active={route.page === item.id} onClick={() => go(item.id)} stacked />)}</nav>
      {message && <div role={message.error ? 'alert' : 'status'} className={cn('fixed inset-x-4 top-4 z-[60] flex items-center gap-2 rounded-lg border px-4 py-3 text-sm shadow-lg sm:left-auto sm:max-w-sm lg:top-auto lg:bottom-4', message.error ? 'border-red-200 bg-red-50 text-red-800' : 'bg-card')}>{message.error ? <X className="size-4 shrink-0" /> : <Check className="size-4 shrink-0 text-emerald-600" />}{message.text}</div>}
    </div>
  </TooltipProvider></AppContext.Provider>;
}

function Brand() {
  return <div className="flex h-14 items-center gap-2 px-4 lg:h-12 lg:px-3">
    <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-foreground text-background"><Activity className="size-4" /></div>
    <span className="whitespace-nowrap text-[13px] font-semibold">Node Watcher</span>
  </div>;
}

function NavButton({ item, active, onClick, stacked = false }) {
  const Icon = item.icon;
  return <button type="button" onClick={onClick} aria-current={active ? 'page' : undefined}
    className={cn('transition-colors', stacked ? 'flex h-14 flex-col items-center justify-center gap-1 text-[11px]' : 'flex h-8 items-center gap-2.5 rounded-lg px-3 text-sm',
      active ? cn('font-medium text-foreground', !stacked && 'bg-accent') : 'text-muted-foreground hover:text-foreground', !active && !stacked && 'hover:bg-accent/60')}>
    <Icon className={stacked ? 'size-5' : 'size-4'} />{item.label}
  </button>;
}

createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);
