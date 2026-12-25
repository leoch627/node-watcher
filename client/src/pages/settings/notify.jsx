import { useEffect, useState } from 'react';
import {
  Activity, Bell, Cable, Check, Copy, FileImage, Globe2, Import, KeyRound, LoaderCircle, LockKeyhole, LogIn, LogOut, Mail,
  Pencil, Play, Plus, RefreshCw, RotateCcw, ScrollText, Search, Send, Settings2, ShieldCheck, Smartphone, Timer, Trash2,
  WandSparkles, X, Zap
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tooltip } from '@/components/ui/tooltip';
import { useApp } from '@/lib/app';
import { api, backendTypeLabels, EmptyRow, formatTime, PageHeader, readStored, Select, writeStored } from '@/lib/shared';

function ChannelHeader({ icon: Icon, name, detail, enabled, onEnabledChange }) {
  return <div className="flex items-center justify-between gap-4">
    <div className="flex min-w-0 items-center gap-3"><div className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted/40"><Icon className="size-4" /></div><div className="min-w-0"><div className="text-sm font-semibold">{name}</div><div className="truncate text-xs text-muted-foreground">{detail}</div></div></div>
    <Switch checked={enabled} onCheckedChange={onEnabledChange} aria-label={`启用 ${name}`} />
  </div>;
}

// When node state turns into a notification. Every alert of one check round is sent as one message.
function AlertRules({ form, setForm }) {
  const set = (key, value) => setForm({ ...form, [key]: value });
  const interval = Number(form.checkIntervalMinutes) || 5;
  const failures = Number(form.failureThreshold) || 2;
  const successes = Number(form.recoveryThreshold) || 2;
  const flapOn = form.flapDetection !== false;
  return <div className="mt-6 grid gap-5 border-t pt-6">
    <div className="grid gap-1"><div className="flex items-center gap-2 text-sm font-semibold"><Bell className="size-4" />告警规则</div>
      <p className="text-xs text-muted-foreground">一轮检测里所有节点、所有探针的变化合并成一条消息。离线告警会附上原因诊断（入口域名能否解析、端口能否连通）、离线起始时间、离线前的延迟和在线率。</p></div>
    <div className="grid gap-5 sm:grid-cols-2">
      <label className="grid gap-2 text-sm font-medium">连续失败几次才发离线告警<Input type="number" min="1" max="10" value={form.failureThreshold ?? 2} onChange={e => set('failureThreshold', Number(e.target.value))} /><span className="text-xs font-normal text-muted-foreground">约 {failures * interval} 分钟没恢复才提醒</span></label>
      <label className="grid gap-2 text-sm font-medium">连续成功几次才发恢复通知<Input type="number" min="1" max="10" value={form.recoveryThreshold ?? 2} onChange={e => set('recoveryThreshold', Number(e.target.value))} disabled={form.notifyRecovery === false} /><span className="text-xs font-normal text-muted-foreground">只恢复一下又掉线的节点不会发「恢复」再发「离线」</span></label>
    </div>
    <label className="flex items-start justify-between gap-4 rounded-md border px-4 py-3"><span className="grid gap-1"><span className="text-sm font-medium">发送恢复通知</span><span className="text-xs text-muted-foreground">关闭后只在节点离线时提醒，恢复只记录到日志。</span></span><Switch checked={form.notifyRecovery !== false} onCheckedChange={value => set('notifyRecovery', value)} aria-label="发送恢复通知" /></label>
    <div className="grid gap-4 rounded-md border px-4 py-3">
      <label className="flex items-start justify-between gap-4"><span className="grid gap-1"><span className="text-sm font-medium">抖动抑制</span><span className="text-xs text-muted-foreground">节点在 {form.flapWindowMinutes ?? 60} 分钟内掉线 {form.flapCount ?? 3} 次，只发一条「频繁掉线」，之后暂停它的提醒；连续 {form.flapWindowMinutes ?? 60} 分钟没有状态变化后，再发一条它最终是在线还是离线。</span></span><Switch checked={flapOn} onCheckedChange={value => set('flapDetection', value)} aria-label="抖动抑制" /></label>
      {flapOn && <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-2 text-sm font-medium">观察窗口（分钟）<Input type="number" min="10" max="1440" value={form.flapWindowMinutes ?? 60} onChange={e => set('flapWindowMinutes', Number(e.target.value))} /></label>
        <label className="grid gap-2 text-sm font-medium">窗口内掉线几次算抖动<Input type="number" min="2" max="10" value={form.flapCount ?? 3} onChange={e => set('flapCount', Number(e.target.value))} /></label>
      </div>}
    </div>
  </div>;
}

function SettingsView({ config, notifications, onSaved, notify }) {
  const defaultMonitoring = { checkIntervalMinutes: 5, timeoutSeconds: 10, retryAttempts: 1, failureThreshold: 2, recoveryThreshold: 2, notifyRecovery: true, flapDetection: true, flapCount: 3, flapWindowMinutes: 60, subscriptionRefreshMinutes: 30, pruneRemovedNodes: false, customHealthCheckUrl: '', unifiedDelay: true };
  const [monitoringForm, setMonitoringForm] = useState(config || defaultMonitoring);
  const [channels, setChannels] = useState({
    bark: { enabled: false, url: '' },
    email: { enabled: false, host: 'smtp.gmail.com', port: 587, secure: false, auth: { user: '', pass: '' }, from: '', to: '' },
    telegram: { enabled: false, botToken: '', chatId: '' }
  });
  const [saving, setSaving] = useState('');
  const monitoringKey = JSON.stringify(config || defaultMonitoring);
  const notificationsKey = JSON.stringify(notifications || {});

  useEffect(() => setMonitoringForm(config || defaultMonitoring), [monitoringKey]);
  useEffect(() => {
    if (!notifications) return;
    setChannels({
      bark: { ...notifications.bark, url: '' },
      email: { ...notifications.email, auth: { ...notifications.email.auth, pass: '' } },
      telegram: { ...notifications.telegram, botToken: '' }
    });
  }, [notificationsKey]);

  const updateChannel = (type, values) => setChannels(current => ({
    ...current,
    [type]: { ...current[type], ...values }
  }));
  const updateEmailAuth = values => setChannels(current => ({
    ...current,
    email: { ...current.email, auth: { ...current.email.auth, ...values } }
  }));
  const channelPayload = type => {
    const value = channels[type];
    if (type === 'bark') return { enabled: value.enabled, ...(value.url ? { url: value.url } : {}) };
    if (type === 'telegram') return { enabled: value.enabled, ...(value.botToken ? { botToken: value.botToken } : {}), ...(value.chatId ? { chatId: value.chatId } : {}) };
    return {
      enabled: value.enabled, host: value.host, port: Number(value.port), secure: value.secure,
      from: value.from, to: value.to,
      auth: { ...(value.auth.user ? { user: value.auth.user } : {}), ...(value.auth.pass ? { pass: value.auth.pass } : {}) }
    };
  };
  const saveMonitoring = async event => {
    event.preventDefault(); setSaving('monitoring');
    try { await api('/api/system/monitoring', { method: 'PUT', body: JSON.stringify(monitoringForm) }); notify('检测与告警设置已保存'); await onSaved(); }
    catch (error) { notify(error.message, true); }
    finally { setSaving(''); }
  };
  const saveChannel = async (type, test = false) => {
    setSaving(type);
    try {
      await api(`/api/notifications/${type}`, { method: 'PUT', body: JSON.stringify(channelPayload(type)) });
      if (test) await api(`/api/notifications/test/${type}`, { method: 'POST', body: '{}' });
      notify(test ? '测试通知已发送' : '告警配置已保存');
      await onSaved();
    } catch (error) { notify(error.message, true); }
    finally { setSaving(''); }
  };

  return <div className="grid max-w-4xl grid-cols-[minmax(0,1fr)] gap-6">
    <form onSubmit={saveMonitoring} className="rounded-lg border bg-card p-6 shadow-sm">
      <div className="mb-2 flex items-center gap-2"><Timer className="size-4" /><h2 className="text-base font-semibold">检测与订阅</h2></div>
      <p className="mb-5 text-sm text-muted-foreground">节点状态变化由周期检测触发；订阅按间隔自动重新拉取。</p>
      <div className="grid gap-5 sm:grid-cols-3">
        <label className="grid gap-2 text-sm font-medium">周期（分钟）<Input type="number" min="1" value={monitoringForm.checkIntervalMinutes ?? 5} onChange={e => setMonitoringForm({ ...monitoringForm, checkIntervalMinutes: Number(e.target.value) })} /></label>
        <label className="grid gap-2 text-sm font-medium">超时（秒，最多 10）<Input type="number" min="1" max="10" value={monitoringForm.timeoutSeconds ?? 10} onChange={e => setMonitoringForm({ ...monitoringForm, timeoutSeconds: Number(e.target.value) })} /></label>
        <label className="grid gap-2 text-sm font-medium">失败重试（次，0-3）<Input type="number" min="0" max="3" value={monitoringForm.retryAttempts ?? 1} onChange={e => setMonitoringForm({ ...monitoringForm, retryAttempts: Number(e.target.value) })} /></label>
        <label className="grid gap-2 text-sm font-medium">订阅自动刷新（分钟）<Input type="number" min="1" value={monitoringForm.subscriptionRefreshMinutes ?? 30} onChange={e => setMonitoringForm({ ...monitoringForm, subscriptionRefreshMinutes: Number(e.target.value) })} /></label>
        <label className="flex items-start justify-between gap-4 rounded-md border px-4 py-3 sm:col-span-3"><span className="grid gap-1"><span className="text-sm font-medium">订阅更新后自动删除已不存在的节点</span><span className="text-xs text-muted-foreground">关闭时，订阅里消失的节点保留在列表中并标记“已不在订阅中”，不再检测、不发告警。</span></span><Switch checked={monitoringForm.pruneRemovedNodes === true} onCheckedChange={value => setMonitoringForm({ ...monitoringForm, pruneRemovedNodes: value })} aria-label="订阅更新后自动删除已不存在的节点" /></label>
        <label className="flex items-start justify-between gap-4 rounded-md border px-4 py-3 sm:col-span-3"><span className="grid gap-1"><span className="text-sm font-medium">使用 1-RTT 延迟</span><span className="text-xs text-muted-foreground">只计一次请求往返，不含经代理建连和 TLS 握手，与 mihomo 的 unified-delay（Clash Party 的“使用 1-RTT 延迟测试”）相同口径。关闭时显示含建连的 HTTP 延迟；HTTPS 探测地址还要多一次 TLS 握手，数值会明显偏高。在线判定不受影响。</span></span><Switch checked={monitoringForm.unifiedDelay !== false} onCheckedChange={value => setMonitoringForm({ ...monitoringForm, unifiedDelay: value })} aria-label="使用 1-RTT 延迟" /></label>
        <label className="grid gap-2 text-sm font-medium sm:col-span-3">探测地址（留空使用默认 gstatic generate_204）<Input type="url" placeholder="http://www.gstatic.com/generate_204" value={monitoringForm.customHealthCheckUrl ?? ''} onChange={e => setMonitoringForm({ ...monitoringForm, customHealthCheckUrl: e.target.value })} /></label>
      </div>
      <AlertRules form={monitoringForm} setForm={setMonitoringForm} />
      <Button className="mt-6" type="submit" disabled={Boolean(saving)}>{saving === 'monitoring' ? <LoaderCircle className="animate-spin" /> : <Check />}保存检测与告警设置</Button>
    </form>





    <section className="rounded-lg border bg-card px-6 pt-6 shadow-sm">
      <div className="mb-2 flex items-center gap-2"><Bell className="size-4" /><h2 className="text-base font-semibold">状态告警</h2></div>
      <p className="mb-5 text-sm text-muted-foreground">何时提醒见上方「告警规则」。「保存并测试」会发送一条示例离线告警，可以直接看到实际消息的格式。</p>
      <div className="divide-y border-t">
        <div className="py-6">
          <ChannelHeader icon={Smartphone} name="Bark" detail={channels.bark.urlConfigured ? '推送地址已配置' : 'iPhone 推送'} enabled={channels.bark.enabled} onEnabledChange={enabled => updateChannel('bark', { enabled })} />
          <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end"><label className="grid gap-2 text-sm font-medium">推送地址<Input type="password" autoComplete="off" value={channels.bark.url} onChange={e => updateChannel('bark', { url: e.target.value })} placeholder={channels.bark.urlConfigured ? '已配置，留空则保留' : 'https://api.day.app/你的Key'} /></label><div className="flex gap-2"><Button variant="outline" onClick={() => saveChannel('bark')} disabled={Boolean(saving)}>保存</Button><Button onClick={() => saveChannel('bark', true)} disabled={Boolean(saving) || !channels.bark.enabled}>{saving === 'bark' ? <LoaderCircle className="animate-spin" /> : <Send />}保存并测试</Button></div></div>
        </div>

        <div className="py-6">
          <ChannelHeader icon={Mail} name="邮件" detail={channels.email.auth?.passwordConfigured ? 'SMTP 密码已配置' : 'SMTP 邮件通知'} enabled={channels.email.enabled} onEnabledChange={enabled => updateChannel('email', { enabled })} />
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-sm font-medium">SMTP 服务器<Input value={channels.email.host} onChange={e => updateChannel('email', { host: e.target.value })} placeholder="smtp.example.com" /></label>
            <div className="grid grid-cols-[1fr_auto] gap-3"><label className="grid gap-2 text-sm font-medium">端口<Input type="number" min="1" max="65535" value={channels.email.port} onChange={e => updateChannel('email', { port: Number(e.target.value) })} /></label><label className="flex items-end gap-2 pb-2 text-sm font-medium"><Switch checked={channels.email.secure} onCheckedChange={secure => updateChannel('email', { secure })} />SSL</label></div>
            <label className="grid gap-2 text-sm font-medium">SMTP 账号<Input autoComplete="username" value={channels.email.auth?.user || ''} onChange={e => updateEmailAuth({ user: e.target.value })} placeholder={channels.email.auth?.userConfigured ? '已配置，留空则保留' : 'name@example.com'} /></label>
            <label className="grid gap-2 text-sm font-medium">SMTP 密码<Input type="password" autoComplete="new-password" value={channels.email.auth?.pass || ''} onChange={e => updateEmailAuth({ pass: e.target.value })} placeholder={channels.email.auth?.passwordConfigured ? '已配置，留空则保留' : '应用专用密码'} /></label>
            <label className="grid gap-2 text-sm font-medium">发件人<Input type="email" value={channels.email.from} onChange={e => updateChannel('email', { from: e.target.value })} placeholder="Node Watcher <name@example.com>" /></label>
            <label className="grid gap-2 text-sm font-medium">收件人<Input type="email" value={channels.email.to} onChange={e => updateChannel('email', { to: e.target.value })} placeholder="you@example.com" /></label>
          </div>
          <div className="mt-4 flex justify-end gap-2"><Button variant="outline" onClick={() => saveChannel('email')} disabled={Boolean(saving)}>保存</Button><Button onClick={() => saveChannel('email', true)} disabled={Boolean(saving) || !channels.email.enabled}>{saving === 'email' ? <LoaderCircle className="animate-spin" /> : <Send />}保存并测试</Button></div>
        </div>

        <div className="py-6">
          <ChannelHeader icon={Send} name="Telegram" detail={channels.telegram.botTokenConfigured ? 'Bot Token 已配置' : '机器人消息'} enabled={channels.telegram.enabled} onEnabledChange={enabled => updateChannel('telegram', { enabled })} />
          <div className="mt-5 grid gap-4 sm:grid-cols-2"><label className="grid gap-2 text-sm font-medium">Bot Token<Input type="password" autoComplete="off" value={channels.telegram.botToken} onChange={e => updateChannel('telegram', { botToken: e.target.value })} placeholder={channels.telegram.botTokenConfigured ? '已配置，留空则保留' : '123456:ABC...'} /></label><label className="grid gap-2 text-sm font-medium">Chat ID<Input value={channels.telegram.chatId} onChange={e => updateChannel('telegram', { chatId: e.target.value })} placeholder={channels.telegram.chatIdConfigured ? '已配置，留空则保留' : '123456789'} /></label></div>
          <div className="mt-4 flex justify-end gap-2"><Button variant="outline" onClick={() => saveChannel('telegram')} disabled={Boolean(saving)}>保存</Button><Button onClick={() => saveChannel('telegram', true)} disabled={Boolean(saving) || !channels.telegram.enabled}>{saving === 'telegram' ? <LoaderCircle className="animate-spin" /> : <Send />}保存并测试</Button></div>
        </div>
      </div>
    </section>

  </div>;
}

export function NotifySettings() {
  const { monitoring, notifications, reload, notify } = useApp();
  return <SettingsView config={monitoring} notifications={notifications} onSaved={reload} notify={notify} />;
}
