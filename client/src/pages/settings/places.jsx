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

import { CopyField } from '@/lib/copy-field';

function BackendState({ backend }) {
  if (!backend.enabled) return <Badge variant="outline">已停用</Badge>;
  if (backend.online) return <Badge variant="success">在线{backend.type === 'reverse' && backend.sessions > 1 ? ` ×${backend.sessions}` : ''}</Badge>;
  if (backend.online === false) return <Tooltip content={backend.error || '未连接'}><span><Badge variant="danger">离线</Badge></span></Tooltip>;
  return <Badge variant="outline">检测中</Badge>;
}

function ConnectDetails({ info, notify }) {
  return <div className="grid gap-4">
    <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">token 只显示这一次。每台机器运行一个 miaospeed，主动连接主控，自身不需要开放端口；丢失 token 后可重置。</div>
    {!info.secure && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">当前地址是不加密的 ws://，测试任务里包含节点密码，只建议在局域网使用。公网请让主控通过 HTTPS 访问（域名 + Let's Encrypt 证书），或设置 MIAOSPEED_PUBLIC_URL=wss://你的域名。</div>}
    <CopyField label="一键部署 · Docker（推荐，自动安装 Docker；需要 root）" value={info.script} notify={notify} />
    <CopyField label="一键部署 · 二进制（systemd 服务，不装 Docker，适合树莓派 / 小内存机器；需要 root）" value={info.scriptBinary} notify={notify} />
    <CopyField label="Docker（支持 amd64 / arm64 / 树莓派 armv7）" value={info.docker} notify={notify} />
    <CopyField label="Linux / macOS 二进制" value={info.binary} notify={notify} />
    <CopyField label="Windows" value={info.windows} notify={notify} />
  </div>;
}

const emptyForward = { name: '', url: '', token: '', buildToken: '', serverMode: 'public', fingerprint: '', ca: '', servername: '', clientMode: 'none', clientCert: '', clientKey: '' };

// Files and start command for a backend using a generated mTLS set (miaospeed -mtls -clientca).
function mtlsSetup(bundle, form) {
  let port = '8765';
  let wsPath = '/';
  try { const url = new URL(form.url); port = url.port || (url.protocol === 'wss:' ? '443' : '80'); wsPath = url.pathname || '/'; } catch { /* defaults */ }
  const files = [['ca.crt', bundle.ca], ['server.crt', bundle.serverCert], ['server.key', bundle.serverKey]]
    .map(([file, text]) => `cat > ${file} <<'EOF'\n${text.trim()}\nEOF`).join('\n');
  const token = form.token ? `'${form.token.replace(/'/g, "'\\''")}'` : '<token>';
  return `mkdir -p ~/miaospeed-tls && cd ~/miaospeed-tls\n${files}\nchmod 600 server.key\n./miaospeed server -bind 0.0.0.0:${port} -path '${wsPath}' -token ${token} -mtls -serverpublickey server.crt -serverprivatekey server.key -clientca ca.crt -upload`;
}

// Add / edit a forward backend. On edit, empty secret fields keep what is stored.
function ForwardDialog({ open, editing, onClose, onSaved, notify }) {
  const [form, setForm] = useState(emptyForward);
  const [busy, setBusy] = useState('');
  const [bundle, setBundle] = useState(null);
  const [peeked, setPeeked] = useState(null);
  useEffect(() => {
    if (!open) return;
    setBundle(null); setPeeked(null);
    setForm(editing ? {
      ...emptyForward, name: editing.name, url: editing.url || '',
      serverMode: editing.pinned ? 'pin' : editing.customCa ? 'ca' : 'public', servername: editing.servername || '',
      clientMode: editing.mtls ? 'use' : 'none'
    } : emptyForward);
  }, [open, editing?.id]);
  const field = key => ({ value: form[key], onChange: e => setForm(current => ({ ...current, [key]: e.target.value })) });
  const keep = editing ? '留空保持不变' : '';
  const generate = async () => {
    setBusy('generate');
    try {
      const result = await api('/api/backends/mtls', { method: 'POST', body: JSON.stringify({ url: form.url, name: form.name }) });
      setBundle(result);
      setForm(current => ({ ...current, serverMode: 'ca', ca: result.ca, clientMode: 'use', clientCert: result.clientCert, clientKey: result.clientKey, fingerprint: '' }));
    } catch (error) { notify(error.message, true); } finally { setBusy(''); }
  };
  const peek = async () => {
    setBusy('peek');
    try {
      const { certificate } = await api('/api/backends/peek-cert', { method: 'POST', body: JSON.stringify({ url: form.url, servername: form.servername || undefined }) });
      setPeeked(certificate);
      setForm(current => ({ ...current, fingerprint: certificate.fingerprint }));
    } catch (error) { notify(error.message, true); } finally { setBusy(''); }
  };
  const submit = async event => {
    event.preventDefault();
    const optional = value => (editing && !value ? undefined : value);
    if (form.serverMode === 'pin' && !form.fingerprint && !editing?.pinned) return notify('请填写或读取证书指纹', true);
    if (form.serverMode === 'ca' && !form.ca && !editing?.customCa) return notify('请填写 CA 证书', true);
    if (form.clientMode === 'use' && !(form.clientCert && form.clientKey) && !editing?.mtls) return notify('请填写客户端证书和私钥', true);
    const body = {
      name: form.name, url: form.url, token: optional(form.token), buildToken: optional(form.buildToken),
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
      notify(editing ? '后端已更新' : '后端已添加');
      onSaved();
    } catch (error) { notify(error.message, true); } finally { setBusy(''); }
  };
  const secure = form.url.trim().startsWith('wss://');
  return <Dialog open={open} onOpenChange={value => { if (!value) onClose(); }}>
    <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto"><form onSubmit={submit} className="grid gap-4">
      <DialogHeader><DialogTitle>{editing ? `编辑正向后端：${editing.name}` : '添加正向后端'}</DialogTitle><DialogDescription>主控主动连接一个已在运行的 miaospeed server。</DialogDescription></DialogHeader>
      <label className="grid gap-2 text-sm font-medium">名称<Input {...field('name')} placeholder="例如：上海联通" maxLength={40} required /></label>
      <label className="grid gap-2 text-sm font-medium">地址<Input {...field('url')} placeholder="wss://example.com:8765/path" required /></label>
      <label className="grid gap-2 text-sm font-medium">token<Input {...field('token')} type="password" autoComplete="off" required={!editing} placeholder={keep} /></label>
      <label className="grid gap-2 text-sm font-medium">编译 token（可选，自行编译的 miaospeed 才需要）<Input {...field('buildToken')} autoComplete="off" placeholder={keep} /></label>
      <div className={`grid gap-3 rounded-md border p-3 ${secure ? '' : 'opacity-60'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="size-4" />TLS / 双向认证（仅 wss://）</div>
          <Button type="button" size="sm" variant="outline" onClick={generate} disabled={!secure || Boolean(busy)}>{busy === 'generate' ? <LoaderCircle className="animate-spin" /> : <WandSparkles />}一键生成 mTLS 证书</Button></div>
        <label className="grid gap-2 text-sm font-medium">服务器证书校验<Select value={form.serverMode} onChange={value => setForm(current => ({ ...current, serverMode: value }))} disabled={!secure}>
          <option value="public">公共 CA（Let's Encrypt 等，按域名校验）</option><option value="pin">固定指纹（miaospeed -mtls 内置证书 / 自签证书）</option><option value="ca">自定义 CA（-serverpublickey 用自己的 CA 签发）</option>
        </Select></label>
        {form.serverMode === 'pin' && <div className="grid gap-2"><div className="flex gap-2"><Input {...field('fingerprint')} placeholder={editing?.pinned ? '留空保持不变（SHA-256）' : 'SHA-256 指纹，可点击读取'} className="font-mono text-xs" /><Button type="button" variant="outline" onClick={peek} disabled={!secure || Boolean(busy)}>{busy === 'peek' ? <LoaderCircle className="animate-spin" /> : <Search />}读取</Button></div>
          {peeked && <div className="rounded-md border bg-muted/40 p-2 font-mono text-[11px] leading-5 text-muted-foreground"><div>主体：{peeked.subject?.replace(/\n/g, ', ')}</div><div>签发：{peeked.issuer?.replace(/\n/g, ', ')}</div><div>有效期至：{peeked.validTo}</div><div className="text-amber-700">请确认这是你的后端（首次读取无法防中间人）；保存后只接受这张证书。</div></div>}</div>}
        {form.serverMode === 'ca' && <label className="grid gap-2 text-sm font-medium">CA 证书（PEM）<Textarea {...field('ca')} rows={4} className="font-mono text-xs" placeholder={editing?.customCa ? '留空保持不变' : '-----BEGIN CERTIFICATE-----'} /></label>}
        {form.serverMode !== 'public' && <label className="grid gap-2 text-sm font-medium">证书域名（可选，证书里的名字与地址不同时填写）<Input {...field('servername')} placeholder="例如：miaospeed.example.com" /></label>}
        <label className="grid gap-2 text-sm font-medium">客户端证书（miaospeed -clientca）<Select value={form.clientMode} onChange={value => setForm(current => ({ ...current, clientMode: value }))} disabled={!secure}><option value="none">不使用</option><option value="use">出示客户端证书</option></Select></label>
        {form.clientMode === 'use' && <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium">证书（PEM）<Textarea {...field('clientCert')} rows={4} className="font-mono text-xs" placeholder={editing?.mtls ? '留空保持不变' : '-----BEGIN CERTIFICATE-----'} /></label>
          <label className="grid gap-2 text-sm font-medium">私钥（PEM）<Textarea {...field('clientKey')} rows={4} className="font-mono text-xs" placeholder={editing?.mtls ? '留空保持不变' : '-----BEGIN PRIVATE KEY-----'} /></label>
        </div>}
        <p className="text-xs text-muted-foreground">miaospeed 的 -clientca 是「出示了就校验」：证书不对会被拒绝，但不带证书的客户端仍可连接，身份认证仍以 token 为准。</p>
        {bundle && <div className="grid gap-3 rounded-md border border-emerald-200 bg-emerald-50/60 p-3">
          <div className="text-xs text-emerald-900">已生成一套证书（CA 私钥不保存）。在后端机器上运行下面的命令写入证书并启动 miaospeed，然后保存此后端。</div>
          <CopyField label="后端机器（miaospeed 与证书放同一目录）" value={mtlsSetup(bundle, form)} notify={notify} />
        </div>}
      </div>
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>取消</Button><Button disabled={busy === 'save'}>{busy === 'save' ? <LoaderCircle className="animate-spin" /> : editing ? <Check /> : <Plus />}{editing ? '保存' : '添加'}</Button></DialogFooter>
    </form></DialogContent>
  </Dialog>;
}

function BackendsSection({ notify }) {
  const [data, setData] = useState({ backends: [], reverseBase: '' });
  const [busy, setBusy] = useState('');
  const [connect, setConnect] = useState(null);
  const [adding, setAdding] = useState(false);
  const [forward, setForward] = useState(null); // { editing } while the forward dialog is open
  const [name, setName] = useState('');
  const load = async () => { try { setData(await api('/api/backends')); } catch (error) { notify(error.message, true); } };
  useEffect(() => { load(); const timer = setInterval(load, 10000); return () => clearInterval(timer); }, []);
  const act = async (key, run) => { setBusy(key); try { await run(); await load(); } catch (error) { notify(error.message, true); } finally { setBusy(''); } };
  const create = event => {
    event.preventDefault();
    act('create', async () => {
      const result = await api('/api/backends', { method: 'POST', body: JSON.stringify({ type: 'reverse', name }) });
      setAdding(false); setName('');
      setConnect(result);
    });
  };
  const rotate = backend => { if (!confirm(`重置“${backend.name}”的 token？正在运行的 miaospeed 需要用新命令重新启动。`)) return; act(backend.id, async () => setConnect(await api(`/api/backends/${backend.id}/rotate`, { method: 'POST', body: '{}' }))); };
  const remove = backend => { if (!confirm(`删除后端“${backend.name}”？`)) return; act(backend.id, () => api(`/api/backends/${backend.id}`, { method: 'DELETE' })); };
  const patch = (backend, body) => act(backend.id, () => api(`/api/backends/${backend.id}`, { method: 'PATCH', body: JSON.stringify(body) }));
  const toggle = backend => {
    if (backend.type === 'local' && backend.enabled && !confirm('停用本机 miaospeed？进程会被停止，重新启用后自动启动。')) return;
    patch(backend, { enabled: !backend.enabled });
  };
  return <section className="rounded-lg border bg-card p-6 shadow-sm">
    <div className="mb-2 flex items-center gap-2"><Cable className="size-4" /><h2 className="text-base font-semibold">miaospeed 后端</h2></div>
    <p className="mb-5 text-sm text-muted-foreground">深度测试在这些后端上运行。正向：填写已有 miaospeed 的地址和 token（例如给 Koipy 用的后端），可配置 mTLS；反向：在 NAT 后的机器上运行 miaospeed，主动连接主控 {data.reverseBase && <span className="font-mono text-xs">{data.reverseBase}</span>}。「启用」关闭后该后端不再被使用；「巡检」只控制是否参与定时巡检。「位置」用来判断节点是否被墙：国内后端都连不上、海外后端正常时，告警会写「疑似被墙」，两边至少各要一个。</p>
    <div className="overflow-x-auto rounded-lg border bg-card shadow-sm"><table className="w-full min-w-[860px] text-sm">
      <thead className="whitespace-nowrap bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2.5 font-medium">名称</th><th className="px-4 py-2.5 font-medium">类型</th><th className="px-4 py-2.5 font-medium">位置</th><th className="px-4 py-2.5 font-medium">状态</th><th className="px-4 py-2.5 font-medium">版本 / 地址</th><th className="px-4 py-2.5 font-medium">启用</th><th className="px-4 py-2.5 font-medium">巡检</th><th className="px-4 py-2.5 text-right font-medium">操作</th></tr></thead>
      <tbody>{data.backends.length === 0 && <EmptyRow columns={8}>没有可用后端（本机 miaospeed 未安装）</EmptyRow>}{data.backends.map(backend => <tr key={backend.id} className="border-t">
        <td className="px-4 py-3"><div className="font-medium">{backend.name}</div><div className="mt-0.5 font-mono text-[11px] text-muted-foreground">{backend.id}</div></td>
        <td className="px-4 py-3"><div className="flex flex-wrap gap-1"><Badge variant="outline">{backendTypeLabels[backend.type]}</Badge>{backend.mtls && <Tooltip content="出示客户端证书（mTLS）"><span><Badge variant="outline">mTLS</Badge></span></Tooltip>}{(backend.pinned || backend.customCa) && <Tooltip content={backend.pinned ? '固定证书指纹' : '自定义 CA'}><span><Badge variant="outline">{backend.pinned ? '指纹' : 'CA'}</Badge></span></Tooltip>}</div></td>
        <td className="px-4 py-3"><Select aria-label={`${backend.name} 的位置`} value={backend.region || ''} onChange={value => patch(backend, { region: value || null })}><option value="">未设置</option><option value="cn">国内</option><option value="overseas">海外</option></Select></td>
        <td className="whitespace-nowrap px-4 py-3"><BackendState backend={backend} />{backend.type === 'reverse' && !backend.online && backend.lastSeen && <div className="mt-1 text-[11px] text-muted-foreground">最后在线 {formatTime(backend.lastSeen)}</div>}</td>
        <td className="px-4 py-3 font-mono text-xs text-muted-foreground"><div>{backend.version || '-'}</div><div className="max-w-64 truncate">{backend.url || backend.remote || ''}</div></td>
        <td className="px-4 py-3"><Switch checked={backend.enabled} onCheckedChange={() => toggle(backend)} disabled={busy === backend.id} aria-label={`启用 ${backend.name}`} /></td>
        <td className="px-4 py-3"><Switch checked={backend.monitor !== false} onCheckedChange={() => patch(backend, { monitor: backend.monitor === false })} disabled={busy === backend.id || !backend.enabled} aria-label={`${backend.name} 参与定时巡检`} /></td>
        <td className="px-3 py-3">{backend.type !== 'local' && <div className="flex justify-end gap-1">{backend.type === 'forward' && <Button size="sm" variant="ghost" onClick={() => setForward({ editing: backend })} disabled={Boolean(busy)}><Pencil />编辑</Button>}{backend.type === 'reverse' && <Button size="sm" variant="ghost" onClick={() => rotate(backend)} disabled={Boolean(busy)}><KeyRound />重置 token</Button>}<Button size="sm" variant="ghost" className="text-red-700 hover:text-red-800" onClick={() => remove(backend)} disabled={Boolean(busy)}><Trash2 />删除</Button></div>}</td>
      </tr>)}</tbody>
    </table></div>
    <div className="mt-4 flex flex-wrap gap-2"><Button variant="outline" onClick={() => setAdding(true)}><Plus />添加反向后端</Button><Button variant="outline" onClick={() => setForward({ editing: null })}><Plus />添加正向后端</Button></div>
    <Dialog open={adding} onOpenChange={open => { if (!open) setAdding(false); }}>
      <DialogContent><form onSubmit={create} className="grid gap-4"><DialogHeader><DialogTitle>添加反向后端</DialogTitle><DialogDescription>创建后会给出在目标机器上运行 miaospeed 的命令。</DialogDescription></DialogHeader>
        <label className="grid gap-2 text-sm font-medium">名称<Input value={name} onChange={e => setName(e.target.value)} placeholder="例如：上海联通" maxLength={40} required /></label>
        <DialogFooter><Button type="button" variant="outline" onClick={() => setAdding(false)}>取消</Button><Button disabled={busy === 'create'}>{busy === 'create' ? <LoaderCircle className="animate-spin" /> : <Plus />}添加</Button></DialogFooter>
      </form></DialogContent>
    </Dialog>
    <ForwardDialog open={Boolean(forward)} editing={forward?.editing || null} onClose={() => setForward(null)} onSaved={() => { setForward(null); load(); }} notify={notify} />
    <Dialog open={Boolean(connect)} onOpenChange={open => { if (!open) setConnect(null); }}>
      <DialogContent className="max-w-2xl"><DialogHeader><DialogTitle>部署后端：{connect?.backend?.name}</DialogTitle><DialogDescription>在目标机器上运行下面任一命令，miaospeed 连上主控后即可在深度测试中选择它。</DialogDescription></DialogHeader>{connect && <ConnectDetails info={connect} notify={notify} />}<DialogFooter><Button onClick={() => setConnect(null)}>完成</Button></DialogFooter></DialogContent>
    </Dialog>
  </section>;
}

export function PlacesSettings() {
  const { notify } = useApp();
  return <BackendsSection notify={notify} />;
}
