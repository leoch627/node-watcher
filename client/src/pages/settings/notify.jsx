import { useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useApp } from '@/lib/app';
import { api, formatTime, Select } from '@/lib/shared';
import { Field, Note, Panel } from '@/lib/ui';
import { useAutoSave } from './advanced';

const KEEP = '已配置，留空不变';

// ---- SMTP: while no account is stored yet, a typed address fills in its provider's server --------
const MAIL_PROVIDERS = [
  { domains: ['gmail.com', 'googlemail.com'], host: 'smtp.gmail.com', port: 465, secure: true },
  { domains: ['qq.com', 'vip.qq.com', 'foxmail.com'], host: 'smtp.qq.com', port: 465, secure: true },
  { domains: ['163.com'], host: 'smtp.163.com', port: 465, secure: true },
  { domains: ['126.com'], host: 'smtp.126.com', port: 465, secure: true },
  { domains: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com'], host: 'smtp-mail.outlook.com', port: 587, secure: false },
  { domains: ['icloud.com', 'me.com', 'mac.com'], host: 'smtp.mail.me.com', port: 587, secure: false }
];

// The values in the form: stored ones, defaults from the address, then whatever was typed.
function mailValues(stored, { user = '', pass, ...typed }) {
  const mail = { host: stored.host || '', port: stored.port ?? '', secure: stored.secure === true, from: stored.from || '', to: stored.to || '' };
  const address = user.trim();
  if (!stored.auth?.userConfigured && /^[^@\s]+@[^@\s]+$/.test(address)) {
    const provider = MAIL_PROVIDERS.find(item => item.domains.includes(address.split('@')[1].toLowerCase()));
    // Leaves a server of one's own alone.
    if (provider && (!mail.host || MAIL_PROVIDERS.some(item => item.host === mail.host))) Object.assign(mail, { host: provider.host, port: provider.port, secure: provider.secure });
    mail.from ||= address;
    mail.to ||= address;
  }
  return { ...mail, ...typed };
}

// ---- channels: fields, and the request body they make (throws on a bad value) --------------------
const text = (form, set, key) => ({ value: form[key] || '', onChange: event => set({ [key]: event.target.value }) });
const secret = { type: 'password', autoComplete: 'new-password' };

function TelegramFields({ stored, form, set }) {
  return <>
    <Field label="Bot Token" className="col-span-full"><Input {...secret} {...text(form, set, 'botToken')} placeholder={stored.botTokenConfigured ? KEEP : '123456:ABC…'} /></Field>
    <Field label="Chat ID" className="col-span-full"><Input autoComplete="off" {...text(form, set, 'chatId')} placeholder={stored.chatIdConfigured ? KEEP : '-1001234567890'} /></Field>
  </>;
}
const telegramBody = (stored, form) => Object.fromEntries(['botToken', 'chatId'].map(key => [key, (form[key] || '').trim()]).filter(([, value]) => value));

function BarkFields({ stored, form, set }) {
  return <Field label="Bark URL" className="col-span-full"><Input {...secret} {...text(form, set, 'url')} placeholder={stored.urlConfigured ? KEEP : 'https://api.day.app/<key>'} /></Field>;
}
function barkBody(stored, form) {
  const value = (form.url || '').trim();
  if (!value) return {};
  if (/^[\w-]{10,}$/.test(value)) return { url: `https://api.day.app/${value}` };
  let url;
  try { url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`); } catch { throw new Error('Bark URL 格式错误'); }
  if (url.pathname === '/') throw new Error('Bark URL 缺少 device key');
  // The app copies an example with a sample message after the key.
  return { url: url.host === 'api.day.app' ? `${url.origin}/${url.pathname.split('/')[1]}` : url.toString() };
}

function EmailFields({ stored, form, set }) {
  const mail = mailValues(stored, form);
  const bind = key => ({ autoComplete: 'off', value: mail[key], onChange: event => set({ [key]: event.target.value }) });
  // The two modes have their own usual port.
  const changeSecure = secure => set({ secure, ...([465, 587].includes(Number(mail.port)) ? { port: secure ? 465 : 587 } : {}) });
  return <>
    <Field label="host" className="col-span-full"><Input {...bind('host')} placeholder="smtp.example.com" /></Field>
    <Field label="port"><Input inputMode="numeric" {...bind('port')} /></Field>
    <Field label="SSL"><Select value={String(mail.secure)} onChange={value => changeSecure(value === 'true')}><option value="true">SSL/TLS</option><option value="false">关（STARTTLS）</option></Select></Field>
    <Field label="user"><Input autoComplete="off" autoCapitalize="none" {...text(form, set, 'user')} placeholder={stored.auth?.userConfigured ? KEEP : 'user@example.com'} /></Field>
    <Field label="pass"><Input {...secret} {...text(form, set, 'pass')} placeholder={stored.auth?.passwordConfigured ? KEEP : ''} /></Field>
    <Field label="from"><Input {...bind('from')} /></Field>
    <Field label="to"><Input {...bind('to')} /></Field>
  </>;
}
// Always the whole server part: the endpoint resets `secure` when it is missing.
function emailBody(stored, form) {
  const mail = mailValues(stored, form);
  const host = String(mail.host).trim();
  const port = Number(mail.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('port 必须是 1–65535 的整数');
  const user = (form.user || '').trim();
  let pass = (form.pass || '').trim();
  // Google shows its app passwords in groups of four.
  if (host === 'smtp.gmail.com') pass = pass.replace(/\s/g, '');
  return { host, port, secure: mail.secure, from: mail.from.trim(), to: mail.to.trim(), auth: { ...(user ? { user } : {}), ...(pass ? { pass } : {}) } };
}

const CHANNELS = [
  { type: 'telegram', name: 'Telegram', ready: item => item.botTokenConfigured && item.chatIdConfigured, Fields: TelegramFields, body: telegramBody },
  { type: 'bark', name: 'Bark', ready: item => item.urlConfigured, Fields: BarkFields, body: barkBody },
  { type: 'email', name: 'SMTP', ready: item => Boolean(item.auth?.userConfigured && item.auth?.passwordConfigured && item.host && item.from && item.to), Fields: EmailFields, body: emailBody, testNeedsEnabled: true }
];

const put = (type, body) => api(`/api/notifications/${type}`, { method: 'PUT', body: JSON.stringify(body) });

async function saveSwitch(patch) {
  for (const [type, enabled] of Object.entries(patch)) {
    if (type !== 'email') { await put(type, { enabled }); continue; }
    // Send back what is stored right now, see emailBody.
    const { host, port, secure, from, to } = (await api('/api/notifications')).notifications.email;
    await put(type, { enabled, host, port, secure, from, to });
  }
}

function Channel({ channel, stored, enabled, save }) {
  const { reload } = useApp();
  const { type, name, Fields } = channel;
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState(null); // { ok, text }
  const ready = Boolean(channel.ready(stored));
  const dirty = Object.keys(form).length > 0;
  const report = (ok, message) => setResult({ ok, text: `${formatTime(Date.now())} ${message}` });

  // Writes the fields together with the switch; the typed values go only once they are stored.
  const store = async on => {
    let body;
    try { body = channel.body(stored, form); } catch (error) { report(false, error.message); return false; }
    const error = await save({ [type]: on }, async () => {
      await put(type, { enabled: on, ...body });
      await reload().catch(() => {});
    });
    if (error) { report(false, `保存失败：${error.message}`); return false; }
    setForm({});
    report(true, '已保存');
    return true;
  };
  const run = async (kind, work) => { setBusy(kind); setResult(null); await work(); setBusy(''); };
  const toggle = on => run('switch', async () => {
    // Switching on a channel that is not set up yet takes what has been typed along.
    if (on && !ready) { await store(true); return; }
    const error = await save({ [type]: on }, () => saveSwitch({ [type]: on }));
    if (error) report(false, `保存失败：${error.message}`);
    else report(true, on ? '已启用' : '已停用');
  });
  const saveAndTest = () => run('test', async () => {
    if (dirty && !await store(enabled)) return;
    try {
      await api(`/api/notifications/test/${type}`, { method: 'POST', body: '{}' });
      report(true, '测试通知已发送');
    } catch (error) { report(false, `发送失败：${error.message}`); }
  });
  const testBlocked = channel.testNeedsEnabled && !enabled;

  return <Panel title={name} meta={ready ? '已配置' : '未配置'} action={<><span className="text-xs text-muted-foreground">{enabled ? '启用' : '停用'}</span><Switch checked={enabled} onCheckedChange={toggle} disabled={Boolean(busy)} aria-label={`启用 ${name}`} /></>}>
    <form autoComplete="off" onSubmit={event => { event.preventDefault(); run('save', () => store(enabled)); }}>
      <fieldset disabled={Boolean(busy)} className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2.5 p-3"><Fields stored={stored} form={form} set={values => setForm(current => ({ ...current, ...values }))} /></fieldset>
      <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2">
        <Button size="sm" disabled={Boolean(busy) || !dirty}>{busy === 'save' && <LoaderCircle className="animate-spin" />}保存</Button>
        <Button size="sm" type="button" variant="outline" onClick={saveAndTest} disabled={Boolean(busy) || testBlocked}>{busy === 'test' && <LoaderCircle className="animate-spin" />}保存并测试</Button>
        {testBlocked && <span className="text-[11px] text-muted-foreground">启用后可测试</span>}
        {result && <p role={result.ok ? 'status' : 'alert'} className={`min-w-0 basis-full font-mono text-[11px] break-words ${result.ok ? 'text-emerald-700' : 'text-red-700'}`}>{result.text}</p>}
      </div>
    </form>
  </Panel>;
}

export function NotifySettings() {
  const { notifications } = useApp();
  const { local, save } = useAutoSave(saveSwitch, { quiet: true });
  const isOn = type => local[type] ?? notifications[type].enabled === true;
  return <>
    {!CHANNELS.some(item => isOn(item.type)) && <Note tone="warning">没有启用的通知渠道，告警只写入日志</Note>}
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 lg:grid-cols-3">
      {CHANNELS.map(item => <Channel key={item.type} channel={item} stored={notifications[item.type]} enabled={isOn(item.type)} save={save} />)}
    </div>
  </>;
}
