// Add or edit a testing place the panel dials itself: an already running miaospeed server.
import { useState } from 'react';
import { ArrowLeft, LoaderCircle, Search, WandSparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { CopyField } from '@/lib/copy-field';
import { api, Select } from '@/lib/shared';
import { Advanced, Field } from '@/lib/ui';
import { RegionPicker } from './place-region';

const emptyForward = { name: '', region: 'cn', url: '', token: '', buildToken: '', serverMode: 'public', fingerprint: '', ca: '', servername: '', clientMode: 'none', clientCert: '', clientKey: '' };

// Files and start command for a server using a generated mTLS set (miaospeed -mtls -clientca).
function mtlsSetup(bundle, form) {
  let port = '8765';
  let wsPath = '/';
  try { const url = new URL(form.url); port = url.port || (url.protocol === 'wss:' ? '443' : '80'); wsPath = url.pathname || '/'; } catch { /* defaults */ }
  const files = [['ca.crt', bundle.ca], ['server.crt', bundle.serverCert], ['server.key', bundle.serverKey]]
    .map(([file, text]) => `cat > ${file} <<'EOF'\n${text.trim()}\nEOF`).join('\n');
  const token = form.token ? `'${form.token.replace(/'/g, "'\\''")}'` : '<token>';
  return `mkdir -p ~/miaospeed-tls && cd ~/miaospeed-tls\n${files}\nchmod 600 server.key\n./miaospeed server -bind 0.0.0.0:${port} -path '${wsPath}' -token ${token} -mtls -serverpublickey server.crt -serverprivatekey server.key -clientca ca.crt -upload`;
}

const initialForm = (editing, initial) => (editing ? {
  ...emptyForward, name: editing.name, region: editing.region || null, url: editing.url || '',
  serverMode: editing.pinned ? 'pin' : editing.customCa ? 'ca' : 'public', servername: editing.servername || '',
  clientMode: editing.mtls ? 'use' : 'none'
} : { ...emptyForward, ...initial });

// On edit, empty secret fields keep what is stored.
export function PlaceForward({ editing = null, initial, onBack, onClose, onSaved, notify }) {
  const [form, setForm] = useState(() => initialForm(editing, initial));
  const [busy, setBusy] = useState('');
  const [bundle, setBundle] = useState(null);
  const [peeked, setPeeked] = useState(null);
  const set = patch => setForm(current => ({ ...current, ...patch }));
  const field = key => ({ value: form[key], onChange: e => set({ [key]: e.target.value }) });
  const keep = editing ? '留空保持不变' : '';
  const generate = async () => {
    setBusy('generate');
    try {
      const result = await api('/api/backends/mtls', { method: 'POST', body: JSON.stringify({ url: form.url, name: form.name }) });
      setBundle(result);
      set({ serverMode: 'ca', ca: result.ca, clientMode: 'use', clientCert: result.clientCert, clientKey: result.clientKey, fingerprint: '' });
    } catch (error) { notify(error.message, true); } finally { setBusy(''); }
  };
  const peek = async () => {
    setBusy('peek');
    try {
      const { certificate } = await api('/api/backends/peek-cert', { method: 'POST', body: JSON.stringify({ url: form.url, servername: form.servername || undefined }) });
      setPeeked(certificate);
      set({ fingerprint: certificate.fingerprint });
    } catch (error) { notify(error.message, true); } finally { setBusy(''); }
  };
  const submit = async event => {
    event.preventDefault();
    const optional = value => (editing && !value ? undefined : value);
    if (form.serverMode === 'pin' && !form.fingerprint && !editing?.pinned) return notify('请在「高级」里填写或读取证书指纹', true);
    if (form.serverMode === 'ca' && !form.ca && !editing?.customCa) return notify('请在「高级」里填写 CA 证书', true);
    if (form.clientMode === 'use' && !(form.clientCert && form.clientKey) && !editing?.mtls) return notify('请在「高级」里填写客户端证书和私钥', true);
    const body = {
      name: form.name, region: form.region || undefined, url: form.url, token: optional(form.token), buildToken: optional(form.buildToken),
      fingerprint: form.serverMode === 'pin' ? optional(form.fingerprint) : '',
      ca: form.serverMode === 'ca' ? optional(form.ca) : '',
      servername: form.serverMode === 'public' ? '' : form.servername,
      clientCert: form.clientMode === 'use' ? optional(form.clientCert) : '',
      clientKey: form.clientMode === 'use' ? optional(form.clientKey) : ''
    };
    setBusy('save');
    try {
      if (editing) await api(`/api/backends/${editing.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      else await api('/api/backends', { method: 'POST', body: JSON.stringify({ type: 'forward', ...body }) });
      notify(editing ? '已保存' : '检测点已添加');
      onSaved();
    } catch (error) { notify(error.message, true); setBusy(''); }
  };
  const secure = form.url.trim().startsWith('wss://');
  return <form onSubmit={submit} className="grid min-w-0 gap-4">
    <DialogHeader className="pr-6"><DialogTitle>{editing ? `编辑「${editing.name}」` : '连接已有的 miaospeed 服务'}</DialogTitle><DialogDescription>面板会主动连到这个地址。</DialogDescription></DialogHeader>
    <Field label="名字"><Input {...field('name')} placeholder="例如：上海联通" maxLength={40} required /></Field>
    <div className="grid gap-1.5 text-sm font-medium">这台机器在<RegionPicker large value={form.region} onChange={region => set({ region })} /></div>
    <Field label="地址"><Input {...field('url')} placeholder="wss://example.com:8765/path" autoCapitalize="off" spellCheck={false} required /></Field>
    <Field label="密码（token）"><Input {...field('token')} type="password" autoComplete="new-password" required={!editing} placeholder={keep} /></Field>
    <Advanced title="高级：证书和加密" className="-mx-6 border-b">
      <div className="grid gap-4 px-6 py-4">
        <Field label="编译 token（可选）" hint="只有自己编译的 miaospeed 才需要"><Input {...field('buildToken')} autoComplete="off" placeholder={keep} /></Field>
        {!secure && <p className="text-xs text-muted-foreground">下面的证书设置只对 wss:// 开头的地址有效。</p>}
        <Button type="button" variant="outline" className="h-auto min-h-9 whitespace-normal py-1.5" onClick={generate} disabled={!secure || Boolean(busy)}>{busy === 'generate' ? <LoaderCircle className="animate-spin" /> : <WandSparkles />}一键生成双向证书（mTLS）</Button>
        {bundle && <div className="grid min-w-0 gap-3 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
          <p className="text-xs text-emerald-900">证书已生成并填好。先在那台机器上运行下面的命令，再回来保存；命令关掉就看不到了。</p>
          <CopyField label="miaospeed 程序要先放进 ~/miaospeed-tls 目录" value={mtlsSetup(bundle, form)} notify={notify} />
        </div>}
        <Field label="怎样确认对方的证书"><Select value={form.serverMode} onChange={serverMode => set({ serverMode })} disabled={!secure}>
          <option value="public">普通网站证书（Let's Encrypt 等）</option><option value="pin">只认这一张证书（自签证书、miaospeed 自带证书）</option><option value="ca">用我自己的 CA 证书</option>
        </Select></Field>
        {form.serverMode === 'pin' && <div className="grid min-w-0 gap-2">
          <div className="flex items-end gap-2"><Field label="证书指纹（SHA-256）" className="min-w-0 flex-1"><Input {...field('fingerprint')} placeholder={editing?.pinned ? '留空保持不变' : '点右边的按钮读取'} className="font-mono text-xs" /></Field><Button type="button" variant="outline" onClick={peek} disabled={!secure || Boolean(busy)}>{busy === 'peek' ? <LoaderCircle className="animate-spin" /> : <Search />}读取</Button></div>
          {peeked && <div className="break-all rounded-md border bg-background p-2 text-xs leading-5 text-muted-foreground"><div>证书属于：{peeked.subject?.replace(/\n/g, ', ')}</div><div>签发者：{peeked.issuer?.replace(/\n/g, ', ')}</div><div>有效期到：{peeked.validTo}</div><div className="text-amber-700">请确认这是你自己的机器，保存后只认这张证书。</div></div>}
        </div>}
        {form.serverMode === 'ca' && <Field label="CA 证书（PEM）"><Textarea {...field('ca')} className="min-h-24 text-xs" placeholder={editing?.customCa ? '留空保持不变' : '-----BEGIN CERTIFICATE-----'} /></Field>}
        {form.serverMode !== 'public' && <Field label="证书域名（可选）" hint="证书上的名字和地址不一样时才填"><Input {...field('servername')} placeholder="例如：miaospeed.example.com" /></Field>}
        <Field label="向对方出示证书" hint="对方用 -clientca 启动时才需要；不出示也能连，身份仍以密码为准"><Select value={form.clientMode} onChange={clientMode => set({ clientMode })} disabled={!secure}><option value="none">不出示</option><option value="use">出示客户端证书</option></Select></Field>
        {form.clientMode === 'use' && <div className="grid gap-3 sm:grid-cols-2">
          <Field label="客户端证书（PEM）"><Textarea {...field('clientCert')} className="min-h-24 text-xs" placeholder={editing?.mtls ? '留空保持不变' : '-----BEGIN CERTIFICATE-----'} /></Field>
          <Field label="客户端私钥（PEM）"><Textarea {...field('clientKey')} className="min-h-24 text-xs" placeholder={editing?.mtls ? '留空保持不变' : '-----BEGIN PRIVATE KEY-----'} /></Field>
        </div>}
      </div>
    </Advanced>
    <DialogFooter>
      {onBack && <Button type="button" variant="ghost" className="sm:mr-auto" onClick={onBack}><ArrowLeft />返回</Button>}
      <Button type="button" variant="outline" onClick={onClose}>取消</Button>
      <Button disabled={Boolean(busy)}>{busy === 'save' && <LoaderCircle className="animate-spin" />}{editing ? '保存' : '添加'}</Button>
    </DialogFooter>
  </form>;
}
