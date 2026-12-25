import { useState } from 'react';
import { BellOff, LoaderCircle, Mail, Send, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useApp } from '@/lib/app';
import { api, Select } from '@/lib/shared';
import { Advanced, Callout, Card, ChoiceRow, Field, Row, Rows, SwitchRow } from '@/lib/ui';
import { minutesText, NumberInput, NumberRow, useAutoSave, useMonitoring } from './advanced';

const KEEP = '已填好，不改就留空';

const outside = (href, text) => <a className="underline underline-offset-2" href={href} target="_blank" rel="noreferrer">{text}</a>;

// ---- 邮件: server settings that follow from the address ----------------------------------------
const MAIL_PROVIDERS = [
  { domains: ['gmail.com', 'googlemail.com'], host: 'smtp.gmail.com', port: 465, secure: true, help: <>不是登录密码。在 {outside('https://myaccount.google.com/apppasswords', 'Google 应用专用密码')} 里生成</> },
  { domains: ['qq.com', 'vip.qq.com', 'foxmail.com'], host: 'smtp.qq.com', port: 465, secure: true, help: '不是 QQ 密码。在 QQ 邮箱网页版的设置里开启 SMTP 服务，会给你授权码' },
  { domains: ['163.com'], host: 'smtp.163.com', port: 465, secure: true, help: '不是登录密码。在 163 邮箱网页版的设置里开启 SMTP 服务，会给你授权码' },
  { domains: ['126.com'], host: 'smtp.126.com', port: 465, secure: true, help: '不是登录密码。在 126 邮箱网页版的设置里开启 SMTP 服务，会给你授权码' },
  { domains: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com'], host: 'smtp-mail.outlook.com', port: 587, secure: false, help: '微软限制个人邮箱这样发信，发不出去就换一个邮箱' },
  { domains: ['icloud.com', 'me.com', 'mac.com'], host: 'smtp.mail.me.com', port: 587, secure: false, help: <>不是登录密码。在 {outside('https://account.apple.com', 'Apple 账户')} 里生成 App 专用密码</> }
];
const providerOf = address => MAIL_PROVIDERS.find(item => item.domains.includes(address.split('@')[1]?.trim().toLowerCase()));
const bareAddress = text => (/<([^>]+)>/.exec(text || '')?.[1] || text || '').trim().toLowerCase();

const emailReady = email => Boolean(email.auth?.userConfigured && email.auth?.passwordConfigured && email.host && email.from && email.to);

const keepsServer = stored => Boolean(stored.auth?.userConfigured && stored.host && !MAIL_PROVIDERS.some(item => item.host === stored.host));

// What a typed address implies. With nothing typed, everything stored stays as it is.
function mailDefaults(stored, address) {
  const current = { host: stored.host, port: stored.port, secure: stored.secure === true, from: stored.from || '', to: stored.to || '' };
  if (!address.includes('@')) return current;
  // A company's own server probably also serves the new address; Gmail's does not.
  const own = keepsServer(stored);
  const provider = providerOf(address);
  const sameSender = bareAddress(current.from) === address.toLowerCase();
  const server = provider
    ? (stored.auth?.userConfigured && provider.host === current.host ? {} : { host: provider.host, port: provider.port, secure: provider.secure })
    : (own ? {} : { host: '', port: 465, secure: true });
  return {
    ...current, ...server, from: sameSender ? current.from : address,
    to: !current.to || bareAddress(current.to) === bareAddress(current.from) ? address : current.to
  };
}

// ---- forms: each gives the fields and turns them into a request body, or throws what is missing --
function TelegramFields({ stored, form, set }) {
  return <>
    <Field label="机器人 Token" hint={<>在 Telegram 找 {outside('https://t.me/BotFather', '@BotFather')} 建一个机器人，它会给你；然后给新机器人发句话</>}>
      <Input type="password" autoComplete="new-password" value={form.botToken || ''} onChange={event => set({ botToken: event.target.value })} placeholder={stored.botTokenConfigured ? KEEP : '123456:ABC…'} /></Field>
    <Field label="Chat ID" hint={<>找 {outside('https://t.me/userinfobot', '@userinfobot')}，它会告诉你自己的 ID</>}>
      <Input autoComplete="off" value={form.chatId || ''} onChange={event => set({ chatId: event.target.value })} placeholder={stored.chatIdConfigured ? KEEP : '123456789'} /></Field>
  </>;
}
function telegramBody(stored, form) {
  const botToken = (form.botToken || '').trim();
  const chatId = (form.chatId || '').trim();
  if (!botToken && !stored.botTokenConfigured) throw new Error('还没填机器人 Token');
  if (!chatId && !stored.chatIdConfigured) throw new Error('还没填 Chat ID');
  return { ...(botToken ? { botToken } : {}), ...(chatId ? { chatId } : {}) };
}

function BarkFields({ stored, form, set }) {
  return <Field className="sm:col-span-2" label="Bark 地址" hint="打开 iPhone 上的 Bark，复制首页的地址粘到这里">
    <Input type="password" autoComplete="new-password" value={form.url || ''} onChange={event => set({ url: event.target.value })} placeholder={stored.urlConfigured ? KEEP : 'https://api.day.app/你的Key'} /></Field>;
}
function barkBody(stored, form) {
  const text = (form.url || '').trim();
  if (!text) {
    if (stored.urlConfigured) return {};
    throw new Error('还没填 Bark 地址');
  }
  if (/^[\w-]{10,}$/.test(text)) return { url: `https://api.day.app/${text}` };
  let url;
  try { url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`); } catch { throw new Error('Bark 地址不对，请从 Bark 里重新复制'); }
  if (url.pathname === '/') throw new Error('Bark 地址不完整，后面还有一串 Key');
  // The app copies an example with a sample message after the key.
  return { url: url.host === 'api.day.app' ? `${url.origin}/${url.pathname.split('/')[1]}` : url.toString() };
}

function EmailFields({ stored, form, set }) {
  const address = (form.user || '').trim();
  const help = providerOf(address || bareAddress(stored.from))?.help;
  return <>
    <Field label="邮箱地址"><Input inputMode="email" autoComplete="off" value={form.user || ''} onChange={event => set({ user: event.target.value })} placeholder={stored.auth?.userConfigured ? KEEP : 'name@gmail.com'} /></Field>
    <Field label="授权码" hint={help || '在邮箱的设置里生成，一般不是登录密码'}><Input type="password" autoComplete="new-password" value={form.pass || ''} onChange={event => set({ pass: event.target.value })} placeholder={stored.auth?.passwordConfigured ? KEEP : ''} /></Field>
  </>;
}
function EmailAdvanced({ stored, form, set }) {
  const address = (form.user || '').trim();
  const mail = { ...mailDefaults(stored, address), ...form.manual };
  const change = values => set({ manual: { ...form.manual, ...values } });
  // The two encryption modes have their own usual port.
  const changeSecure = secure => change({ secure, ...([465, 587].includes(Number(mail.port)) ? { port: secure ? 465 : 587 } : {}) });
  // Complete domain of a provider we do not know: the server has to be typed in.
  const unknown = /@[^@\s]+\.[a-z]{2,}$/i.test(address) && !providerOf(address) && !keepsServer(stored);
  return <Advanced key={unknown ? 'needed' : 'optional'} defaultOpen={unknown} title={unknown ? '这个邮箱要自己填服务器' : '高级'} hint={unknown || !(address || emailReady(stored)) ? '' : `用 ${mail.host} 发信`}>
    <div className="grid items-start gap-4 px-5 py-4 sm:grid-cols-2">
      <Field label="发信服务器"><Input autoComplete="off" value={mail.host || ''} onChange={event => change({ host: event.target.value })} placeholder="smtp.example.com" /></Field>
      <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3">
        <Field label="端口"><Input inputMode="numeric" value={mail.port ?? ''} onChange={event => change({ port: event.target.value })} /></Field>
        <Field label="加密方式"><Select value={String(mail.secure)} onChange={value => changeSecure(value === 'true')}><option value="true">SSL</option><option value="false">STARTTLS</option></Select></Field>
      </div>
      <Field label="发件人"><Input autoComplete="off" value={mail.from} onChange={event => change({ from: event.target.value })} placeholder="和邮箱地址一样" /></Field>
      <Field label="收件人"><Input autoComplete="off" value={mail.to} onChange={event => change({ to: event.target.value })} placeholder="和邮箱地址一样" /></Field>
    </div>
  </Advanced>;
}
function emailBody(stored, form) {
  const user = (form.user || '').trim();
  const mail = { ...mailDefaults(stored, user), ...form.manual };
  let pass = (form.pass || '').trim();
  if (!user && !stored.auth?.userConfigured) throw new Error('还没填邮箱地址');
  if (!pass && !stored.auth?.passwordConfigured) throw new Error('还没填授权码');
  const host = String(mail.host || '').trim();
  if (!host) throw new Error('还没填发信服务器');
  const port = Number(mail.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口要填 1 到 65535 之间的整数');
  const from = String(mail.from || '').trim() || user;
  const to = String(mail.to || '').trim() || user || bareAddress(from);
  if (!from.includes('@') || !to.includes('@')) throw new Error('请在「高级」里填发件人和收件人的邮箱地址');
  // Google shows its app passwords in groups of four.
  if (host === 'smtp.gmail.com') pass = pass.replace(/\s/g, '');
  return { host, port, secure: mail.secure, from, to, auth: { ...(user ? { user } : {}), ...(pass ? { pass } : {}) } };
}

const CHANNELS = [
  { type: 'telegram', name: 'Telegram', icon: Send, ready: item => item.botTokenConfigured && item.chatIdConfigured, Fields: TelegramFields, body: telegramBody },
  { type: 'bark', name: '手机推送（Bark，iPhone）', short: 'iPhone', icon: Smartphone, ready: item => item.urlConfigured, Fields: BarkFields, body: barkBody },
  { type: 'email', name: '邮件', icon: Mail, ready: emailReady, Fields: EmailFields, More: EmailAdvanced, body: emailBody }
];

const put = (type, body) => api(`/api/notifications/${type}`, { method: 'PUT', body: JSON.stringify(body) });

// The server's raw errors in plain words; anything unknown is shown as it came.
function sendProblem(type, message) {
  const code = /status code (\d+)/.exec(message)?.[1];
  if (type === 'telegram') {
    if (code === '401' || code === '404') return 'Token 不对';
    if (code === '400') return 'Chat ID 不对，或者你还没给机器人发过消息';
    if (code === '403') return '机器人不能给你发消息，先在 Telegram 里给它发句话';
  }
  if (type === 'bark' && /^4/.test(code || '')) return 'Bark 地址不对，请重新复制';
  if (type === 'email' && /EAUTH|Invalid login|authenticat|\b535\b/i.test(message)) return '邮箱地址或授权码不对';
  if (/timeout|ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ENETUNREACH|Greeting never/i.test(message)) return `连不上${{ telegram: ' Telegram', bark: ' Bark ', email: '发信服务器' }[type]}（${message}）`;
  return message;
}

function Channel({ channel, stored, enabled, save }) {
  const { type, name, icon: Icon, Fields, More } = channel;
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // { ok, text }
  const ready = Boolean(channel.ready(stored));
  const filling = open && !ready;

  const close = () => { setOpen(false); setForm({}); };
  const toggle = on => {
    setResult(null);
    if (on && !ready) { setOpen(true); return; }
    if (!on && !enabled) { close(); return; }
    save({ [type]: on });
  };
  const test = async prefix => {
    try {
      await api(`/api/notifications/test/${type}`, { method: 'POST', body: '{}' });
      setResult({ ok: true, text: '已发送，去看看收到没有' });
      return true;
    } catch (error) {
      setResult({ ok: false, text: `${prefix}：${sendProblem(type, error.message)}` });
      return false;
    }
  };
  const sendTest = async () => { setBusy(true); setResult(null); await test('没发出去'); setBusy(false); };
  const submit = async event => {
    event.preventDefault();
    setResult(null);
    let body;
    try { body = channel.body(stored, form); } catch (error) { setResult({ ok: false, text: error.message }); return; }
    setBusy(true);
    const error = await save({ [type]: true }, () => put(type, { enabled: true, ...body }));
    if (error) setResult({ ok: false, text: `没保存成功：${error.message}` });
    else if (await test('已保存，但测试消息没发出去')) close();
    setBusy(false);
  };

  const status = enabled ? '已开启' : filling ? '填好下面就能用' : ready ? '已填好但没开' : '没开';
  return <div>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted"><Icon className="size-4" /></span>
      <div className="min-w-0 flex-1"><div className="text-sm font-medium">{name}</div><div className={`mt-0.5 text-xs ${enabled ? 'text-emerald-700' : 'text-muted-foreground'}`}>{status}</div></div>
      {ready && !open && <div className="order-last flex basis-full gap-2 pl-12 sm:order-none sm:basis-auto sm:pl-0">
        {enabled && <Button size="sm" variant="outline" onClick={sendTest} disabled={busy} aria-label={`发测试 ${name}`}>{busy && <LoaderCircle className="animate-spin" />}发测试</Button>}
        <Button size="sm" variant="outline" onClick={() => { setResult(null); setOpen(true); }} disabled={busy} aria-label={`修改 ${name}`}>修改</Button>
      </div>}
      <Switch checked={enabled || filling} onCheckedChange={toggle} disabled={busy} aria-label={name} />
    </div>
    {open && <form onSubmit={submit} className="border-t bg-muted/20" autoComplete="off">
      <div className="grid items-start gap-4 px-5 py-4 sm:grid-cols-2"><Fields stored={stored} form={form} set={values => setForm(current => ({ ...current, ...values }))} /></div>
      {More && <More stored={stored} form={form} set={values => setForm(current => ({ ...current, ...values }))} />}
      <div className="flex flex-wrap items-center gap-2 border-t px-5 py-3">
        <Button disabled={busy}>{busy ? <LoaderCircle className="animate-spin" /> : <Send />}保存并发测试消息</Button>
        <Button type="button" variant="ghost" onClick={() => { setResult(null); close(); }} disabled={busy}>取消</Button>
        {result && <Result result={result} />}
      </div>
    </form>}
    {!open && result && <div className="px-5 pb-3.5 pl-17"><Result result={result} /></div>}
  </div>;
}

function Result({ result }) {
  return <p role={result.ok ? 'status' : 'alert'} className={`min-w-0 text-sm break-words ${result.ok ? 'text-emerald-700' : 'text-red-700'}`}>{result.text}</p>;
}

async function saveSwitch(patch) {
  for (const [type, enabled] of Object.entries(patch)) {
    if (type !== 'email') { await put(type, { enabled }); continue; }
    // The email endpoint resets `secure` when it is missing, so send back what is stored right now.
    const { host, port, secure, from, to } = (await api('/api/notifications')).notifications.email;
    await put(type, { enabled, host, port, secure, from, to });
  }
}

export function NotifySettings() {
  const { notifications } = useApp();
  const { local, save } = useAutoSave(saveSwitch);
  const isOn = type => local[type] ?? notifications[type].enabled === true;
  const active = CHANNELS.filter(item => isOn(item.type)).map(item => item.short || item.name);
  return <>
    {!active.length && <Callout tone="warning" icon={BellOff} title="现在出了问题不会告诉你">在下面打开一种通知方式</Callout>}
    <Card title="发到哪里" description={active.length ? `出问题会发到 ${active.join('、')}` : undefined}>
      <Rows className="mt-2">{CHANNELS.map(item => <Channel key={item.type} channel={item} stored={notifications[item.type]} enabled={isOn(item.type)} save={save} />)}</Rows>
    </Card>
    <WhenCard />
  </>;
}

function WhenCard() {
  const { values, save } = useMonitoring();
  const wait = count => `约 ${minutesText(count * values.checkIntervalMinutes)}`;
  return <Card title="什么时候提醒">
    <Rows className="mt-2">
      <ChoiceRow title="多久连不上才提醒" value={values.failureThreshold} options={[1, 2, 3, 6].map(count => [count, `${wait(count)}${count === 2 ? '（推荐）' : ''}`])}
        format={wait} onChange={failureThreshold => save({ failureThreshold })} />
      <SwitchRow title="恢复后也告诉我" checked={values.notifyRecovery !== false} onChange={notifyRecovery => save({ notifyRecovery })} />
      <SwitchRow title="时好时坏的节点只提醒一次" hint="等它稳定下来再告诉你结果" checked={values.flapDetection !== false} onChange={flapDetection => save({ flapDetection })} />
    </Rows>
    <Advanced><Rows>
      <NumberRow title="连续几次正常才算恢复" hint={wait(values.recoveryThreshold)} unit="次" value={values.recoveryThreshold} min={1} max={10} onSave={recoveryThreshold => save({ recoveryThreshold })} />
      <Row title="怎样算时好时坏">
        <NumberInput aria-label="多少分钟内" value={values.flapWindowMinutes} min={10} max={1440} onSave={flapWindowMinutes => save({ flapWindowMinutes })} /><span className="text-sm text-muted-foreground">分钟内断开</span>
        <NumberInput aria-label="断开几次" value={values.flapCount} min={2} max={10} onSave={flapCount => save({ flapCount })} /><span className="text-sm text-muted-foreground">次</span>
      </Row>
    </Rows></Advanced>
  </Card>;
}
