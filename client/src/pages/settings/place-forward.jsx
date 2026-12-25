// Add or edit a forward probe: a running miaospeed server the panel dials.
import { useState } from 'react';
import { LoaderCircle, Search, WandSparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { CopyField } from '@/lib/copy-field';
import { api, Select } from '@/lib/shared';
import { Field, Note } from '@/lib/ui';
import { RegionSelect } from './place-region';

const emptyForward = { name: '', region: null, url: '', token: '', buildToken: '', serverMode: 'public', fingerprint: '', ca: '', servername: '', clientMode: 'none', clientCert: '', clientKey: '' };

// Files and start command for a server using a generated mTLS set (miaospeed -mtls -clientca).
function mtlsSetup(bundle, form) {
  let port = '8765';
  let wsPath = '/';
  try { const url = new URL(form.url); port = url.port || (url.protocol === 'wss:' ? '443' : '80'); wsPath = url.pathname || '/'; } catch { /* defaults */ }
  const files = [['ca.crt', bundle.ca], ['server.crt', bundle.serverCert], ['server.key', bundle.serverKey]]
    .map(([file, text]) => `cat > ${file} <<'EOF'\n${text.trim()}\nEOF`).join('\n');
  const sq = value => `'${value.replace(/'/g, "'\\''")}'`;
  const token = form.token ? sq(form.token) : '<token>';
  return `mkdir -p ~/miaospeed-tls && cd ~/miaospeed-tls\n${files}\nchmod 600 server.key\n./miaospeed server -bind 0.0.0.0:${port} -path ${sq(wsPath)} -token ${token} -mtls -serverpublickey server.crt -serverprivatekey server.key -clientca ca.crt -upload`;
}

const initialForm = editing => (editing ? {
  ...emptyForward, name: editing.name, region: editing.region || null, url: editing.url || '',
  serverMode: editing.pinned ? 'pin' : editing.customCa ? 'ca' : 'public', servername: editing.servername || '',
  clientMode: editing.mtls ? 'use' : 'none'
} : emptyForward);

// On edit, empty secret fields keep what is stored.
export function PlaceForward({ editing = null, onClose, onSaved, notify }) {
  const [form, setForm] = useState(() => initialForm(editing));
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
  // The backend rejects TLS settings on ws://, so they are cleared there.
  const secure = /^wss:\/\//i.test(form.url.trim());
  const stored = Boolean(editing && (editing.pinned || editing.customCa || editing.mtls || editing.servername));
  const submit = async event => {
    event.preventDefault();
    const optional = value => (editing && !value ? undefined : value);
    if (secure && form.serverMode === 'pin' && !form.fingerprint && !editing?.pinned) return notify('请填写或读取证书指纹', true);
    if (secure && form.serverMode === 'ca' && !form.ca && !editing?.customCa) return notify('请填写 CA 证书', true);
    if (secure && form.clientMode === 'use' && !(form.clientCert && form.clientKey) && !editing?.mtls) return notify('请填写客户端证书和私钥', true);
    const body = {
      name: form.name, region: form.region, url: form.url, token: optional(form.token), buildToken: optional(form.buildToken),
      fingerprint: secure && form.serverMode === 'pin' ? optional(form.fingerprint) : '',
      ca: secure && form.serverMode === 'ca' ? optional(form.ca) : '',
      servername: secure ? form.servername.trim() : '',
      clientCert: secure && form.clientMode === 'use' ? optional(form.clientCert) : '',
      clientKey: secure && form.clientMode === 'use' ? optional(form.clientKey) : ''
    };
    setBusy('save');
    try {
      if (editing) await api(`/api/backends/${editing.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      else await api('/api/backends', { method: 'POST', body: JSON.stringify({ type: 'forward', ...body }) });
      notify(editing ? '已保存' : '探针已添加');
      onSaved();
    } catch (error) { notify(error.message, true); setBusy(''); }
  };
  const pem = 'min-h-24 text-[11px] leading-4';
  return <form onSubmit={submit} className="grid min-w-0 gap-3">
    <DialogHeader className="pr-6"><DialogTitle className="break-all">{editing ? `编辑正向探针：${editing.name}` : '添加正向探针'}</DialogTitle></DialogHeader>
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
      <Field label="名称"><Input {...field('name')} maxLength={40} required /></Field>
      <Field label="位置"><RegionSelect value={form.region} onChange={region => set({ region })} /></Field>
    </div>
    <Field label="地址"><Input {...field('url')} placeholder="wss://example.com:8765/path" className="font-mono" autoCapitalize="off" spellCheck={false} required /></Field>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="token"><Input {...field('token')} type="password" autoComplete="new-password" required={!editing} placeholder={keep} /></Field>
      <Field label="编译 token" unit="可选，自编译 miaospeed"><Input {...field('buildToken')} autoComplete="off" placeholder={editing?.customBuildToken ? '已设置，留空保持不变' : ''} /></Field>
    </div>
    <fieldset disabled={!secure} className="grid min-w-0 gap-3 rounded-md border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-semibold">TLS / mTLS{!secure && <span className="ml-1 font-normal text-muted-foreground">（仅 wss://）</span>}</span>
        <Button type="button" size="sm" variant="outline" onClick={generate} disabled={!secure || Boolean(busy)}>{busy === 'generate' ? <LoaderCircle className="animate-spin" /> : <WandSparkles />}一键生成 mTLS 证书</Button></div>
      {!secure && stored && form.url && <Note tone="warning">改为 ws:// 保存后会清除已存的证书设置。</Note>}
      {bundle && <div className="grid min-w-0 gap-1.5">
        <CopyField label="部署命令（在 ~/miaospeed-tls 放 miaospeed 后执行）" value={mtlsSetup(bundle, form)} notify={notify} />
        <span className="text-[11px] text-muted-foreground">CA 与客户端证书已填入下方，保存后生效；CA 私钥不保留，关闭后不再显示。</span>
      </div>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="服务器证书校验"><Select value={form.serverMode} onChange={serverMode => set({ serverMode })} disabled={!secure}>
          <option value="public">公共 CA</option><option value="pin">固定指纹（自签 / -mtls 内置证书）</option><option value="ca">自定义 CA</option>
        </Select></Field>
        <Field label="证书域名" unit="可选，SNI / 校验名"><Input {...field('servername')} placeholder="默认取地址里的主机名" autoCapitalize="off" spellCheck={false} /></Field>
      </div>
      {form.serverMode === 'pin' && <div className="grid min-w-0 gap-2">
        <div className="flex items-end gap-2"><Field label="指纹" unit="SHA-256" className="min-w-0 flex-1"><Input {...field('fingerprint')} placeholder={editing?.pinned ? '留空保持不变' : ''} className="font-mono text-[11px]" /></Field>
          <Button type="button" variant="outline" onClick={peek} disabled={!secure || Boolean(busy)}>{busy === 'peek' ? <LoaderCircle className="animate-spin" /> : <Search />}读取指纹</Button></div>
        {peeked && <div className="break-all rounded-md border bg-muted/40 px-2 py-1.5 font-mono text-[11px] leading-4 text-muted-foreground">
          <div>subject: {peeked.subject?.replace(/\n/g, ', ') || '-'}</div><div>issuer: {peeked.issuer?.replace(/\n/g, ', ') || '-'}</div>
          {peeked.subjectAltName && <div>SAN: {peeked.subjectAltName}</div>}<div>有效期: {peeked.validFrom || '-'} ~ {peeked.validTo || '-'}</div>
          {peeked.reason && <div>系统 CA 校验: {peeked.reason}</div>}
          <div className="font-sans text-amber-700">首次读取无法防中间人，请核对指纹。</div>
        </div>}
      </div>}
      {form.serverMode === 'ca' && <Field label="CA 证书" unit="PEM"><Textarea {...field('ca')} className={pem} placeholder={editing?.customCa ? '留空保持不变' : '-----BEGIN CERTIFICATE-----'} /></Field>}
      <Field label="客户端证书" unit="miaospeed -clientca" hint="-clientca 只校验已出示的证书，不带证书的客户端仍可连接，鉴权以 token 为准"><Select value={form.clientMode} onChange={clientMode => set({ clientMode })} disabled={!secure}><option value="none">不出示</option><option value="use">出示客户端证书（mTLS）</option></Select></Field>
      {form.clientMode === 'use' && <div className="grid gap-3 sm:grid-cols-2">
        <Field label="证书" unit="PEM"><Textarea {...field('clientCert')} className={pem} placeholder={editing?.mtls ? '留空保持不变' : '-----BEGIN CERTIFICATE-----'} /></Field>
        <Field label="私钥" unit="PEM"><Textarea {...field('clientKey')} className={pem} placeholder={editing?.mtls ? '留空保持不变' : '-----BEGIN PRIVATE KEY-----'} /></Field>
      </div>}
    </fieldset>
    <DialogFooter><Button type="button" variant="outline" onClick={onClose}>取消</Button><Button disabled={Boolean(busy)}>{busy === 'save' && <LoaderCircle className="animate-spin" />}{editing ? '保存' : '添加'}</Button></DialogFooter>
  </form>;
}
